/**
 * nasa-proxy-server.js
 *
 * Proxy local, in Node pur (fara npm install, doar module native http/https),
 * pentru surse externe fara CORS deschis (GDACS, NASA FIRMS) plus un
 * pass-through cu cache de rezerva pentru NASA EONET.
 *
 * De ce exista: browserul aplica CORS, Node (server-to-server) nu. Cererile
 * facute de AICI catre gdacs.org / firms.modaps.eosdis.nasa.gov nu sunt
 * supuse restrictiei CORS - e o regula doar de browser. Noi controlam apoi
 * noi insine header-ul Access-Control-Allow-Origin pe raspunsul catre
 * pagina ta din browser.
 *
 * Rulare:
 *   1. copiaza .env.example in .env si pune cheia ta FIRMS acolo
 *   2. node nasa-proxy-server.js
 * (implicit pe portul 8787 - schimba PORT mai jos daca ai deja ceva acolo)
 *
 * Apoi, din pagina ta (earth-eonet-relief.html), faci fetch catre:
 *   http://127.0.0.1:8787/nasa-proxy?source=gdacs
 *   http://127.0.0.1:8787/nasa-proxy?source=firms
 *   http://127.0.0.1:8787/nasa-proxy?source=eonet
 *
 * NU comite cheia FIRMS reala intr-un repo public. Tine cheia in .env
 * local ignorat de git sau in variabila de mediu FIRMS_MAP_KEY.
 *
 * POST /convert-h264 - primeste corpul cererii ca WebM brut (body binar,
 * fara multipart) si intoarce un MP4 H.264 (crf 18, preset slow) convertit
 * local prin FFmpeg (trebuie sa fie instalat si accesibil in PATH). Folosit
 * de butonul "Export H.264" din reel - vezi export-system.js.
 * Dezactivat implicit peste tot: activ doar cu H264_ENABLED=1 (doar local,
 * in .env); altfel raspunde 404.
 *
 * GET /helioviewer/{closest-image|image-header|tile|sources|frame} - imagini SDO
 * pentru Living Sun prin Helioviewer API v2 (LOT 86); lista stricta de
 * endpoint-uri si parametri, cache pe disc, limite globale si per client,
 * CORS doar https://luminomorphism.ro, https://www.luminomorphism.ro si
 * localhost/127.0.0.1. Vezi sectiunea
 * "Helioviewer" de mai jos.
 *
 * GET /swpc/<produs> - rezerva pentru vremea spatiala NOAA SWPC pe Living Sun
 * (LOT 91): doar cele 12 fisiere JSON din SWPC_PRODUCTS, cu cache pe disc si
 * aceleasi limite si CORS ca /helioviewer.
 *
 * GET /helioviewer/prewarm - pentru un cron job (LOT 97): cere in cache cadrele
 * de time-lapse care lipsesc din ultimele 24 h. Doar cu antetul X-Prewarm-Token
 * egal cu variabila de mediu PREWARM_TOKEN; altfel (sau fara variabila) 403.
 *
 * Rutele se accepta si sub prefixul PROXY_BASE_PATH (implicit /nasaproxy,
 * cum il paseaza Passenger in cPanel): /nasaproxy/nasa-proxy == /nasa-proxy.
 *
 * Variabile de mediu: FIRMS_MAP_KEY, PORT, HOST, ALLOWED_ORIGINS_EXTRA
 * (origini http(s) separate prin virgula, ex. originile de productie),
 * PROXY_BASE_PATH, H264_ENABLED, H264_MAX_INPUT_BYTES, H264_MAX_CONCURRENT,
 * H264_TIMEOUT_MS, PROXY_MAX_UPSTREAM_BYTES (limita raspunsului upstream,
 * implicit 64 MB), PREWARM_TOKEN (secret: doar in mediu, niciodata in cod).
 *
 * Productia ruleaza Node 18: nu folosi aici API-uri mai noi
 * (verificare: npm run check:proxy-node18 si npm run smoke:proxy-node18).
 */

const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { URL } = require('url');
const zlib = require('zlib');

// Raspunsurile JSON peste acest prag se comprima cu gzip cand clientul accepta.
const GZIP_MIN_BYTES = 1024;
// Coloane FIRMS pe care frontend-ul (src/earth/firms-wildfires.js) nu le citeste.
const FIRMS_UNUSED_FIELDS = Object.freeze(['scan', 'track']);

loadLocalEnv(path.join(__dirname, '.env'));

// ---------------------------------------------------------------------
// 1) CONFIGURARE
// ---------------------------------------------------------------------

// Cheia FIRMS, gratuita, de la https://firms.modaps.eosdis.nasa.gov/api/map_key/
// Se citeste din variabila de mediu sau din .env local, ignorat de git.
const FIRMS_MAP_KEY = process.env.FIRMS_MAP_KEY || '';

// Local PORT e un numar (TCP pe HOST). Sub LiteSpeed/Passenger in cPanel,
// PORT e calea unui socket Unix: trebuie ascultat exact acel sir, altfel
// serverul web nu gaseste aplicatia (503).
const PORT = parsePort(process.env.PORT);
const HOST = process.env.HOST || '127.0.0.1';

// Originile din care acceptam cereri (browserul trimite header-ul Origin).
// Adauga aici orice port local pe care chiar il folosesti pentru dev server.
const DEFAULT_ALLOWED_ORIGINS = [
    'http://127.0.0.1:8765',
    'http://localhost:8765',
    'http://127.0.0.1:8766',
    'http://localhost:8766',
    'http://127.0.0.1:8770',
    'http://localhost:8770',
    'http://127.0.0.1:8080',
    'http://localhost:8080',
];

// Originile de productie NU sunt hardcodate: vin din ALLOWED_ORIGINS_EXTRA
// (setata in cPanel), lista separata prin virgula.
const EXTRA_ORIGINS = parseAllowedOrigins(process.env.ALLOWED_ORIGINS_EXTRA);
for (const entry of EXTRA_ORIGINS.invalid) {
    console.warn(`[proxy] ALLOWED_ORIGINS_EXTRA: ignoring invalid origin "${entry}" (expected http(s)://host[:port], no path)`);
}
const ALLOWED_ORIGINS = [...new Set([...DEFAULT_ALLOWED_ORIGINS, ...EXTRA_ORIGINS.valid])];

// /convert-h264 e un serviciu local: dezactivat implicit, inclusiv pe server.
const H264_ENABLED = resolveH264Enabled(process.env.H264_ENABLED);

// Prefixul sub care Passenger monteaza aplicatia in cPanel (PassengerBaseURI).
const PROXY_BASE_PATH = normalizeBasePath(process.env.PROXY_BASE_PATH ?? '/nasaproxy');

// Cat timp pastram raspunsul in cache local (secunde), per sursa. In acest
// interval raspunsul se serveste din cache ('cache-fresh'), fara upstream.
const CACHE_TTL = {
    eonet: 600,   // 10 minute - acelasi interval ca auto-refresh-ul existent
    gdacs: 600,   // 10 minute
    firms: 1800,  // 30 minute - date de foc se schimba mai rar, si MAP_KEY are rate-limit
    gvp: 86400,   // 24 ore - catalogul vulcanilor holoceni se schimba rar
};

const CACHE_DIR = path.join(__dirname, 'proxy-cache');
// OPS-01: EONET, GDACS si FIRMS live au un fisier pe combinatie de parametri; impreuna, cel mult atat.
const LIVE_CACHE_LIMITS = Object.freeze({ maxFiles: 500, maxBytes: 60 * 1024 * 1024 });
const LIVE_CACHE_FILE = /^(?:eonet|gdacs|firms)_[0-9a-f]{32}\.json$/; // nu si firms_day_*, care are limita ei
const LEFTOVER_TEMP_MS = 60 * 60 * 1000; // un .tmp mai vechi: scriere intrerupta de oprirea procesului
const UPSTREAM_TIMEOUT_MS = 12000;
// FIRMS "world" poate avea ~40 MB; 64 MB e plasa de siguranta, nu o tinta.
const MAX_UPSTREAM_BYTES = positiveIntegerEnv('PROXY_MAX_UPSTREAM_BYTES', 64 * 1024 * 1024);

if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });

// Reel-urile exportate sunt portret 1080x1920 la 30fps, 30-40s - cateva zeci
// de MB in WebM. 300MB e o plasa de siguranta larga, nu o limita normala.
const MAX_UPLOAD_BYTES = positiveIntegerEnv('H264_MAX_INPUT_BYTES', 300 * 1024 * 1024);
const H264_MAX_CONCURRENT = positiveIntegerEnv('H264_MAX_CONCURRENT', 1);
const FFMPEG_TIMEOUT_MS = positiveIntegerEnv('H264_TIMEOUT_MS', 5 * 60 * 1000);

// ---------------------------------------------------------------------
// 2) HELPERE
// ---------------------------------------------------------------------

function loadLocalEnv(filePath) {
    if (!fs.existsSync(filePath)) return;
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        for (const line of raw.split(/\r?\n/)) {
            const trimmed = line.trim();
            if (!trimmed || trimmed.startsWith('#')) continue;
            const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
            if (!match) continue;

            const key = match[1];
            let value = match[2].trim();
            if (
                (value.startsWith('"') && value.endsWith('"')) ||
                (value.startsWith("'") && value.endsWith("'"))
            ) {
                value = value.slice(1, -1);
            }
            if (process.env[key] === undefined) process.env[key] = value;
        }
    } catch (err) {
        console.warn('[proxy] .env load failed:', err.message);
    }
}

/** PORT numeric -> number (TCP); orice alt sir (socket Unix / named pipe) -> string. */
function parsePort(raw) {
    const value = String(raw || '').trim() || '8787';
    return /^\d+$/.test(value) ? Number(value) : value;
}

/**
 * Asculta pe TCP (port numeric + HOST) sau direct pe socket (cale, fara HOST).
 * Intoarce descrierea adresei, folosita si in mesajul de pornire.
 */
function listenProxyServer(server, port, host, onListen = () => {}) {
    if (typeof port === 'number') {
        const address = `http://${host}:${port}`;
        server.listen(port, host, () => onListen(address));
        return address;
    }
    const address = `socket ${port}`;
    server.listen(port, () => onListen(address));
    return address;
}

function positiveIntegerEnv(name, fallback) {
    const value = Number.parseInt(process.env[name] || '', 10);
    return Number.isSafeInteger(value) && value > 0 ? value : fallback;
}

/** Valideaza o lista de origini separata prin virgula: http(s), fara path. */
function parseAllowedOrigins(raw) {
    const valid = [];
    const invalid = [];
    for (const entry of String(raw || '').split(',').map(item => item.trim()).filter(Boolean)) {
        let parsed = null;
        try {
            parsed = new URL(entry);
        } catch {
            parsed = null;
        }
        const isOrigin = parsed !== null
            && (parsed.protocol === 'http:' || parsed.protocol === 'https:')
            && parsed.origin === entry;
        (isOrigin ? valid : invalid).push(entry);
    }
    return { valid, invalid };
}

/** H.264 e activ doar cu H264_ENABLED exact '1'. */
function resolveH264Enabled(enabledFlag) {
    return enabledFlag === '1';
}

/** '/nasaproxy', 'nasaproxy/' -> '/nasaproxy'; '' sau '/' -> '' (fara prefix). */
function normalizeBasePath(raw) {
    const trimmed = String(raw || '').trim().replace(/\/+$/, '');
    if (!trimmed) return '';
    return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/**
 * Scoate o singura data prefixul exact `${basePath}/`; restul cailor raman
 * neschimbate si se compara exact (deci /altceva/nasa-proxy nu e acceptata).
 */
function stripBasePath(pathname, basePath) {
    if (basePath && pathname.startsWith(`${basePath}/`)) return pathname.slice(basePath.length);
    return pathname;
}

function cachePath(source, cacheKey, directory = CACHE_DIR) {
    const safeKey = `${source}_${cacheKey}`.replace(/[^a-zA-Z0-9_]/g, '_');
    return path.join(directory, `${safeKey}.json`);
}

function readCache(filePath) {
    try {
        const raw = fs.readFileSync(filePath, 'utf8');
        return JSON.parse(raw);
    } catch {
        return null;
    }
}

function writeCache(filePath, payload) {
    try {
        fs.writeFileSync(filePath, JSON.stringify(payload));
    } catch (err) {
        console.warn('[proxy] cache write failed:', err.message);
    }
}

/**
 * Fetch peste https, cu timeout si limita de dimensiune; returneaza
 * { ok, body, statusCode, error }. Peste limita, cererea e distrusa si
 * rezultatul e o eroare explicita, care cade pe cache-ul stale.
 */
function fetchUpstream(url, {
    get = https.get,
    maxBytes = MAX_UPSTREAM_BYTES,
    timeoutMs = UPSTREAM_TIMEOUT_MS,
} = {}) {
    return new Promise(resolve => {
        let settled = false;
        const finish = result => {
            if (settled) return;
            settled = true;
            resolve(result);
        };
        const fail = error => finish({ ok: false, body: null, statusCode: 0, error });
        const tooLarge = () => `upstream response exceeds ${maxBytes} bytes`;
        const req = get(
            url,
            { headers: { 'User-Agent': 'LuminomorphismLab-EarthObservatory/1.0 (local dev)' } },
            res => {
                const declaredLength = Number.parseInt(res.headers['content-length'] || '', 10);
                if (Number.isSafeInteger(declaredLength) && declaredLength > maxBytes) {
                    fail(tooLarge());
                    req.destroy();
                    return;
                }
                // Buffer-e, nu string: limita e in bytes, iar caracterele UTF-8
                // impartite intre chunk-uri nu se mai corup la concatenare.
                const chunks = [];
                let total = 0;
                res.on('data', chunk => {
                    if (settled) return;
                    total += chunk.length;
                    if (total > maxBytes) {
                        fail(tooLarge());
                        req.destroy();
                        return;
                    }
                    chunks.push(chunk);
                });
                res.on('end', () => {
                    const ok = res.statusCode >= 200 && res.statusCode < 300;
                    finish({
                        ok,
                        body: Buffer.concat(chunks).toString('utf8'),
                        statusCode: res.statusCode,
                        error: ok ? null : `HTTP ${res.statusCode}`,
                    });
                });
                res.on('aborted', () => fail('upstream connection aborted'));
                res.on('error', err => fail(err.message));
            }
        );
        req.on('error', err => fail(err.message));
        req.setTimeout(timeoutMs, () => {
            fail('upstream timeout');
            req.destroy();
        });
    });
}

/** Parseaza CSV (primul rand = header) in array de obiecte. Parser CSV simplu, fara librarie externa. */
function csvToJsonArray(csvText) {
    const lines = csvText.trim().split(/\r\n|\r|\n/);
    if (lines.length < 2) return [];
    const header = lines.shift().split(',').map(h => h.trim());
    const rows = [];
    for (const line of lines) {
        if (!line) continue;
        const fields = line.split(',');
        if (fields.length !== header.length) continue;
        const row = {};
        header.forEach((key, i) => (row[key] = fields[i]));
        rows.push(row);
    }
    return rows;
}

// ---------------------------------------------------------------------
// FIRMS istoric (LOT 9): /nasa-proxy?source=firms-day&date=YYYY-MM-DD
// O zi UTC, toata lumea, doar MODIS: NRT daca ziua e in intervalul NRT,
// altfel SP (granite din data_availability). Clientul trimite DOAR data.
// ---------------------------------------------------------------------

const FIRMS_API_BASE = 'https://firms.modaps.eosdis.nasa.gov/api';
const DAY_MS = 86400000;

// Acelasi filtru ca src/earth/firms-wildfires.js (FIRMS_ELIGIBILITY): nu se
// poate importa un modul ESM comun aici (proxy-ul ramane CommonJS si ruleaza
// si pe Node 18), deci pragurile sunt duplicate si un test verifica egalitatea.
const FIRMS_DAY_ELIGIBILITY = Object.freeze({ minConfidenceRank: 2, minFrpMw: 5 });

// Doar coloanele citite de rowToEvent din client; restul (scan, track,
// bright_t31, type) nu ajung in raspuns.
const FIRMS_DAY_FIELDS = Object.freeze([
    'latitude', 'longitude', 'acq_date', 'acq_time', 'satellite', 'instrument',
    'confidence', 'version', 'brightness', 'bright_ti4', 'frp', 'daynight',
]);

const FIRMS_DAY_DEFAULTS = Object.freeze({
    minDay: '2000-11-01',            // inceputul MODIS_SP
    maxRows: 1000,
    recentNrtTtlMs: 30 * 60 * 1000,  // NRT < 2 zile: se completeaza inca
    olderNrtTtlMs: DAY_MS,           // NRT >= 2 zile: trece mai tarziu in SP
    availabilityTtlMs: DAY_MS,
    memoryEntries: 8,
    diskMaxFiles: 400,
    diskMaxBytes: 100 * 1024 * 1024,
    upstreamLimit: 60,               // apeluri spre FIRMS pe fereastra
    upstreamWindowMs: 10 * 60 * 1000,
});

/** Acelasi rang ca in client: h/high 3, n/nominal 2, l/low 1; numeric 80/40. */
function firmsConfidenceRank(value) {
    const raw = String(value || '').toLowerCase();
    if (raw === 'h' || raw === 'high') return 3;
    if (raw === 'n' || raw === 'nominal' || raw === 'medium') return 2;
    if (raw === 'l' || raw === 'low') return 1;
    const numeric = Number(raw);
    if (!Number.isFinite(numeric)) return 2;
    if (numeric >= 80) return 3;
    if (numeric >= 40) return 2;
    return 1;
}

/**
 * Filtrul clientului (confidence >= nominal, FRP >= 5 MW), sortare FRP desc,
 * maxim maxRows, doar FIRMS_DAY_FIELDS. totalCount = randuri brute,
 * filteredCount = randuri care trec filtrul (inainte de taiere).
 */
function reduceFirmsDayRows(rows, { maxRows = FIRMS_DAY_DEFAULTS.maxRows, eligibility = FIRMS_DAY_ELIGIBILITY } = {}) {
    const eligible = rows.filter(row => {
        const frp = Number(row.frp);
        return firmsConfidenceRank(row.confidence) >= eligibility.minConfidenceRank
            && !(Number.isFinite(frp) && frp < eligibility.minFrpMw);
    });
    eligible.sort((a, b) => (Number(b.frp) || 0) - (Number(a.frp) || 0));
    const fires = eligible.slice(0, maxRows).map(row => {
        const compact = {};
        for (const field of FIRMS_DAY_FIELDS) if (row[field] !== undefined) compact[field] = row[field];
        return compact;
    });
    return { fires, totalCount: rows.length, filteredCount: eligible.length };
}

function isoDayUtc(ms) {
    return new Date(ms).toISOString().slice(0, 10);
}

/** Valideaza cererea: doar `source` si `date`; o zi calendaristica reala, nu in viitor. */
function parseFirmsDayRequest(searchParams, nowMs, { minDay = FIRMS_DAY_DEFAULTS.minDay } = {}) {
    const extra = [...searchParams.keys()].filter(key => key !== 'source' && key !== 'date');
    if (extra.length) return { ok: false, status: 400, error: `unsupported parameter: ${extra[0]}` };
    const day = searchParams.get('date') || '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return { ok: false, status: 400, error: 'date must be YYYY-MM-DD' };
    const parsed = Date.parse(`${day}T00:00:00Z`);
    if (!Number.isFinite(parsed) || isoDayUtc(parsed) !== day) return { ok: false, status: 400, error: 'invalid calendar date' };
    if (day > isoDayUtc(nowMs)) return { ok: false, status: 400, error: 'date is in the future' };
    if (day < minDay) return { ok: false, status: 404, error: 'no-coverage' };
    return { ok: true, day };
}

/** CSV data_availability -> { MODIS_NRT: {min, max}, MODIS_SP: {min, max} } sau null. */
function parseFirmsAvailability(csvText) {
    const ranges = {};
    for (const row of csvToJsonArray(String(csvText || ''))) {
        if (row.data_id && /^\d{4}-\d{2}-\d{2}$/.test(row.min_date || '') && /^\d{4}-\d{2}-\d{2}$/.test(row.max_date || '')) {
            ranges[row.data_id] = { min: row.min_date, max: row.max_date };
        }
    }
    return ranges.MODIS_NRT || ranges.MODIS_SP ? { MODIS_NRT: ranges.MODIS_NRT || null, MODIS_SP: ranges.MODIS_SP || null } : null;
}

/** MODIS_NRT daca ziua e in intervalul NRT, altfel MODIS_SP, altfel null. */
function chooseFirmsSource(day, availability) {
    const inRange = range => Boolean(range) && range.min <= day && day <= range.max;
    if (inRange(availability?.MODIS_NRT)) return 'MODIS_NRT';
    if (inRange(availability?.MODIS_SP)) return 'MODIS_SP';
    return null;
}

/** SP: imuabil. NRT < 2 zile: 30 min. NRT >= 2 zile: 24 h (nu immutable). */
function firmsDayCachePolicy(day, source, nowMs, defaults = FIRMS_DAY_DEFAULTS) {
    if (source === 'MODIS_SP') return { ttlMs: Infinity, cacheControl: 'public, max-age=604800, immutable' };
    const ageDays = (Date.parse(`${isoDayUtc(nowMs)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS;
    return ageDays < 2
        ? { ttlMs: defaults.recentNrtTtlMs, cacheControl: 'public, max-age=300' }
        : { ttlMs: defaults.olderNrtTtlMs, cacheControl: 'public, max-age=86400' };
}

/**
 * Bucket global pe o fereastra glisanta (firms-day: cost 1 pe cerere;
 * Open-Meteo: cost ponderat, ex. 612 apeluri pentru o grila de 612 puncte).
 */
function createUpstreamBudget({ limit, windowMs, now = Date.now }) {
    const entries = []; // { t, cost }
    const prune = t => { while (entries.length && t - entries[0].t >= windowMs) entries.shift(); };
    const used = () => entries.reduce((sum, entry) => sum + entry.cost, 0);
    // Secunde pana cand se elibereaza destul loc pentru `cost`.
    function waitFor(cost, t) {
        let freed = limit - used();
        for (const entry of entries) {
            if (freed >= cost) break;
            freed += entry.cost;
            if (freed >= cost) return Math.max(1, Math.ceil((entry.t + windowMs - t) / 1000));
        }
        return Math.max(1, Math.ceil(windowMs / 1000));
    }
    return {
        canTake(cost = 1) {
            const t = now();
            prune(t);
            return used() + cost <= limit ? { ok: true } : { ok: false, retryAfterS: waitFor(cost, t) };
        },
        take(cost = 1) {
            const t = now();
            prune(t);
            if (used() + cost > limit) return { ok: false, retryAfterS: waitFor(cost, t) };
            entries.push({ t, cost });
            return { ok: true };
        },
    };
}

// ---------------------------------------------------------------------
// Vant si curenti istorici (LOT 11): /nasa-proxy?source=wind-day&date=...
// si source=currents-day&date=... O zi UTC intreaga (24 de ore) pe grila
// live (10 grade, 17 x 36 = 612 puncte), o singura cerere Open-Meteo pe zi
// si strat. Vant: ERA5 (reanaliza); curenti: SMOC (Open-Meteo Marine).
// Cota Open-Meteo e pe IP-ul serverului: toate cererile trec printr-o coada
// seriala spatiata + buget ponderat in apeluri.
// ---------------------------------------------------------------------

const FIELD_GRID = Object.freeze({ latMin: -80, latMax: 80, lonMin: -180, lonMax: 170, step: 10 });

/** Aceeasi ordine ca src/earth/*-provider.js: lat crescator (exterior), lon crescator (interior). */
function fieldGridPoints(grid = FIELD_GRID) {
    const lats = [];
    const lons = [];
    for (let lat = grid.latMin; lat <= grid.latMax; lat += grid.step) lats.push(lat);
    for (let lon = grid.lonMin; lon <= grid.lonMax; lon += grid.step) lons.push(lon);
    const latitude = [];
    const longitude = [];
    for (const lat of lats) for (const lon of lons) { latitude.push(lat); longitude.push(lon); }
    return { width: lons.length, height: lats.length, count: latitude.length, latitude, longitude };
}

const FIELD_DAY_LAYERS = Object.freeze({
    wind: Object.freeze({
        source: 'ERA5', model: 'era5', minDay: '1940-01-01', publishLagDays: 5,
        speedVariable: 'wind_speed_10m', directionVariable: 'wind_direction_10m',
        directionConvention: 'from', speedFactor: 1, // wind_speed_unit=ms
    }),
    currents: Object.freeze({
        source: 'SMOC', model: 'smoc', minDay: '2022-01-01', publishLagDays: 0,
        speedVariable: 'ocean_current_velocity', directionVariable: 'ocean_current_direction',
        directionConvention: 'towards', speedFactor: 1 / 3.6, // km/h -> m/s
    }),
});

const FIELD_DAY_DEFAULTS = Object.freeze({
    immutableAfterDays: 100,       // ERA5 final / arhiva stabila
    recentTtlMs: DAY_MS,           // ERA5T se poate corecta
    notPublishedTtlMs: 6 * 60 * 60 * 1000,
    memoryEntries: 8,              // per strat
    diskMaxFiles: 400,
    diskMaxBytes: 60 * 1024 * 1024, // OPS-01: 400 de zile x cel mult ~0,14 MB = 56 MB, deci nu taie nimic
    spacingMs: 61 * 1000,          // o cerere de 612 puncte ~ limita pe minut
    maxPending: 3,                 // cereri in asteptare (inca nepornite)
    hourBudget: 3000,              // apeluri Open-Meteo pe ora (ponderat)
    dayBudget: 8000,               // apeluri Open-Meteo pe zi (ponderat)
    timers: null,                  // { setTimeout, clearTimeout } injectabil in teste
});

/** URL-ul Open-Meteo pentru o zi intreaga a unui strat (fara nimic de la client). */
function fieldDayUpstreamUrl(layer, day, grid = FIELD_GRID) {
    const spec = FIELD_DAY_LAYERS[layer];
    const points = fieldGridPoints(grid);
    const params = new URLSearchParams({
        latitude: points.latitude.join(','),
        longitude: points.longitude.join(','),
        hourly: `${spec.speedVariable},${spec.directionVariable}`,
        start_date: day,
        end_date: day,
        timezone: 'GMT',
    });
    if (layer === 'wind') {
        params.set('wind_speed_unit', 'ms');
        params.set('models', 'era5');
        return `https://archive-api.open-meteo.com/v1/archive?${params}`;
    }
    return `https://marine-api.open-meteo.com/v1/marine?${params}`;
}

/** Validare: doar `source` si `date`, zi reala, nu in viitor, in acoperire; ERA5: dupa intarzierea de publicare. */
function parseFieldDayRequest(layer, searchParams, nowMs) {
    const spec = FIELD_DAY_LAYERS[layer];
    const request = parseFirmsDayRequest(searchParams, nowMs, { minDay: spec.minDay });
    if (!request.ok) return request;
    const latestPublished = isoDayUtc(nowMs - spec.publishLagDays * DAY_MS);
    if (request.day > latestPublished) return { ok: false, status: 404, error: 'not-yet-published' };
    return request;
}

const round2 = value => Math.round(value * 100) / 100;

/**
 * Raspuns Open-Meteo (array de 612 puncte, 24 de ore) -> payload compact:
 * viteza in m/s (0.01), directie in grade (1), null pentru lipsa (uscat la
 * curenti). Directie -> u/v NU se face aici: ramane doar in client.
 *   { kind: 'ok', payload } | { kind: 'not-published' } | { kind: 'invalid' }
 */
function normalizeFieldDay(layer, day, bodyText, grid = FIELD_GRID) {
    const spec = FIELD_DAY_LAYERS[layer];
    const points = fieldGridPoints(grid);
    let parsed;
    try { parsed = JSON.parse(bodyText); } catch { return { kind: 'invalid' }; }
    const list = Array.isArray(parsed) ? parsed : [parsed];
    if (list.length !== points.count) return { kind: 'invalid' };
    const times = list[0]?.hourly?.time;
    if (!Array.isArray(times) || times.length !== 24) return { kind: 'invalid' };
    const speed = new Array(24 * points.count);
    const direction = new Array(24 * points.count);
    let present = 0;
    for (let i = 0; i < points.count; i++) {
        const hourly = list[i]?.hourly || {};
        for (let h = 0; h < 24; h++) {
            const s = hourly[spec.speedVariable]?.[h];
            const d = hourly[spec.directionVariable]?.[h];
            const ok = s !== null && s !== undefined && d !== null && d !== undefined && Number.isFinite(Number(s)) && Number.isFinite(Number(d));
            speed[h * points.count + i] = ok ? round2(Number(s) * spec.speedFactor) : null;
            direction[h * points.count + i] = ok ? Math.round(Number(d)) % 360 : null;
            if (ok) present += 1;
        }
    }
    if (present === 0) return { kind: 'not-published' };
    return {
        kind: 'ok',
        payload: {
            day,
            layer,
            source: spec.source,
            model: spec.model,
            grid: { width: points.width, height: points.height, latMin: grid.latMin, lonMin: grid.lonMin, step: grid.step },
            times,
            speedUnit: 'm/s',
            directionConvention: spec.directionConvention,
            speed,
            direction,
        },
    };
}

/** >= 100 de zile: imuabil; mai nou: 24 h, max-age=86400. */
function fieldDayCachePolicy(day, nowMs, defaults = FIELD_DAY_DEFAULTS) {
    const ageDays = (Date.parse(`${isoDayUtc(nowMs)}T00:00:00Z`) - Date.parse(`${day}T00:00:00Z`)) / DAY_MS;
    return ageDays >= defaults.immutableAfterDays
        ? { ttlMs: Infinity, cacheControl: 'public, max-age=604800, immutable' }
        : { ttlMs: defaults.recentTtlMs, cacheControl: 'public, max-age=86400' };
}

/**
 * Coada seriala cu spatiere minima intre PORNIRILE sarcinilor (cota pe minut
 * a Open-Meteo). enqueue(task) -> { startsAt, position, promise }.
 * Timerele sunt ale cozii si se curata la dispose().
 */
function createSpacedQueue({ spacingMs, now = Date.now, timers = null }) {
    const setTimer = timers?.setTimeout || setTimeout;
    const clearTimer = timers?.clearTimeout || clearTimeout;
    let tail = -Infinity;       // pornirea planificata a ultimei sarcini
    const pending = new Set();  // sarcini planificate, inca nepornite
    let disposed = false;
    return {
        nextStart() { return Math.max(now(), tail + spacingMs); },
        pendingCount() { return pending.size; },
        firstPendingStart() {
            let first = Infinity;
            for (const job of pending) first = Math.min(first, job.startsAt);
            return first;
        },
        enqueue(task) {
            const startsAt = Math.max(now(), tail + spacingMs);
            tail = startsAt;
            const job = { startsAt, position: pending.size + 1, timer: null };
            job.promise = new Promise((resolve) => {
                const run = () => {
                    pending.delete(job);
                    job.timer = null;
                    if (disposed) { resolve({ kind: 'error', error: 'proxy shutting down' }); return; }
                    Promise.resolve().then(task).then(resolve, (error) => resolve({ kind: 'error', error: error?.message || 'upstream failure' }));
                };
                job.run = run;
                const delay = startsAt - now();
                if (delay <= 0) { run(); return; }
                pending.add(job);
                job.timer = setTimer(run, delay);
                job.timer?.unref?.();
            });
            return job;
        },
        dispose() {
            disposed = true;
            for (const job of [...pending]) {
                if (job.timer) clearTimer(job.timer);
                job.run(); // rezolva cu "proxy shutting down", nu ramane agatata
            }
            pending.clear();
        },
    };
}

/** LRU mic in memorie (Map pastreaza ordinea de inserare). */
function createMemoryLru(limit) {
    const entries = new Map();
    return {
        get(key) {
            if (!entries.has(key)) return null;
            const value = entries.get(key);
            entries.delete(key);
            entries.set(key, value);
            return value;
        },
        set(key, value) {
            entries.delete(key);
            entries.set(key, value);
            while (entries.size > limit) entries.delete(entries.keys().next().value);
        },
        get size() { return entries.size; },
    };
}

/**
 * OPS-01: ce se sterge dintr-un cache peste limita. Raman cele mai noi (mtime = scrierea), cat incap
 * in maxFiles / maxBytes; restul pleaca, cele mai vechi primele. Un fisier mai mare decat toata limita
 * pleaca singur, fara sa le scoata pe celelalte.
 */
function filesOverLimit(files, { maxFiles, maxBytes }) {
    const over = [];
    let count = 0;
    let bytes = 0;
    for (const file of [...files].sort((a, b) => b.mtimeMs - a.mtimeMs)) {
        if (file.size > maxBytes) { over.push(file); continue; }
        count += 1;
        bytes += file.size;
        if (count > maxFiles || bytes > maxBytes) over.push(file);
    }
    return over.reverse();
}

/** Fisierul, daca mai exista (alt proces il poate sterge intre timp); altfel null. */
function cacheFile(directory, name) {
    const filePath = path.join(directory, name);
    try {
        const stat = fs.statSync(filePath);
        return { filePath, size: stat.size, mtimeMs: stat.mtimeMs };
    } catch {
        return null;
    }
}

/**
 * Sterge fisierele date; o stergere esuata se scrie in jurnal si nu opreste nimic (se reincearca la
 * curatarea urmatoare). Cache-ul se citeste intreg, sincron (readFileSync), deci in acest proces nicio
 * stergere nu cade in mijlocul unei citiri; un fisier rescris dupa masurare ramane.
 */
function removeCacheFiles(files) {
    let removed = 0;
    let failed = null;
    for (const file of files) {
        try {
            if (fs.statSync(file.filePath).mtimeMs !== file.mtimeMs) continue;
            fs.unlinkSync(file.filePath);
            removed += 1;
        } catch (err) {
            if (err.code !== 'ENOENT') failed = err;
        }
    }
    if (failed) console.warn('[proxy] cache cleanup: a file could not be deleted:', failed.code || failed.message);
    return removed;
}

function pruneFiles(directory, matches, limits) {
    let names;
    try { names = fs.readdirSync(directory); } catch { return 0; }
    return removeCacheFiles(filesOverLimit(names.filter(matches).map(name => cacheFile(directory, name)).filter(Boolean), limits));
}

/** Pastreaza cel mult maxFiles / maxBytes fisiere `<prefix>*.json`; sterge intai cele mai vechi (mtime). */
function pruneCacheDirectory(directory, prefix, limits) {
    return pruneFiles(directory, name => name.startsWith(prefix) && name.endsWith('.json'), limits);
}

/** OPS-01: limita comuna a surselor live (EONET, GDACS, FIRMS). */
function pruneLiveCache(directory, limits = LIVE_CACHE_LIMITS) {
    return pruneFiles(directory, name => LIVE_CACHE_FILE.test(name), limits);
}

/**
 * OPS-01: aceeasi limita la pornire, pentru un cache ramas peste ea (limita micsorata, fara nicio scriere
 * noua). Masurarea e asincrona, ca serverul sa raspunda intre timp; stopped() o opreste la inchidere.
 */
async function pruneFilesAtStart(directory, matches, limits, stopped) {
    let names;
    try { names = await fs.promises.readdir(directory); } catch { return 0; }
    const files = [];
    const leftovers = [];
    for (const name of names) {
        const temp = name.endsWith('.tmp');
        if (!temp && !matches(name)) continue;
        if (stopped()) return 0;
        const filePath = path.join(directory, name);
        const stat = await fs.promises.stat(filePath).catch(() => null);
        if (!stat) continue;
        const file = { filePath, size: stat.size, mtimeMs: stat.mtimeMs };
        if (!temp) files.push(file);
        else if (Date.now() - stat.mtimeMs > LEFTOVER_TEMP_MS) leftovers.push(file);
    }
    return stopped() ? 0 : removeCacheFiles([...leftovers, ...filesOverLimit(files, limits)]);
}

/** true daca Accept-Encoding contine gzip cu q > 0 (ex. "gzip, br", nu "gzip;q=0"). */
function acceptsGzip(header) {
    return String(header || '').split(',').some(part => {
        const [coding, ...params] = part.trim().toLowerCase().split(';');
        if (coding.trim() !== 'gzip') return false;
        const q = params.map(param => param.trim()).find(param => param.startsWith('q='));
        return q === undefined || Number(q.slice(2)) > 0;
    });
}

/**
 * Trimite JSON cu Content-Length corect; peste GZIP_MIN_BYTES si doar daca
 * cererea accepta gzip, corpul e comprimat (zlib, disponibil in Node 18 si 22).
 * Vary: Origin, Accept-Encoding e setat global de server.
 */
function sendJson(res, statusCode, payload, extraHeaders = {}) {
    const body = Buffer.from(JSON.stringify(payload), 'utf8');
    const headers = { 'Content-Type': 'application/json; charset=utf-8', ...extraHeaders };
    const writeBody = (buffer, extraHeaders = {}) => {
        if (res.destroyed || res.headersSent) return;
        res.writeHead(statusCode, { ...headers, ...extraHeaders, 'Content-Length': buffer.length });
        res.end(buffer);
    };
    if (body.length <= GZIP_MIN_BYTES || !acceptsGzip(res.req?.headers['accept-encoding'])) {
        writeBody(body);
        return Promise.resolve();
    }
    return new Promise(resolve => {
        zlib.gzip(body, (error, compressed) => {
            if (error) writeBody(body);
            else writeBody(compressed, { 'Content-Encoding': 'gzip' });
            resolve();
        });
    });
}

/**
 * Orchestreaza fetch + cache pentru o sursa: un cache mai nou decat TTL-ul
 * sursei se serveste direct ('cache-fresh'); altfel incearca live, la esec
 * serveste ultimul cache bun (marcat clar ca atare), la esec total
 * fara niciun cache anterior, intoarce eroare JSON explicita.
 */
/**
 * options (toate optionale; folosite de firms-day, LOT 9):
 *   ttlMs         suprascrie CACHE_TTL[source] (Infinity = imuabil)
 *   cacheControl  header Cache-Control pe raspunsurile reusite; erorile si
 *                 stale-cache primesc no-store
 *   memory        LRU {get, set} consultat inaintea discului
 *   beforeFetch   () => null | { status, error, retryAfterS }: refuza apelul
 *                 upstream (ex. bucket global), fara a consuma din el la cache hit
 *   fetchShared   (url, fetch) => Promise: deduplica apelurile concurente
 *   afterWrite    () => void, dupa scrierea unui fisier nou (ex. prune)
 */
async function proxyWithCache(upstream, res, source, cacheKey, upstreamUrl, normalize, options = {}) {
    const { ttlMs: ttlOverride, cacheControl = null, memory = null, beforeFetch = null, fetchShared = null, afterWrite = null } = options;
    const okHeaders = cacheControl ? { 'Cache-Control': cacheControl } : {};
    const errorHeaders = cacheControl ? { 'Cache-Control': 'no-store' } : {};
    const filePath = cachePath(source, cacheKey, upstream.cacheDirectory);
    const memoryKey = `${source}:${cacheKey}`;
    const cached = memory?.get(memoryKey) || readCache(filePath);

    // Marcaj onest: 'cache-fresh' pastreaza proxyFetchedAt-ul original, nu pretinde 'live'.
    const ttlMs = ttlOverride !== undefined ? ttlOverride : (upstream.cacheTtl[source] || 0) * 1000;
    const ageMs = upstream.now() - Date.parse(cached?.proxyFetchedAt || '');
    if (cached && ttlMs > 0 && Number.isFinite(ageMs) && ageMs >= 0 && ageMs < ttlMs) {
        const { proxyError: _staleError, ...fresh } = cached;
        memory?.set(memoryKey, cached);
        await sendJson(res, 200, { ...fresh, proxyStatus: 'cache-fresh' }, okHeaders);
        return;
    }

    const refused = beforeFetch ? beforeFetch() : null;
    const doFetch = () => upstream.fetchUpstream(upstreamUrl, {
        get: upstream.upstreamGet,
        maxBytes: upstream.maxUpstreamBytes,
    });
    const result = refused
        ? { ok: false, body: null, statusCode: 0, error: refused.error, refused }
        : await (fetchShared ? fetchShared(upstreamUrl, doFetch) : doFetch());

    if (result.ok) {
        let normalized = null;
        try {
            normalized = normalize(result.body);
        } catch {
            normalized = null;
        }
        if (normalized !== null) {
            const payload = {
                proxySource: source,
                proxyStatus: 'live',
                proxyFetchedAt: new Date(upstream.now()).toISOString(),
                data: normalized,
            };
            writeCache(filePath, payload);
            memory?.set(memoryKey, payload);
            afterWrite?.();
            await sendJson(res, 200, payload, okHeaders);
            return;
        }
    }

    // Upstream a esuat sau normalizarea a esuat - incercam cache-ul.
    if (cached) {
        const stale = { ...cached, proxyStatus: 'stale-cache', proxyError: result.error || 'normalize failed' };
        await sendJson(res, 200, stale, errorHeaders);
        return;
    }

    // Refuz local (ex. bucket epuizat): statusul lui, cu Retry-After daca exista.
    if (result.refused) {
        const headers = { ...errorHeaders };
        if (result.refused.retryAfterS) headers['Retry-After'] = String(result.refused.retryAfterS);
        await sendJson(res, result.refused.status || 503, {
            proxySource: source,
            proxyStatus: 'error',
            proxyError: result.refused.error,
        }, headers);
        return;
    }

    // Nimic - nici live, nici cache. Eroare clara, nu tacere.
    await sendJson(res, 502, {
        proxySource: source,
        proxyStatus: 'error',
        proxyError: result.error || 'unknown upstream failure',
    }, errorHeaders);
}

class PayloadTooLargeError extends Error {
    constructor() {
        super('payload too large');
        this.code = 'PAYLOAD_TOO_LARGE';
    }
}

class ConversionCancelledError extends Error {
    constructor() {
        super('conversion cancelled');
        this.code = 'CONVERSION_CANCELLED';
    }
}

/** Citeste corpul cererii ca Buffer brut, cu o limita de dimensiune. */
function readRawBody(req, maxBytes) {
    const declaredLength = Number.parseInt(req.headers['content-length'] || '', 10);
    if (Number.isSafeInteger(declaredLength) && declaredLength > maxBytes) {
        return Promise.reject(new PayloadTooLargeError());
    }

    return new Promise((resolve, reject) => {
        const chunks = [];
        let total = 0;
        let settled = false;
        const finish = (callback, value) => {
            if (settled) return;
            settled = true;
            callback(value);
        };
        const onData = chunk => {
            total += chunk.length;
            if (total > maxBytes) {
                req.removeListener('data', onData);
                req.resume(); // Drain without retaining more input in application memory.
                finish(reject, new PayloadTooLargeError());
                return;
            }
            chunks.push(chunk);
        };
        req.on('data', onData);
        req.once('end', () => finish(resolve, Buffer.concat(chunks)));
        req.once('error', error => finish(reject, error));
        req.once('aborted', () => finish(reject, new ConversionCancelledError()));
    });
}

function removeTempFile(filePath) {
    return fs.promises.unlink(filePath).catch(error => {
        if (error.code !== 'ENOENT') console.warn('[proxy] temp cleanup failed:', error.message);
    });
}

/** Ruleaza FFmpeg pe fisierul WebM de la webmPath, produce mp4Path. */
function runFfmpegToH264(webmPath, mp4Path, {
    signal,
    timeoutMs = FFMPEG_TIMEOUT_MS,
    spawnProcess = spawn,
} = {}) {
    return new Promise((resolve, reject) => {
        let stderr = '';
        let settled = false;
        let cancelled = false;
        let timedOut = false;
        const finish = (callback, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            signal?.removeEventListener('abort', onAbort);
            callback(value);
        };
        const ffmpeg = spawnProcess('ffmpeg', [
            '-nostdin',
            '-y',
            '-i', webmPath,
            '-c:v', 'libx264',
            '-crf', '18',
            '-preset', 'slow',
            '-c:a', 'aac',
            '-movflags', '+faststart',
            mp4Path
        ]);
        const stopProcess = () => {
            if (!ffmpeg.killed) ffmpeg.kill('SIGKILL');
        };
        const onAbort = () => {
            cancelled = true;
            stopProcess();
        };
        const timer = setTimeout(() => {
            timedOut = true;
            stopProcess();
        }, timeoutMs);

        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
        ffmpeg.stderr?.on('data', chunk => { stderr += chunk; });
        ffmpeg.once('error', err => {
            finish(reject, err.code === 'ENOENT' ? new Error('ffmpeg not found on PATH') : err);
        });
        ffmpeg.once('close', code => {
            if (timedOut) return finish(reject, new Error('ffmpeg timeout'));
            if (cancelled) return finish(reject, new ConversionCancelledError());
            if (code === 0) return finish(resolve);
            return finish(reject, new Error(`ffmpeg exited with code ${code}: ${stderr.slice(-800)}`));
        });
    });
}

function streamFileToResponse(filePath, res) {
    return new Promise((resolve, reject) => {
        const output = fs.createReadStream(filePath);
        let settled = false;
        const finish = (callback, value) => {
            if (settled) return;
            settled = true;
            output.destroy();
            callback(value);
        };
        output.once('error', error => finish(reject, error));
        res.once('error', error => finish(reject, error));
        output.once('close', () => finish(resolve));
        res.once('close', () => {
            if (!res.writableEnded) finish(reject, new ConversionCancelledError());
        });
        output.pipe(res);
    });
}

async function handleConvertToH264(req, res, {
    maxUploadBytes = MAX_UPLOAD_BYTES,
    timeoutMs = FFMPEG_TIMEOUT_MS,
    runFfmpeg = runFfmpegToH264,
    tempDirectory = os.tmpdir(),
    acquireConversion = () => true,
    releaseConversion = () => {},
    onConversionSettled = () => {},
} = {}) {
    if (req.method !== 'POST') {
        res.writeHead(405, { 'Content-Type': 'application/json', 'Allow': 'POST, OPTIONS' });
        res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'Use POST with the WebM body.' }));
        return;
    }

    if (!acquireConversion()) {
        res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '1' });
        res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'H.264 converter is busy. Try again shortly.' }));
        return;
    }

    const stamp = `${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;
    const webmPath = path.join(tempDirectory, `leo-reel-${stamp}.webm`);
    const mp4Path = path.join(tempDirectory, `leo-reel-${stamp}.mp4`);
    const abortController = new AbortController();
    const cancelForDisconnect = () => {
        if (!res.writableEnded) abortController.abort();
    };
    req.once('aborted', cancelForDisconnect);
    res.once('close', cancelForDisconnect);

    try {
        const webmData = await readRawBody(req, maxUploadBytes);
        if (!webmData.length) {
            res.writeHead(400, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'Empty request body.' }));
            return;
        }
        await fs.promises.writeFile(webmPath, webmData);

        await runFfmpeg(webmPath, mp4Path, { signal: abortController.signal, timeoutMs });
        if (abortController.signal.aborted) throw new ConversionCancelledError();

        const mp4Stat = await fs.promises.stat(mp4Path);
        res.writeHead(200, {
            'Content-Type': 'video/mp4',
            'Content-Length': mp4Stat.size
        });
        await streamFileToResponse(mp4Path, res);
    } catch (err) {
        const message = err.message || 'unknown conversion failure';
        console.warn('[proxy] /convert-h264 failed:', message);
        if (!res.headersSent && !res.destroyed) {
            const status = err.code === 'PAYLOAD_TOO_LARGE' ? 413 : 500;
            res.writeHead(status, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ proxyStatus: 'error', proxyError: message }));
        }
    } finally {
        req.removeListener('aborted', cancelForDisconnect);
        res.removeListener('close', cancelForDisconnect);
        releaseConversion();
        await Promise.all([removeTempFile(webmPath), removeTempFile(mp4Path)]);
        onConversionSettled();
    }
}

// ---------------------------------------------------------------------
// Helioviewer (LOT 86, SUN-02): /helioviewer/<endpoint>, imagini SDO pentru
// Living Sun. Lista stricta de endpoint-uri si parametri; URL-ul upstream se
// construieste AICI, doar din valori validate (niciun URL, cale sau parametru
// al clientului nu e trimis mai departe -> fara SSRF). Redirectarile nu se
// urmeaza. Dalele si antetele sunt imuabile per id de imagine (cache ~30 zile);
// getClosestImage e scurt (5 min; "acum" rotunjit la 5 min, trecutul la minut);
// lista surselor ~24 h.
//   /helioviewer/closest-image?date=YYYY-MM-DDTHH:MM[:SS]Z&sourceId=10
//   /helioviewer/image-header?id=<id intors de closest-image>
//   /helioviewer/tile?id=<id>&x=<int>&y=<int>&scale=1.2|2.4|4.8   (LASCO C2: scale=11.9)
//   /helioviewer/sources
//   /helioviewer/frame?date=YYYY-MM-DDTHH:MM[:SS]Z&sourceId=10&width=512|1024   (LOT 91)
// frame = discul intreg intr-un singur JPEG, pentru time-lapse: data se rotunjeste in
// jos la 30 min, getClosestImage da imaginea (si ora observatiei, trimisa in
// X-Observed-At), downloadImage (API v2) o da micsorata, colorata standard.
// image-header si tile accepta doar id-uri obtinute prin closest-image pentru
// unul dintre instrumentele permise (proxy-ul nu devine un cache Helioviewer general).
// LOT 98 (SUN-07): + SOHO/LASCO C2 (sourceId 4, coroana extinsa), cu regulile ei: dale
// doar la 11.9"/px (imaginea de 1024 px = 2x2 dale), antetul ei (DATE_OBS / TIME_OBS,
// raza ocultorului din blocul <helioviewer>), cadre cu abatere permisa de 15 min.
//   /helioviewer/prewarm   (LOT 97, doar cu antetul X-Prewarm-Token)
// prewarm = cadrele `frame` lipsa din ultimele 24 h (AIA 171 si 304, pas 30 min, 1024 si
// 512 px), cele mai noi intai, cel mult prewarmMaxRequests cereri pe apel. LOT 98: apoi
// LASCO C2, la fel, dupa toti pasii AIA; pentru un pas fara imagine C2 apropiata (lipsa de
// date) nu se descarca nicio poza. Raspunde imediat
// cu ce era in cache si ce urmeaza; cererile continua dupa raspuns, cate 2 deodata, si lasa
// mereu loc vizitatorilor in bugetele globale. `lastRun` = rezultatul rularii anterioare.
// ---------------------------------------------------------------------

const HELIOVIEWER_API_BASE = 'https://api.helioviewer.org/v2';
const HELIOVIEWER_USER_AGENT = 'LuminomorphismLab-LivingSun/1.0 (+https://luminomorphism.ro; Living Sun observatory)';
const HELIOVIEWER_PRODUCTION_ORIGINS = Object.freeze(['https://luminomorphism.ro', 'https://www.luminomorphism.ro']);
const HELIOVIEWER_DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;
const HELIOVIEWER_ENDPOINTS = Object.freeze(['closest-image', 'image-header', 'tile', 'sources', 'frame']);
// sourceId Helioviewer -> numele intors de getClosestImage (verificat la raspuns).
const HELIOVIEWER_SOURCES = Object.freeze({
    9: Object.freeze({ sourceId: 9, name: 'AIA 131', instrument: 'SDO/AIA', measurement: '131 Å' }),
    10: Object.freeze({ sourceId: 10, name: 'AIA 171', instrument: 'SDO/AIA', measurement: '171 Å' }),
    11: Object.freeze({ sourceId: 11, name: 'AIA 193', instrument: 'SDO/AIA', measurement: '193 Å' }),
    13: Object.freeze({ sourceId: 13, name: 'AIA 304', instrument: 'SDO/AIA', measurement: '304 Å' }),
    18: Object.freeze({ sourceId: 18, name: 'HMI Int', instrument: 'SDO/HMI', measurement: 'continuum' }),
    19: Object.freeze({ sourceId: 19, name: 'HMI Mag', instrument: 'SDO/HMI', measurement: 'magnetogram' }),
    // LOT 98: coronograful C2 (2.3 - 8 raze solare dupa Helioviewer). Antetul lui nu are
    // DATE-OBS, DSUN_OBS, RSUN_OBS, CRLN_OBS, CRLT_OBS: are cuvintele-cheie proprii de mai jos.
    4: Object.freeze({
        sourceId: 4, name: 'LASCO C2', instrument: 'SOHO/LASCO', measurement: 'white-light',
        headerKeys: Object.freeze([
            'DATE_OBS', 'TIME_OBS', 'TELESCOP', 'INSTRUME', 'DETECTOR', 'FILTER', 'POLAR', 'EXPTIME', 'NAXIS1', 'NAXIS2',
            'CUNIT1', 'CDELT1', 'CDELT2', 'CRPIX1', 'CRPIX2', 'CRVAL1', 'CRVAL2', 'CROTA', 'CROTA1', 'CROTA2', 'RSUN', 'XCEN', 'YCEN',
        ]),
        requiredHeaderKeys: Object.freeze(['DATE_OBS', 'TIME_OBS', 'NAXIS1', 'NAXIS2', 'CDELT1', 'CDELT2', 'CRPIX1', 'CRPIX2']),
        helioviewerKeys: Object.freeze(['HV_ROCC_INNER', 'HV_ROCC_OUTER']), // din blocul <helioviewer> al antetului JP2
    }),
});
// Cuvinte-cheie FITS pastrate din antetul JP2 (grila SUN-03 din pozitia SDO).
const HELIOVIEWER_HEADER_KEYS = Object.freeze([
    'DATE-OBS', 'T_OBS', 'TELESCOP', 'INSTRUME', 'WAVELNTH', 'NAXIS1', 'NAXIS2',
    'CUNIT1', 'CDELT1', 'CDELT2', 'CRPIX1', 'CRPIX2', 'CRVAL1', 'CRVAL2', 'CROTA2',
    'DSUN_OBS', 'RSUN_OBS', 'RSUN_REF', 'CRLN_OBS', 'CRLT_OBS', 'HGLN_OBS', 'HGLT_OBS', 'CAR_ROT',
]);
const HELIOVIEWER_REQUIRED_HEADER_KEYS = Object.freeze(['DATE-OBS', 'DSUN_OBS', 'RSUN_OBS', 'CRLN_OBS', 'CRLT_OBS']);
// Campul imaginii SDO: 4096 px x 0.6"/px; dalele de 512 px sunt centrate pe Soare.
const HELIOVIEWER_FIELD_ARCSEC = 4096 * 0.6;
const HELIOVIEWER_TILE_PX = 512;
const HELIOVIEWER_DEFAULTS = Object.freeze({
    minDateMs: Date.parse('2010-05-01T00:00:00Z'), // inceputul datelor stiintifice SDO
    futureSkewMs: 10 * 60 * 1000,
    // Cererile "acum" (in ultimele 10 min sau in viitorul tolerat) se rotunjesc la 5 min;
    // datele explicite din trecut raman rotunjite la minut.
    recentWindowMs: 10 * 60 * 1000,
    recentBucketMs: 5 * 60 * 1000,
    tileScales: Object.freeze([1.2, 2.4, 4.8]),    // "/px; 4.8 = tot discul in 2x2 dale
    // LOT 98: dalele surselor cu alt camp decat SDO (sourceId -> scari, latura campului in ").
    sourceTiles: Object.freeze({ 4: Object.freeze({ scales: Object.freeze([11.9]), fieldArcsec: 1024 * 11.9 }) }),
    // LOT 98: regulile de cadru ale unei surse, peste cele de mai jos. C2: o imagine la 12-24 min,
    // trimisa la Helioviewer in loturi, cu zile de intarziere: un pas fara imagine se reverifica la 2 h.
    sourcePolicies: Object.freeze({
        4: Object.freeze({ frameMaxGapMs: 15 * 60 * 1000, frameRecentTtlMs: 2 * 60 * 60 * 1000, prewarmPictureMaxGapMs: 15 * 60 * 1000 }),
    }),
    closestTtlMs: 5 * 60 * 1000,
    headerTtlMs: 30 * DAY_MS,
    tileTtlMs: 30 * DAY_MS,
    sourcesTtlMs: DAY_MS,
    upstreamConcurrency: 4,
    upstreamMaxWaiting: 64,
    upstreamPerMinute: 60,
    upstreamPerHour: 1200,
    clientPerMinute: 240,
    clientMaxTracked: 5000,
    // Diagnostic pentru instalare: HELIOVIEWER_LOG_CLIENT_KEYS=1 scrie in jurnal cheia (IP-ul)
    // vazuta de limita per client, o data per client nou. Implicit oprit (fara IP-uri in jurnal).
    logClientKeys: process.env.HELIOVIEWER_LOG_CLIENT_KEYS === '1',
    memoryEntries: 256,
    knownMemoryEntries: 5000,
    maxJsonBytes: 256 * 1024,
    maxTileBytes: 2 * 1024 * 1024,
    timeoutMs: 15000,
    // OPS-01: fiecare JSON mic ocupa cel putin 4 KiB pe disc, deci si numarul lor conteaza la spatiu.
    // knownMaxFiles ramane peste closest + frameIndex: o imagine aratata de ele trebuie sa fie cunoscuta.
    closestMaxFiles: 1000,
    headerMaxFiles: 2000,
    knownMaxFiles: 6000,
    tileMaxFiles: 4000,
    tileMaxBytes: 150 * 1024 * 1024,   // OPS-01: 300 -> 150 MB
    tilePruneEvery: 5,                 // dale / cadre scrise intre doua curatari (cat se poate depasi limita)
    // frame (LOT 91): pasul time-lapse-ului, latimile permise, cache.
    frameStepMs: 30 * 60 * 1000,
    frameWidths: Object.freeze([512, 1024]),
    frameTtlMs: 30 * DAY_MS,            // cadru stabil (vezi helioviewerFramePolicy)
    frameRecentTtlMs: 5 * 60 * 1000,    // cadru recent: poate sosi o imagine mai apropiata
    frameSettledAfterMs: 2 * 60 * 60 * 1000,
    frameMaxGapMs: 5 * 60 * 1000,
    frameGapFinalAfterMs: 7 * DAY_MS,   // dupa 7 zile o lipsa SDO nu se mai completeaza
    frameIndexMaxFiles: 3000,
    frameMaxFiles: 4000,
    frameMaxBytes: 150 * 1024 * 1024,  // OPS-01: 300 -> 150 MB; 24 h cu toate instrumentele, 1024 si 512 px: cel mult ~60 MB
    // Conexiuni (LOT 97): api.helioviewer.org inchide o conexiune dupa 5 s fara cereri
    // (Keep-Alive: timeout=5). Aici se renunta la ea mai devreme.
    keepAliveIdleMs: 3000,
    // prewarm (LOT 97)
    prewarmSources: Object.freeze([10, 13]),
    prewarmLaterSources: Object.freeze([4]), // LOT 98: dupa toti pasii surselor de mai sus
    prewarmSlots: 48,
    prewarmMaxRequests: 30,
    prewarmConcurrency: 2,
    prewarmMinuteReserve: 20,   // locuri din bugetul pe minut / pe ora lasate vizitatorilor
    prewarmHourReserve: 200,
    prewarmMaxFailures: 3,      // esecuri la rand: Helioviewer nu raspunde, rularea se opreste
});

/** Originea primeste ACAO pe /helioviewer doar daca e productia (cu sau fara www) sau localhost / 127.0.0.1. */
function helioviewerCorsOrigin(origin) {
    if (HELIOVIEWER_PRODUCTION_ORIGINS.includes(origin) || HELIOVIEWER_DEV_ORIGIN.test(origin || '')) return origin;
    return null;
}

/**
 * Cheia clientului pentru limita per client. Direct: adresa socket-ului. In
 * spatele LiteSpeed/Passenger (socket Unix, fara adresa) sau al unui proxy pe
 * loopback: ultima intrare X-Forwarded-For, adaugata de proxy-ul de incredere.
 */
function helioviewerClientKey(req) {
    return helioviewerClient(req).key;
}

/** { key, via: 'x-forwarded-for' | 'socket' } - aceeasi regula ca helioviewerClientKey. */
function helioviewerClient(req) {
    const remote = req.socket?.remoteAddress || '';
    const loopback = !remote || remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
    if (loopback) {
        const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map(item => item.trim()).filter(Boolean);
        if (forwarded.length) return { key: forwarded[forwarded.length - 1].slice(0, 64), via: 'x-forwarded-for' };
    }
    return { key: remote || 'unknown', via: 'socket' };
}

/** Intervalul de dale (x, y) la o scara: [-half, half - 1]. */
function helioviewerTileHalfRange(scale) {
    return helioviewerFieldHalfRange(scale, HELIOVIEWER_FIELD_ARCSEC);
}

/** LOT 98: acelasi interval pentru un camp de alta latura (") decat SDO. */
function helioviewerFieldHalfRange(scale, fieldArcsec) {
    return Math.ceil(fieldArcsec / scale / 2 / HELIOVIEWER_TILE_PX);
}

/** Scarile de dale ale unei surse si latura campului ei (LOT 98). */
function helioviewerSourceTiles(sourceId, config = HELIOVIEWER_DEFAULTS) {
    return config.sourceTiles?.[sourceId] || { scales: config.tileScales, fieldArcsec: HELIOVIEWER_FIELD_ARCSEC };
}

/** Regulile de cadru pentru o sursa: cele generale, cu ale ei peste (LOT 98). */
function helioviewerSourceConfig(sourceId, config = HELIOVIEWER_DEFAULTS) {
    const own = config.sourcePolicies?.[sourceId];
    return own ? { ...config, ...own } : config;
}

/**
 * Valideaza strict cererea: doar parametrii permisi, fiecare o singura data,
 * valori in format si interval. -> { ok, ... } | { ok: false, status, error }.
 */
function parseHelioviewerRequest(endpoint, searchParams, nowMs, config = HELIOVIEWER_DEFAULTS) {
    const allowed = {
        'closest-image': ['date', 'sourceId'],
        'image-header': ['id'],
        tile: ['id', 'x', 'y', 'scale'],
        sources: [],
        frame: ['date', 'sourceId', 'width'],
    }[endpoint];
    if (!allowed) return { ok: false, status: 404, error: 'unknown-endpoint' };
    const keys = [...searchParams.keys()];
    const unexpected = keys.find(key => !allowed.includes(key));
    if (unexpected !== undefined) return { ok: false, status: 400, error: 'unexpected-parameter' };
    if (new Set(keys).size !== keys.length) return { ok: false, status: 400, error: 'duplicate-parameter' };
    const missing = allowed.find(key => !searchParams.has(key));
    if (missing) return { ok: false, status: 400, error: `missing-${missing}` };
    const value = key => searchParams.get(key);
    const isImageId = text => /^[1-9]\d{0,11}$/.test(text);

    if (endpoint === 'sources') return { ok: true, endpoint };

    if (endpoint === 'closest-image' || endpoint === 'frame') {
        const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?Z$/.exec(value('date'));
        if (!m) return { ok: false, status: 400, error: 'invalid-date' };
        const [year, month, day, hour, minute, second = '00'] = m.slice(1);
        const ms = Date.UTC(+year, +month - 1, +day, +hour, +minute, +second);
        const back = new Date(ms);
        if (!Number.isFinite(ms) || back.getUTCDate() !== +day || back.getUTCHours() !== +hour
            || back.getUTCMinutes() !== +minute || back.getUTCSeconds() !== +second) {
            return { ok: false, status: 400, error: 'invalid-date' };
        }
        if (ms < config.minDateMs || ms > nowMs + config.futureSkewMs) return { ok: false, status: 400, error: 'date-out-of-range' };
        if (!/^\d{1,3}$/.test(value('sourceId')) || !HELIOVIEWER_SOURCES[Number(value('sourceId'))]) {
            return { ok: false, status: 400, error: 'source-not-allowed' };
        }
        if (endpoint === 'frame') {
            const width = config.frameWidths.find(w => String(w) === value('width'));
            if (width === undefined) return { ok: false, status: 400, error: 'width-not-allowed' };
            const slotMs = ms - (ms % config.frameStepMs);
            return { ok: true, endpoint, slotMs, date: `${new Date(slotMs).toISOString().slice(0, 16)}:00Z`, width, source: HELIOVIEWER_SOURCES[Number(value('sourceId'))] };
        }
        // "Acum": galeata de 5 min (cererile din aceeasi galeata impart cache-ul);
        // trecutul explicit: la minut.
        const bucketMs = ms >= nowMs - config.recentWindowMs ? config.recentBucketMs : 60000;
        const date = `${new Date(ms - (ms % bucketMs)).toISOString().slice(0, 16)}:00Z`;
        return { ok: true, endpoint, date, source: HELIOVIEWER_SOURCES[Number(value('sourceId'))] };
    }

    if (!isImageId(value('id'))) return { ok: false, status: 400, error: 'invalid-id' };
    if (endpoint === 'image-header') return { ok: true, endpoint, id: value('id') };

    if (!/^\d{1,2}(\.\d{1,3})?$/.test(value('scale'))) return { ok: false, status: 400, error: 'invalid-scale' };
    // SDO sau o sursa cu dale proprii (LOT 98); hvHandleTile verifica apoi scara fata de sursa imaginii.
    const fields = [{ scales: config.tileScales, fieldArcsec: HELIOVIEWER_FIELD_ARCSEC }, ...Object.values(config.sourceTiles || {})];
    const field = fields.find(f => f.scales.includes(Number(value('scale'))));
    if (!field) return { ok: false, status: 400, error: 'scale-not-allowed' };
    const scale = Number(value('scale'));
    const half = helioviewerFieldHalfRange(scale, field.fieldArcsec);
    const coord = text => (/^-?\d{1,2}$/.test(text) ? Number(text) : NaN);
    const x = coord(value('x'));
    const y = coord(value('y'));
    if (![x, y].every(c => Number.isInteger(c) && c >= -half && c <= half - 1)) {
        return { ok: false, status: 400, error: 'tile-out-of-range' };
    }
    return { ok: true, endpoint, id: value('id'), x, y, scale };
}

/**
 * Cat timp ramane valabila imaginea aleasa pentru un pas al time-lapse-ului.
 * Stabila (zile): pasul are peste 2 h si imaginea e la cel mult 5 min de el, sau
 * pasul are peste 7 zile. Altfel scurt: Helioviewer mai primeste imagini.
 */
function helioviewerFramePolicy(slotMs, observedAt, nowMs, config = HELIOVIEWER_DEFAULTS) {
    const ageMs = nowMs - slotMs;
    const gapMs = Math.abs(Date.parse(observedAt) - slotMs);
    const settled = ageMs >= config.frameGapFinalAfterMs || (ageMs >= config.frameSettledAfterMs && gapMs <= config.frameMaxGapMs);
    return settled
        ? { settled, ttlMs: config.frameTtlMs, cacheControl: `public, max-age=${Math.floor(config.frameTtlMs / 1000)}` }
        : { settled, ttlMs: config.frameRecentTtlMs, cacheControl: 'public, max-age=60' };
}

/** getClosestImage -> metadatele imaginii; null daca raspunsul nu e al sursei cerute. */
function normalizeHelioviewerClosest(body, source) {
    const decoded = JSON.parse(body);
    if (!decoded || typeof decoded !== 'object' || decoded.error) return null;
    const id = String(decoded.id ?? '');
    if (!/^[1-9]\d{0,11}$/.test(id) || decoded.name !== source.name) return null;
    const observedMs = Date.parse(`${String(decoded.date || '').replace(' ', 'T')}Z`);
    if (!Number.isFinite(observedMs)) return null;
    const num = key => (typeof decoded[key] === 'number' && Number.isFinite(decoded[key]) ? decoded[key] : null);
    return {
        id,
        sourceId: source.sourceId,
        name: decoded.name,
        instrument: source.instrument,
        measurement: source.measurement,
        // Data imaginii in Helioviewer (UTC, la secunda): timpul observatiei, nu al cererii.
        observedAt: new Date(observedMs).toISOString(),
        scale: num('scale'),
        width: num('width'),
        height: num('height'),
        refPixelX: num('refPixelX'),
        refPixelY: num('refPixelY'),
        offsetX: num('offsetX'),
        offsetY: num('offsetY'),
        rotation: num('rotation'),
        rsun: num('rsun'),
        dsun: num('dsun'),
        layeringOrder: num('layeringOrder'),
    };
}

/**
 * getJP2Header (XML) -> doar cuvintele-cheie FITS din lista; null fara cele obligatorii.
 * source: sursa imaginii; LOT 98: o sursa cu lista ei (LASCO C2) o foloseste pe aceea, plus
 * cateva valori din blocul <helioviewer>; SDO ramane neschimbat.
 */
function normalizeHelioviewerHeader(body, id, source = null) {
    const text = String(body || '');
    const fits = /<fits>([\s\S]*?)<\/fits>/.exec(text);
    if (!fits) return null;
    const keywords = {};
    const read = (block, list) => {
        for (const key of list) {
            const m = new RegExp(`<${key}>([^<]{0,80})</${key}>`).exec(block);
            if (!m) continue;
            const raw = m[1].trim();
            keywords[key] = /^[-+]?(\d+\.?\d*|\.\d+)(e[-+]?\d+)?$/i.test(raw) ? Number(raw) : raw;
        }
    };
    read(fits[1], source?.headerKeys || HELIOVIEWER_HEADER_KEYS);
    if (source?.helioviewerKeys) read(/<helioviewer>([\s\S]*?)<\/helioviewer>/.exec(text)?.[1] || '', source.helioviewerKeys);
    if (!(source?.requiredHeaderKeys || HELIOVIEWER_REQUIRED_HEADER_KEYS).every(key => keywords[key] !== undefined)) return null;
    return { id, keywords };
}

/** getDataSources (verbose) -> doar cele 6 instrumente permise; null daca lipseste vreunul. */
function normalizeHelioviewerSources(body) {
    const decoded = JSON.parse(body);
    const found = new Map();
    const walk = node => {
        if (!node || typeof node !== 'object') return;
        if (Number.isInteger(node.sourceId) && HELIOVIEWER_SOURCES[node.sourceId]) {
            const source = HELIOVIEWER_SOURCES[node.sourceId];
            found.set(node.sourceId, {
                sourceId: node.sourceId,
                name: source.name,
                instrument: source.instrument,
                measurement: source.measurement,
                nickname: typeof node.nickname === 'string' ? node.nickname : null,
                start: typeof node.start === 'string' ? node.start : null,
                end: typeof node.end === 'string' ? node.end : null,
                layeringOrder: Number.isFinite(node.layeringOrder) ? node.layeringOrder : null,
            });
            return;
        }
        for (const child of Object.values(node)) walk(child);
    };
    walk(decoded);
    if (found.size !== Object.keys(HELIOVIEWER_SOURCES).length) return null;
    return { sources: [...found.values()].sort((a, b) => a.sourceId - b.sourceId) };
}

/** Tipul imaginii dupa semnatura (PNG / JPEG); altceva -> null. */
function helioviewerImageType(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 8) return null;
    if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
    if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
    return null;
}

/** Conexiunea s-a rupt (nu un raspuns HTTP si nu un timeout): singurul caz in care un GET se repeta (LOT 97). */
const CONNECTION_LOST_CODES = Object.freeze(['ECONNRESET', 'EPIPE']);

/**
 * GET spre Helioviewer: Buffer, limita de bytes, timeout, User-Agent propriu,
 * fara redirectari. -> { ok, body, statusCode, contentType, error, connectionLost }.
 * `agent` (optional) pastreaza conexiuni; `agent: false` deschide una noua.
 */
function fetchHelioviewer(url, {
    get = https.get,
    maxBytes = HELIOVIEWER_DEFAULTS.maxJsonBytes,
    timeoutMs = HELIOVIEWER_DEFAULTS.timeoutMs,
    agent,
} = {}) {
    return new Promise(resolve => {
        let settled = false;
        const finish = result => {
            if (settled) return;
            settled = true;
            resolve(result);
        };
        const fail = (error, statusCode = 0, connectionLost = false) => finish({ ok: false, body: null, statusCode, contentType: '', error, connectionLost });
        const options = { headers: { 'User-Agent': HELIOVIEWER_USER_AGENT, Accept: '*/*' } };
        if (agent !== undefined) {
            options.agent = agent;
            options.timeout = timeoutMs; // altfel limita de inactivitate a agentului ar tine si cat dureaza conectarea
        }
        const req = get(url, options, res => {
            const contentType = String(res.headers['content-type'] || '');
            if (res.statusCode < 200 || res.statusCode >= 300) {
                res.resume();
                fail(`HTTP ${res.statusCode}`, res.statusCode);
                return;
            }
            const declared = Number.parseInt(res.headers['content-length'] || '', 10);
            if (Number.isSafeInteger(declared) && declared > maxBytes) {
                fail(`upstream response exceeds ${maxBytes} bytes`, res.statusCode);
                req.destroy();
                return;
            }
            const chunks = [];
            let total = 0;
            res.on('data', chunk => {
                if (settled) return;
                total += chunk.length;
                if (total > maxBytes) {
                    fail(`upstream response exceeds ${maxBytes} bytes`, res.statusCode);
                    req.destroy();
                    return;
                }
                chunks.push(chunk);
            });
            res.on('end', () => finish({ ok: true, body: Buffer.concat(chunks), statusCode: res.statusCode, contentType, error: null }));
            res.on('aborted', () => fail('upstream connection aborted', 0, true));
            res.on('error', err => fail(err.message));
        });
        req.on('error', err => fail(err.message, 0, CONNECTION_LOST_CODES.includes(err.code)));
        req.setTimeout(timeoutMs, () => {
            fail('upstream timeout');
            req.destroy();
        });
    });
}

/** Comparatie in timp constant; fara token configurat nimic nu e acceptat. */
function prewarmTokenMatches(given, expected) {
    if (!expected || typeof given !== 'string' || !given) return false;
    const digest = text => crypto.createHash('sha256').update(text).digest();
    return crypto.timingSafeEqual(digest(given), digest(expected));
}

/**
 * Limita de concurenta cu asteptare marginita: run(task) -> Promise, sau null
 * daca si coada e plina. Fara timere.
 */
function createConcurrencyGate({ max, maxWaiting }) {
    let active = 0;
    const waiting = [];
    const start = task => {
        active += 1;
        return Promise.resolve().then(task).finally(() => {
            active -= 1;
            const next = waiting.shift();
            if (next) next();
        });
    };
    return {
        run(task) {
            if (active < max) return start(task);
            if (waiting.length >= maxWaiting) return null;
            return new Promise(resolve => waiting.push(() => resolve(start(task))));
        },
        get active() { return active; },
        get waiting() { return waiting.length; },
    };
}

/** Pastreaza cel mult maxFiles / maxBytes dale `*.bin` (cele mai vechi pleaca primele). */
function pruneHelioviewerTiles(directory, limits) {
    return pruneFiles(directory, name => name.endsWith('.bin'), limits);
}

// ---------------------------------------------------------------------
// NOAA SWPC (LOT 91): /swpc/<produs>, rezerva pentru src/sun/swpc-client.js cand
// browserul nu ajunge direct la services.swpc.noaa.gov. Lista EXACTA de produse,
// fara parametri; URL-ul upstream se construieste doar din lista (fara SSRF).
// Raspuns: plicul proxyWithCache, cu documentul SWPC neschimbat in `data`.
// TTL = ritmul cu care intreaba clientul (2 / 5 / 10 / 15 / 30 min; un test le compara).
// ---------------------------------------------------------------------

const SWPC_API_BASE = 'https://services.swpc.noaa.gov';
const MINUTE_MS = 60 * 1000;
const SWPC_PRODUCTS = new Map([
    ['products/geospace/propagated-solar-wind-1-hour.json', 2 * MINUTE_MS],
    ['products/noaa-scales.json', 5 * MINUTE_MS],
    ['json/goes/primary/xray-flares-7-day.json', 5 * MINUTE_MS],
    ['json/goes/primary/xrays-6-hour.json', 5 * MINUTE_MS],
    ['products/noaa-planetary-k-index-forecast.json', 10 * MINUTE_MS],
    // Clientul le cere mai rar decat la 10 min (o data la deschidere); pe server raman tot 10 min.
    ['json/goes/primary/xrays-1-day.json', 10 * MINUTE_MS],
    ['json/goes/primary/xrays-3-day.json', 10 * MINUTE_MS],
    ['json/goes/primary/xrays-7-day.json', 10 * MINUTE_MS],
    ['products/geospace/propagated-solar-wind.json', 10 * MINUTE_MS],
    ['json/rtsw/rtsw_wind_1m.json', 10 * MINUTE_MS],
    // Regiunile active (LOT 97): raportul zilnic si lista evenimentelor cu regiunea lor.
    ['json/solar_regions.json', 30 * MINUTE_MS],
    ['json/edited_events.json', 15 * MINUTE_MS],
]);
const SWPC_DEFAULTS = Object.freeze({
    // Aceleasi limite ca /helioviewer, cu contoare proprii.
    upstreamConcurrency: HELIOVIEWER_DEFAULTS.upstreamConcurrency,
    upstreamMaxWaiting: HELIOVIEWER_DEFAULTS.upstreamMaxWaiting,
    upstreamPerMinute: HELIOVIEWER_DEFAULTS.upstreamPerMinute,
    upstreamPerHour: HELIOVIEWER_DEFAULTS.upstreamPerHour,
    clientPerMinute: HELIOVIEWER_DEFAULTS.clientPerMinute,
    clientMaxTracked: HELIOVIEWER_DEFAULTS.clientMaxTracked,
    maxBytes: 12 * 1024 * 1024, // xrays-7-day are ~4,6 MB
    timeoutMs: 7000,            // sub cele 8 s ale clientului: la esec mai apuca sa vina copia veche
});

/** Documentul SWPC, neschimbat; null daca nu e JSON cu continut (obiect sau lista). */
function normalizeSwpc(body) {
    const decoded = JSON.parse(body);
    return decoded && typeof decoded === 'object' && Object.keys(decoded).length ? decoded : null;
}

// ---------------------------------------------------------------------
// 3) SERVER
// ---------------------------------------------------------------------

function createProxyServer({
    maxUploadBytes = MAX_UPLOAD_BYTES,
    maxConcurrent = H264_MAX_CONCURRENT,
    timeoutMs = FFMPEG_TIMEOUT_MS,
    runFfmpeg,
    tempDirectory,
    onConversionSettled,
    allowedOrigins = ALLOWED_ORIGINS,
    h264Enabled = H264_ENABLED,
    basePath = PROXY_BASE_PATH,
    cacheDirectory = CACHE_DIR,
    cacheTtl = CACHE_TTL,
    now = Date.now,
    fetchUpstream: fetchUpstreamImpl = fetchUpstream,
    upstreamGet = https.get,
    maxUpstreamBytes = MAX_UPSTREAM_BYTES,
    firmsMapKey = FIRMS_MAP_KEY,
    firmsDay: firmsDayOptions = {},
    fieldDay: fieldDayOptions = {},
    helioviewer: helioviewerOptions = {},
    swpc: swpcOptions = {},
    prewarmToken = process.env.PREWARM_TOKEN || '',
    liveCacheLimits = LIVE_CACHE_LIMITS,
    onStartupCleanup = () => {},
} = {}) {
    const upstream = {
        cacheDirectory,
        cacheTtl,
        now,
        fetchUpstream: fetchUpstreamImpl,
        upstreamGet,
        maxUpstreamBytes,
    };
    const liveCache = { afterWrite: () => pruneLiveCache(cacheDirectory, liveCacheLimits) };

    // firms-day (LOT 9): stare per server - buget global spre FIRMS, LRU in
    // memorie, deduplicarea cererilor concurente, disponibilitatea MODIS.
    const firmsDayConfig = { ...FIRMS_DAY_DEFAULTS, ...firmsDayOptions };
    const firmsBudget = createUpstreamBudget({ limit: firmsDayConfig.upstreamLimit, windowMs: firmsDayConfig.upstreamWindowMs, now });
    const firmsMemory = createMemoryLru(firmsDayConfig.memoryEntries);
    const firmsInflight = new Map();
    const firmsFetchShared = (key, fetchOnce) => {
        if (firmsInflight.has(key)) return firmsInflight.get(key);
        const pending = Promise.resolve().then(fetchOnce).finally(() => firmsInflight.delete(key));
        firmsInflight.set(key, pending);
        return pending;
    };
    let firmsAvailabilityLoad = null;
    // Granitele MODIS NRT/SP: data_availability cel mult o data la 24 h (disc);
    // la esec, ultima salvata; fara nimic salvat -> null (503 availability-unknown).
    async function getFirmsAvailability() {
        const filePath = cachePath('firms-availability', 'modis', cacheDirectory);
        const saved = readCache(filePath);
        const ageMs = now() - Date.parse(saved?.fetchedAt || '');
        if (saved?.ranges && Number.isFinite(ageMs) && ageMs >= 0 && ageMs < firmsDayConfig.availabilityTtlMs) {
            return saved.ranges;
        }
        if (!firmsAvailabilityLoad) {
            firmsAvailabilityLoad = (async () => {
                if (!firmsBudget.take().ok) return null;
                const result = await fetchUpstreamImpl(`${FIRMS_API_BASE}/data_availability/csv/${firmsMapKey}/ALL`, {
                    get: upstreamGet,
                    maxBytes: maxUpstreamBytes,
                });
                const ranges = result.ok ? parseFirmsAvailability(result.body) : null;
                if (ranges) writeCache(filePath, { fetchedAt: new Date(now()).toISOString(), ranges });
                return ranges;
            })().finally(() => { firmsAvailabilityLoad = null; });
        }
        return (await firmsAvailabilityLoad) || saved?.ranges || null;
    }

    async function handleFirmsDay(url, res) {
        const noStore = { 'Cache-Control': 'no-store' };
        const fail = (status, error) => sendJson(res, status, { proxySource: 'firms-day', proxyStatus: 'error', proxyError: error }, noStore);
        if (!firmsMapKey) return fail(500, 'FIRMS_MAP_KEY not configured on server');
        const request = parseFirmsDayRequest(url.searchParams, now(), { minDay: firmsDayConfig.minDay });
        if (!request.ok) return fail(request.status, request.error);
        const availability = await getFirmsAvailability();
        if (!availability) return fail(503, 'availability-unknown');
        const firmsSource = chooseFirmsSource(request.day, availability);
        if (!firmsSource) return fail(404, 'no-coverage');
        const { day } = request;
        const policy = firmsDayCachePolicy(day, firmsSource, now(), firmsDayConfig);
        const upstreamUrl = `${FIRMS_API_BASE}/area/csv/${firmsMapKey}/${firmsSource}/world/1/${day}`;
        // Cheia de cache include sursa: o zi NRT nu e servita ca SP dupa reprocesare.
        return proxyWithCache(upstream, res, 'firms-day', `${day}_${firmsSource}`, upstreamUrl, body => {
            const text = String(body || '').trim();
            if (!/^latitude,/.test(text)) return null; // mesaj de eroare FIRMS in loc de CSV
            const reduced = reduceFirmsDayRows(csvToJsonArray(text), { maxRows: firmsDayConfig.maxRows });
            return { day, firmsSource, count: reduced.fires.length, ...reduced };
        }, {
            ttlMs: policy.ttlMs,
            cacheControl: policy.cacheControl,
            memory: firmsMemory,
            beforeFetch: () => {
                const budget = firmsBudget.take();
                return budget.ok ? null : { status: 429, error: 'rate-limited', retryAfterS: budget.retryAfterS };
            },
            fetchShared: firmsFetchShared,
            afterWrite: () => pruneCacheDirectory(cacheDirectory, 'firms_day_', {
                maxFiles: firmsDayConfig.diskMaxFiles,
                maxBytes: firmsDayConfig.diskMaxBytes,
            }),
        });
    }
    let activeConversions = 0;
    const acquireConversion = () => {
        if (activeConversions >= maxConcurrent) return false;
        activeConversions += 1;
        return true;
    };
    const releaseConversion = () => {
        activeConversions = Math.max(0, activeConversions - 1);
    };

    // wind-day / currents-day (LOT 11): o coada seriala comuna pentru TOATE
    // cererile Open-Meteo ale proxy-ului, buget ponderat (orar + zilnic),
    // LRU per strat, deduplicare pe zi, cache negativ pentru zile nepublicate.
    const fieldDayConfig = { ...FIELD_DAY_DEFAULTS, ...fieldDayOptions };
    const fieldPoints = fieldGridPoints();
    const fieldQueue = createSpacedQueue({ spacingMs: fieldDayConfig.spacingMs, now, timers: fieldDayConfig.timers });
    const fieldHourBudget = createUpstreamBudget({ limit: fieldDayConfig.hourBudget, windowMs: 60 * 60 * 1000, now });
    const fieldDayBudget = createUpstreamBudget({ limit: fieldDayConfig.dayBudget, windowMs: DAY_MS, now });
    const fieldMemory = { wind: createMemoryLru(fieldDayConfig.memoryEntries), currents: createMemoryLru(fieldDayConfig.memoryEntries) };
    const fieldInflight = new Map();   // `${layer}:${day}` -> job
    const fieldNegative = new Map();   // `${layer}:${day}` -> { until, error }

    // Admitere: loc in coada si buget pentru cererea noua plus cele in asteptare.
    function admitFieldJob() {
        if (fieldQueue.pendingCount() >= fieldDayConfig.maxPending) {
            const firstStart = fieldQueue.firstPendingStart();
            const waitMs = (Number.isFinite(firstStart) ? firstStart - now() : 0) + fieldDayConfig.spacingMs;
            return { error: 'queue-full', retryAfterS: Math.max(1, Math.ceil(waitMs / 1000)) };
        }
        const cost = fieldPoints.count * (fieldQueue.pendingCount() + 1);
        for (const budget of [fieldHourBudget, fieldDayBudget]) {
            const check = budget.canTake(cost);
            if (!check.ok) return { error: 'rate-limited', retryAfterS: check.retryAfterS };
        }
        return null;
    }

    function scheduleFieldJob(layer, day, key, filePath) {
        const upstreamUrl = fieldDayUpstreamUrl(layer, day);
        const job = fieldQueue.enqueue(async () => {
            for (const budget of [fieldHourBudget, fieldDayBudget]) {
                if (!budget.canTake(fieldPoints.count).ok) return { kind: 'error', error: 'rate-limited' };
            }
            fieldHourBudget.take(fieldPoints.count);
            fieldDayBudget.take(fieldPoints.count);
            const result = await fetchUpstreamImpl(upstreamUrl, { get: upstreamGet, maxBytes: maxUpstreamBytes });
            if (!result.ok) return { kind: 'error', error: result.error || 'upstream failure' };
            const normalized = normalizeFieldDay(layer, day, result.body);
            if (normalized.kind === 'not-published') {
                fieldNegative.set(key, { until: now() + fieldDayConfig.notPublishedTtlMs, error: 'not-yet-published' });
                return normalized;
            }
            if (normalized.kind !== 'ok') return { kind: 'error', error: 'normalize failed' };
            const payload = {
                proxySource: `${layer}-day`,
                proxyStatus: 'live',
                proxyFetchedAt: new Date(now()).toISOString(),
                data: normalized.payload,
            };
            writeCache(filePath, payload);
            fieldMemory[layer].set(key, payload);
            pruneCacheDirectory(cacheDirectory, `${layer}_day_`, { maxFiles: fieldDayConfig.diskMaxFiles, maxBytes: fieldDayConfig.diskMaxBytes });
            return { kind: 'ok', payload };
        });
        job.promise.finally(() => { if (fieldInflight.get(key) === job) fieldInflight.delete(key); });
        fieldInflight.set(key, job);
        return job;
    }

    async function handleFieldDay(layer, url, res) {
        const noStore = { 'Cache-Control': 'no-store' };
        const send = (status, body, headers = noStore) => sendJson(res, status, { proxySource: `${layer}-day`, ...body }, headers);
        const request = parseFieldDayRequest(layer, url.searchParams, now());
        if (!request.ok) return send(request.status, { proxyStatus: 'error', proxyError: request.error });
        const { day } = request;
        const key = `${layer}:${day}`;
        const filePath = cachePath(`${layer}-day`, day, cacheDirectory);
        const policy = fieldDayCachePolicy(day, now(), fieldDayConfig);
        const cached = fieldMemory[layer].get(key) || readCache(filePath);
        const ageMs = now() - Date.parse(cached?.proxyFetchedAt || '');
        if (cached && Number.isFinite(ageMs) && ageMs >= 0 && ageMs < policy.ttlMs) {
            fieldMemory[layer].set(key, cached);
            const { proxyError: _old, ...fresh } = cached;
            return send(200, { ...fresh, proxyStatus: 'cache-fresh' }, { 'Cache-Control': policy.cacheControl });
        }
        const negative = fieldNegative.get(key);
        if (negative && negative.until > now()) return send(404, { proxyStatus: 'error', proxyError: negative.error });

        let job = fieldInflight.get(key);
        if (!job) {
            const refused = admitFieldJob();
            if (refused) {
                if (cached) return send(200, { ...cached, proxyStatus: 'stale-cache', proxyError: refused.error });
                return send(429, { proxyStatus: 'error', proxyError: refused.error, retryAfterS: refused.retryAfterS },
                    { ...noStore, 'Retry-After': String(refused.retryAfterS) });
            }
            job = scheduleFieldJob(layer, day, key, filePath);
        }
        // Inca in coada: raspuns imediat (nu tinem conexiunea minute in sir).
        if (job.startsAt > now()) {
            if (cached) return send(200, { ...cached, proxyStatus: 'stale-cache', proxyError: 'refresh-queued' });
            const retryAfterS = Math.max(1, Math.ceil((job.startsAt - now()) / 1000) + 3);
            return send(202, { proxyStatus: 'queued', retryAfterS, queuePosition: job.position },
                { ...noStore, 'Retry-After': String(retryAfterS) });
        }
        const outcome = await job.promise;
        if (outcome.kind === 'ok') return send(200, outcome.payload, { 'Cache-Control': policy.cacheControl });
        if (outcome.kind === 'not-published') return send(404, { proxyStatus: 'error', proxyError: 'not-yet-published' });
        if (cached) return send(200, { ...cached, proxyStatus: 'stale-cache', proxyError: outcome.error });
        if (outcome.error === 'rate-limited') {
            const retryAfterS = Math.max(fieldHourBudget.canTake(fieldPoints.count).retryAfterS || 0, fieldDayBudget.canTake(fieldPoints.count).retryAfterS || 0, 1);
            return send(429, { proxyStatus: 'error', proxyError: 'rate-limited', retryAfterS }, { ...noStore, 'Retry-After': String(retryAfterS) });
        }
        return send(502, { proxyStatus: 'error', proxyError: outcome.error || 'upstream failure' });
    }

    // Helioviewer (LOT 86): stare per server - concurenta + rata globala spre
    // Helioviewer, limita per client, LRU-uri, deduplicarea cererilor in zbor.
    const hv = { ...HELIOVIEWER_DEFAULTS, ...helioviewerOptions };
    const hvFetch = hv.fetch || fetchHelioviewer;
    const hvLog = hv.log || (line => console.log(line));
    // Diagnosticul de instalare merge pe stderr: pe cPanel doar stderr.log se pastreaza (LOT 91).
    const hvDiagnostic = hv.log || (line => console.error(line));
    const hvGate = createConcurrencyGate({ max: hv.upstreamConcurrency, maxWaiting: hv.upstreamMaxWaiting });
    const hvMinuteBudget = createUpstreamBudget({ limit: hv.upstreamPerMinute, windowMs: 60 * 1000, now });
    const hvHourBudget = createUpstreamBudget({ limit: hv.upstreamPerHour, windowMs: 60 * 60 * 1000, now });
    const hvClients = new Map();      // cheie client -> buget pe minut (ordinea Map = LRU)
    const hvMemory = createMemoryLru(hv.memoryEntries);
    const hvKnown = createMemoryLru(hv.knownMemoryEntries); // id imagine -> sourceId
    const hvInflight = new Map();
    const hvTileDirectory = path.join(cacheDirectory, 'helioviewer-tiles');
    let hvTileWrites = 0;
    const hvFrameDirectory = path.join(cacheDirectory, 'helioviewer-frames');
    let hvFrameWrites = 0;
    const hvNoStore = { 'Cache-Control': 'no-store' };
    const hvAgent = new https.Agent({ keepAlive: true, timeout: hv.keepAliveIdleMs, maxSockets: hv.upstreamConcurrency });
    let hvClosed = false;
    const hvFail = (res, status, error, headers = {}) => sendJson(res, status, { proxySource: 'helioviewer', proxyStatus: 'error', proxyError: error }, { ...hvNoStore, ...headers });
    const hvShared = (key, fetchOnce) => {
        if (hvInflight.has(key)) return hvInflight.get(key);
        const pending = Promise.resolve().then(fetchOnce).finally(() => hvInflight.delete(key));
        hvInflight.set(key, pending);
        return pending;
    };

    function hvTakeUpstreamBudget() {
        for (const budget of [hvMinuteBudget, hvHourBudget]) {
            const check = budget.canTake(1);
            if (!check.ok) return { status: 429, error: 'upstream-rate-limited', retryAfterS: check.retryAfterS };
        }
        hvMinuteBudget.take(1);
        hvHourBudget.take(1);
        return null;
    }

    function hvTakeClientBudget(req) {
        const { key, via } = helioviewerClient(req);
        let budget = hvClients.get(key);
        if (budget) {
            hvClients.delete(key);
        } else {
            budget = createUpstreamBudget({ limit: hv.clientPerMinute, windowMs: 60 * 1000, now });
            while (hvClients.size >= hv.clientMaxTracked) hvClients.delete(hvClients.keys().next().value);
            if (hv.logClientKeys) hvDiagnostic(`[helioviewer] client key ${key} (via ${via})`);
        }
        hvClients.set(key, budget);
        return budget.take(1);
    }

    /** O cerere spre Helioviewer prin poarta de concurenta; jurnal: cale, status, timp, bytes. */
    function hvUpstream(url, maxBytes) {
        const run = hvGate.run(async () => {
            const target = new URL(url);
            const ask = async (agent, timeoutMs) => {
                const started = Date.now();
                const result = await hvFetch(url, { get: upstreamGet, maxBytes, timeoutMs, agent });
                hvLog(`[helioviewer] upstream ${target.pathname}${target.search} -> ${result.ok ? result.statusCode : result.error} ${Date.now() - started} ms ${result.body ? result.body.length : 0} B`);
                return result;
            };
            const started = Date.now();
            const result = await ask(hvAgent, hv.timeoutMs);
            // Conexiune rupta (o conexiune pastrata, inchisa intre timp de server): o singura reincercare, pe o
            // conexiune noua, in acelasi timp total si din aceleasi bugete. Niciodata dupa un raspuns HTTP sau un timeout.
            const leftMs = hv.timeoutMs - (Date.now() - started);
            if (!result.connectionLost || leftMs < 1000 || hvClosed || hvTakeUpstreamBudget()) return result;
            return ask(false, leftMs);
        });
        return run || Promise.resolve({ ok: false, body: null, statusCode: 0, contentType: '', error: 'upstream-busy' });
    }

    // proxyWithCache (abstractia existenta) pentru raspunsurile JSON.
    const hvJsonUpstream = {
        ...upstream,
        maxUpstreamBytes: hv.maxJsonBytes,
        fetchUpstream: async url => {
            const result = await hvUpstream(url, hv.maxJsonBytes);
            return { ...result, body: result.body ? result.body.toString('utf8') : null };
        },
    };
    const hvJsonOptions = (ttlMs, cacheControl, prefix, maxFiles) => ({
        ttlMs,
        cacheControl,
        memory: hvMemory,
        beforeFetch: hvTakeUpstreamBudget,
        fetchShared: hvShared,
        afterWrite: () => pruneCacheDirectory(cacheDirectory, prefix, { maxFiles, maxBytes: Infinity }),
    });

    function hvRememberImage(image) {
        hvKnown.set(image.id, image.sourceId);
        writeCache(cachePath('helioviewer-image', image.id, cacheDirectory), { id: image.id, sourceId: image.sourceId, observedAt: image.observedAt });
        pruneCacheDirectory(cacheDirectory, 'helioviewer_image_', { maxFiles: hv.knownMaxFiles, maxBytes: Infinity });
    }

    function hvIsKnownImage(id) {
        if (hvKnown.get(id) !== null) return true;
        const saved = readCache(cachePath('helioviewer-image', id, cacheDirectory));
        if (!saved || saved.id !== id || !HELIOVIEWER_SOURCES[saved.sourceId]) return false;
        hvKnown.set(id, saved.sourceId);
        return true;
    }

    function hvSendTile(res, status, buffer, proxyStatus, cacheControl) {
        if (res.destroyed || res.headersSent) return;
        res.writeHead(status, {
            'Content-Type': helioviewerImageType(buffer) || 'application/octet-stream',
            'Content-Length': buffer.length,
            'Cache-Control': cacheControl,
            'X-Proxy-Status': proxyStatus,
        });
        res.end(buffer);
    }

    async function hvHandleTile(request, res) {
        const { id, x, y, scale } = request;
        if (!hvIsKnownImage(id)) return hvFail(res, 404, 'unknown-image');
        if (!helioviewerSourceTiles(hvKnown.get(id), hv).scales.includes(scale)) return hvFail(res, 400, 'scale-not-allowed'); // LOT 98: scara sursei imaginii
        const token = value => (value < 0 ? `m${-value}` : String(value));
        const name = `tile_${id}_${String(scale).replace('.', 'p')}_${token(x)}_${token(y)}`;
        const filePath = path.join(hvTileDirectory, `${name}.bin`);
        let cached = null;
        try {
            const stat = fs.statSync(filePath);
            cached = { buffer: fs.readFileSync(filePath), ageMs: now() - stat.mtimeMs };
        } catch {
            cached = null;
        }
        if (cached && !helioviewerImageType(cached.buffer)) cached = null;
        const okCache = `public, max-age=${Math.floor(hv.tileTtlMs / 1000)}, immutable`;
        if (cached && cached.ageMs >= 0 && cached.ageMs < hv.tileTtlMs) {
            return hvSendTile(res, 200, cached.buffer, 'cache-fresh', okCache);
        }
        const upstreamUrl = `${HELIOVIEWER_API_BASE}/getTile/?id=${id}&x=${x}&y=${y}&imageScale=${scale}`;
        if (!hvInflight.has(upstreamUrl)) {
            const refused = hvTakeUpstreamBudget();
            if (refused) {
                if (cached) return hvSendTile(res, 200, cached.buffer, 'stale-cache', 'no-store');
                return hvFail(res, 429, refused.error, { 'Retry-After': String(refused.retryAfterS) });
            }
        }
        // Validarea si scrierea pe disc ruleaza o singura data, in cererea partajata.
        const outcome = await hvShared(upstreamUrl, async () => {
            const result = await hvUpstream(upstreamUrl, hv.maxTileBytes);
            const type = result.ok ? helioviewerImageType(result.body) : null;
            if (!result.ok) return { ok: false, error: result.error || 'upstream failure' };
            if (!type || !/^image\//i.test(result.contentType || type)) return { ok: false, error: 'not-an-image' };
            try {
                fs.mkdirSync(hvTileDirectory, { recursive: true });
                const temp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
                fs.writeFileSync(temp, result.body);
                fs.renameSync(temp, filePath);
                hvTileWrites += 1;
                if (hvTileWrites % hv.tilePruneEvery === 1) {
                    pruneHelioviewerTiles(hvTileDirectory, { maxFiles: hv.tileMaxFiles, maxBytes: hv.tileMaxBytes });
                }
            } catch (err) {
                console.warn('[helioviewer] tile cache write failed:', err.message);
            }
            return { ok: true, body: result.body };
        });
        if (outcome.ok) return hvSendTile(res, 200, outcome.body, 'live', okCache);
        if (cached) return hvSendTile(res, 200, cached.buffer, 'stale-cache', 'no-store');
        return hvFail(res, 502, outcome.error);
    }

    /** Ce stie cache-ul despre imaginea unui pas: { filePath, memoryKey, saved, fresh }. */
    function hvFrameSaved({ source, date, slotMs }) {
        const cacheKey = `${source.sourceId}_${date.replace(/\D/g, '')}`;
        const filePath = cachePath('helioviewer-frame', cacheKey, cacheDirectory);
        const memoryKey = `helioviewer-frame:${cacheKey}`;
        const saved = hvMemory.get(memoryKey) || readCache(filePath);
        const ageMs = now() - Date.parse(saved?.proxyFetchedAt || '');
        const fresh = Boolean(saved?.data) && ageMs >= 0 && ageMs < helioviewerFramePolicy(slotMs, saved.data.observedAt, now(), helioviewerSourceConfig(source.sourceId, hv)).ttlMs;
        return { filePath, memoryKey, saved, fresh };
    }

    /** Imaginea aleasa pentru un pas (30 min) al unui instrument. -> { image, stale } | { refused } | { error }. */
    async function hvFrameImage({ source, date, slotMs }, takeBudget = hvTakeUpstreamBudget) {
        const { filePath, memoryKey, saved, fresh } = hvFrameSaved({ source, date, slotMs });
        if (fresh) {
            hvMemory.set(memoryKey, saved);
            return { image: saved.data, stale: false };
        }
        const upstreamUrl = `${HELIOVIEWER_API_BASE}/getClosestImage/?date=${date}&sourceId=${source.sourceId}`;
        const key = `frame ${upstreamUrl}`;
        if (!hvInflight.has(key)) {
            const refused = takeBudget();
            if (refused) return saved?.data ? { image: saved.data, stale: true, refused } : { refused };
        }
        const outcome = await hvShared(key, async () => {
            const result = await hvUpstream(upstreamUrl, hv.maxJsonBytes);
            if (!result.ok) return { error: result.error || 'upstream failure' };
            let image = null;
            try { image = normalizeHelioviewerClosest(result.body.toString('utf8'), source); } catch { image = null; }
            if (!image) return { error: 'normalize failed' };
            hvRememberImage(image); // image-header si tile merg si pentru imaginea cadrului
            const entry = { proxyFetchedAt: new Date(now()).toISOString(), data: image };
            writeCache(filePath, entry);
            hvMemory.set(memoryKey, entry);
            pruneCacheDirectory(cacheDirectory, 'helioviewer_frame_', { maxFiles: hv.frameIndexMaxFiles, maxBytes: Infinity });
            return { image, stale: false };
        });
        return outcome.error && saved?.data ? { image: saved.data, stale: true, refreshError: outcome.error } : outcome;
    }

    const hvFramePath = (imageId, width) => path.join(hvFrameDirectory, `frame_${imageId}_${width}.bin`);

    /** Un cadru intreg, micsorat (JPEG); fisierul e imuabil per id de imagine si latime. */
    async function hvHandleFrame(request, res) {
        const chosen = await hvFrameImage(request);
        if (chosen.refused && !chosen.image) return hvFail(res, 429, chosen.refused.error, { 'Retry-After': String(chosen.refused.retryAfterS) });
        if (chosen.error) return hvFail(res, 502, chosen.error);
        const { image, stale } = chosen;
        const { width, date, slotMs, source } = request;
        const send = (buffer, status) => {
            res.setHeader('Access-Control-Expose-Headers', 'X-Proxy-Status, Retry-After, X-Observed-At, X-Image-Id, X-Frame-Date');
            res.setHeader('X-Observed-At', image.observedAt); // ora observatiei, nu a pasului cerut
            res.setHeader('X-Image-Id', image.id);
            res.setHeader('X-Frame-Date', date);
            hvSendTile(res, 200, buffer, stale ? 'stale-cache' : status, stale ? 'no-store' : helioviewerFramePolicy(slotMs, image.observedAt, now(), helioviewerSourceConfig(source.sourceId, hv)).cacheControl);
        };
        const picture = await hvFramePicture(image, width);
        if (picture.refused) return hvFail(res, 429, picture.refused.error, { 'Retry-After': String(picture.refused.retryAfterS) });
        return picture.ok ? send(picture.body, picture.status) : hvFail(res, 502, picture.error);
    }

    /** JPEG-ul unei imagini la o latime, de pe disc sau de la Helioviewer. -> { ok, body, status } | { refused } | { ok: false, error }. */
    async function hvFramePicture(image, width, takeBudget = hvTakeUpstreamBudget) {
        const filePath = hvFramePath(image.id, width);
        let cached = null;
        try { cached = fs.readFileSync(filePath); } catch { cached = null; }
        if (cached && helioviewerImageType(cached) === 'image/jpeg') return { ok: true, body: cached, status: 'cache-fresh' };

        const upstreamUrl = `${HELIOVIEWER_API_BASE}/downloadImage/?id=${image.id}&width=${width}&type=jpg`;
        if (!hvInflight.has(upstreamUrl)) {
            const refused = takeBudget();
            if (refused) return { refused };
        }
        return hvShared(upstreamUrl, async () => {
            const result = await hvUpstream(upstreamUrl, hv.maxTileBytes);
            if (!result.ok) return { ok: false, error: result.error || 'upstream failure' };
            if (helioviewerImageType(result.body) !== 'image/jpeg') return { ok: false, error: 'not-an-image' };
            try {
                fs.mkdirSync(hvFrameDirectory, { recursive: true });
                const temp = `${filePath}.${process.pid}.${crypto.randomBytes(4).toString('hex')}.tmp`;
                fs.writeFileSync(temp, result.body);
                fs.renameSync(temp, filePath);
                hvFrameWrites += 1;
                if (hvFrameWrites % hv.tilePruneEvery === 1) {
                    pruneHelioviewerTiles(hvFrameDirectory, { maxFiles: hv.frameMaxFiles, maxBytes: hv.frameMaxBytes });
                }
            } catch (err) {
                console.warn('[helioviewer] frame cache write failed:', err.message);
            }
            return { ok: true, body: result.body, status: 'live' };
        });
    }

    // prewarm (LOT 97): cel mult o rulare deodata; traieste cat serverul (hvClosed o opreste).
    const hvPrewarmReport = cachePath('helioviewer-prewarm', 'last', cacheDirectory); // ramane dupa oprirea procesului
    let hvPrewarmRunning = null;
    let hvPrewarmWarned = false;

    /** Pasii ultimelor 24 h, cei mai noi intai: ce e in cache si ce trebuie cerut. Fara retea. */
    function hvPrewarmPlan() {
        const last = now() - (now() % hv.frameStepMs);
        const plan = { from: null, to: null, total: 0, cached: 0, recheck: 0, gaps: 0, work: [] };
        // LOT 98: intai toate sursele de baza (AIA), apoi cele de dupa (LASCO C2), fiecare grup cele mai noi intai.
        for (const sources of [hv.prewarmSources, hv.prewarmLaterSources || []]) {
            for (let i = 0; i < hv.prewarmSlots; i += 1) {
                const slotMs = last - i * hv.frameStepMs;
                const date = `${new Date(slotMs).toISOString().slice(0, 16)}:00Z`;
                plan.to = plan.to || date;
                plan.from = date;
                for (const sourceId of sources) {
                    const step = { source: HELIOVIEWER_SOURCES[sourceId], date, slotMs };
                    const { saved, fresh } = hvFrameSaved(step);
                    // Un pas fara imagine destul de apropiata (lipsa de date C2): nicio poza de descarcat.
                    const gap = Boolean(saved?.data) && hvPrewarmGap(step, saved.data);
                    const wanted = gap ? 0 : hv.frameWidths.length;
                    const ready = saved?.data && !gap ? hv.frameWidths.filter(width => fs.existsSync(hvFramePath(saved.data.id, width))).length : 0;
                    plan.total += wanted;
                    plan.cached += ready;
                    if (gap) plan.gaps += 1;
                    if (!fresh && ready === wanted) plan.recheck += 1; // pas recent: poate a sosit o imagine mai apropiata
                    if (!fresh || ready < wanted) plan.work.push(step);
                }
            }
        }
        return plan;
    }

    /** LOT 98: imaginea aleasa e prea departe de pas pentru ca pagina sa o arate (prewarmPictureMaxGapMs al sursei). */
    function hvPrewarmGap(step, image) {
        const limit = helioviewerSourceConfig(step.source.sourceId, hv).prewarmPictureMaxGapMs;
        return Number.isFinite(limit) && !(Math.abs(Date.parse(image.observedAt) - step.slotMs) <= limit);
    }

    async function hvPrewarmRun(work) {
        const run = { startedAt: new Date(now()).toISOString(), finishedAt: null, requests: 0, saved: 0, failed: 0, stopped: null, lastError: null };
        let failures = 0;
        const take = () => {
            if (run.requests >= hv.prewarmMaxRequests) return { error: 'prewarm-limit' };
            for (const [budget, reserve] of [[hvMinuteBudget, hv.prewarmMinuteReserve], [hvHourBudget, hv.prewarmHourReserve]]) {
                if (!budget.canTake(1 + reserve).ok) return { error: 'budget-reserved-for-visitors' };
            }
            const refused = hvTakeUpstreamBudget();
            if (!refused) run.requests += 1;
            return refused;
        };
        // true = pasul continua; altfel pasul (sau toata rularea) se opreste aici.
        const accept = result => {
            if (result.refused) { run.stopped = run.stopped || result.refused.error; return false; }
            const error = result.error || result.refreshError; // refreshError: copia veche, dupa un esec
            if (!error) { failures = 0; return true; }
            run.failed += 1;
            run.lastError = error;
            failures += 1;
            if (failures >= hv.prewarmMaxFailures) run.stopped = run.stopped || 'helioviewer-not-answering';
            return false;
        };
        const queue = [...work];
        const worker = async () => {
            while (queue.length && !run.stopped && !hvClosed) {
                const step = queue.shift();
                const chosen = await hvFrameImage(step, take);
                if (!accept(chosen)) continue;
                if (hvPrewarmGap(step, chosen.image)) continue; // LOT 98: lipsa de date, fara poze
                for (const width of [...hv.frameWidths].reverse()) { // 1024 intai
                    if (run.stopped || hvClosed) break;
                    const picture = await hvFramePicture(chosen.image, width, take);
                    if (!accept(picture)) break;
                    if (picture.status === 'live') run.saved += 1;
                }
            }
        };
        await Promise.all(Array.from({ length: hv.prewarmConcurrency }, worker));
        run.finishedAt = new Date(now()).toISOString();
        if (hvClosed) return;
        writeCache(hvPrewarmReport, run);
        hvLog(`[helioviewer] prewarm ${run.requests} requests, ${run.saved} frames saved, ${run.failed} failed${run.stopped ? `, stopped: ${run.stopped}` : ''}`);
    }

    function hvHandlePrewarm(req, res, url) {
        if (req.method !== 'GET') return hvFail(res, 405, 'method-not-allowed', { Allow: 'GET' }); // un HEAD nu porneste nimic
        if (!prewarmTokenMatches(req.headers['x-prewarm-token'], prewarmToken)) {
            if (!prewarmToken && !hvPrewarmWarned) {
                hvPrewarmWarned = true;
                hvDiagnostic('[helioviewer] prewarm refused: PREWARM_TOKEN is not set on the server');
            }
            return hvFail(res, 403, 'forbidden');
        }
        if (url.search) return hvFail(res, 400, 'unexpected-parameter');
        const { work, ...frames } = hvPrewarmPlan();
        const alreadyRunning = Boolean(hvPrewarmRunning);
        if (!alreadyRunning && work.length) {
            hvPrewarmRunning = hvPrewarmRun(work)
                .catch(err => hvDiagnostic(`[helioviewer] prewarm failed: ${err.message}`))
                .finally(() => { hvPrewarmRunning = null; });
        }
        return sendJson(res, work.length || alreadyRunning ? 202 : 200, {
            proxySource: 'helioviewer',
            proxyStatus: alreadyRunning ? 'prewarm-already-running' : (work.length ? 'prewarm-started' : 'prewarm-complete'),
            frames: { ...frames, missing: frames.total - frames.cached },
            maxRequests: hv.prewarmMaxRequests,
            lastRun: readCache(hvPrewarmReport),
        }, hvNoStore);
    }

    async function handleHelioviewer(req, res, url, route, origin) {
        // CORS propriu: doar productia (cu si fara www) + localhost / 127.0.0.1 (nu ALLOWED_ORIGINS_EXTRA).
        res.removeHeader('Access-Control-Allow-Origin');
        res.removeHeader('Access-Control-Allow-Headers');
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        const corsOrigin = helioviewerCorsOrigin(origin);
        if (origin && !corsOrigin) return hvFail(res, 403, 'origin-not-allowed');
        if (corsOrigin) {
            res.setHeader('Access-Control-Allow-Origin', corsOrigin);
            res.setHeader('Access-Control-Expose-Headers', 'X-Proxy-Status, Retry-After');
        }
        if (req.method === 'OPTIONS') {
            res.writeHead(204, { 'Access-Control-Max-Age': '600' });
            res.end();
            return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') return hvFail(res, 405, 'method-not-allowed', { Allow: 'GET, HEAD, OPTIONS' });
        const endpoint = route.startsWith('/helioviewer/') ? route.slice('/helioviewer/'.length) : '';
        if (endpoint !== 'prewarm' && !HELIOVIEWER_ENDPOINTS.includes(endpoint)) return hvFail(res, 404, 'unknown-endpoint');
        const client = hvTakeClientBudget(req); // si pentru prewarm: limiteaza ghicirea token-ului
        if (!client.ok) return hvFail(res, 429, 'client-rate-limited', { 'Retry-After': String(client.retryAfterS) });
        if (endpoint === 'prewarm') return hvHandlePrewarm(req, res, url);
        const request = parseHelioviewerRequest(endpoint, url.searchParams, now(), hv);
        if (!request.ok) return hvFail(res, request.status, request.error);

        if (endpoint === 'tile') return hvHandleTile(request, res);
        if (endpoint === 'frame') return hvHandleFrame(request, res);
        if (endpoint === 'closest-image') {
            const { source, date } = request;
            const upstreamUrl = `${HELIOVIEWER_API_BASE}/getClosestImage/?date=${date}&sourceId=${source.sourceId}`;
            return proxyWithCache(hvJsonUpstream, res, 'helioviewer-closest', `${source.sourceId}_${date.replace(/\D/g, '')}`, upstreamUrl, body => {
                const image = normalizeHelioviewerClosest(body, source);
                if (image) hvRememberImage(image);
                return image;
            }, hvJsonOptions(hv.closestTtlMs, 'public, max-age=60', 'helioviewer_closest_', hv.closestMaxFiles));
        }
        if (endpoint === 'image-header') {
            const { id } = request;
            if (!hvIsKnownImage(id)) return hvFail(res, 404, 'unknown-image');
            const upstreamUrl = `${HELIOVIEWER_API_BASE}/getJP2Header/?id=${id}`;
            return proxyWithCache(hvJsonUpstream, res, 'helioviewer-header', id, upstreamUrl, body => normalizeHelioviewerHeader(body, id, HELIOVIEWER_SOURCES[hvKnown.get(id)]),
                hvJsonOptions(hv.headerTtlMs, `public, max-age=${Math.floor(hv.headerTtlMs / 1000)}, immutable`, 'helioviewer_header_', hv.headerMaxFiles));
        }
        const upstreamUrl = `${HELIOVIEWER_API_BASE}/getDataSources/?verbose=true`;
        return proxyWithCache(hvJsonUpstream, res, 'helioviewer-sources', 'sdo', upstreamUrl, normalizeHelioviewerSources,
            hvJsonOptions(hv.sourcesTtlMs, 'public, max-age=3600', 'helioviewer_sources_', 10));
    }

    // NOAA SWPC (LOT 91): aceleasi reguli ca /helioviewer, cu contoare proprii.
    const sw = { ...SWPC_DEFAULTS, ...swpcOptions };
    const swFetch = sw.fetch || fetchHelioviewer; // GET fara redirectari, cu limita de bytes si User-Agent-ul Living Sun
    const swLog = sw.log || (line => console.log(line));
    const swGate = createConcurrencyGate({ max: sw.upstreamConcurrency, maxWaiting: sw.upstreamMaxWaiting });
    const swMinuteBudget = createUpstreamBudget({ limit: sw.upstreamPerMinute, windowMs: MINUTE_MS, now });
    const swHourBudget = createUpstreamBudget({ limit: sw.upstreamPerHour, windowMs: 60 * MINUTE_MS, now });
    const swClients = new Map();
    const swInflight = new Map();
    const swFail = (res, status, error, headers = {}) => sendJson(res, status, { proxySource: 'swpc', proxyStatus: 'error', proxyError: error }, { 'Cache-Control': 'no-store', ...headers });
    const swUpstream = {
        ...upstream,
        maxUpstreamBytes: sw.maxBytes,
        fetchUpstream: async url => {
            const run = swGate.run(async () => {
                const started = Date.now();
                const result = await swFetch(url, { get: upstreamGet, maxBytes: sw.maxBytes, timeoutMs: sw.timeoutMs });
                swLog(`[swpc] upstream ${new URL(url).pathname} -> ${result.ok ? result.statusCode : result.error} ${Date.now() - started} ms ${result.body ? result.body.length : 0} B`);
                return result;
            });
            const result = await (run || { ok: false, body: null, statusCode: 0, error: 'upstream-busy' });
            return { ...result, body: result.body ? result.body.toString('utf8') : null };
        },
    };

    function swTakeUpstreamBudget() {
        for (const budget of [swMinuteBudget, swHourBudget]) {
            const check = budget.canTake(1);
            if (!check.ok) return { status: 429, error: 'upstream-rate-limited', retryAfterS: check.retryAfterS };
        }
        swMinuteBudget.take(1);
        swHourBudget.take(1);
        return null;
    }

    function swTakeClientBudget(req) {
        const key = helioviewerClientKey(req);
        const budget = swClients.get(key) || createUpstreamBudget({ limit: sw.clientPerMinute, windowMs: MINUTE_MS, now });
        swClients.delete(key); // reinserat la coada: ordinea Map = LRU
        while (swClients.size >= sw.clientMaxTracked) swClients.delete(swClients.keys().next().value);
        swClients.set(key, budget);
        return budget.take(1);
    }

    async function handleSwpc(req, res, url, route, origin) {
        res.removeHeader('Access-Control-Allow-Origin');
        res.removeHeader('Access-Control-Allow-Headers');
        res.setHeader('Access-Control-Allow-Methods', 'GET, HEAD, OPTIONS');
        const corsOrigin = helioviewerCorsOrigin(origin);
        if (origin && !corsOrigin) return swFail(res, 403, 'origin-not-allowed');
        if (corsOrigin) {
            res.setHeader('Access-Control-Allow-Origin', corsOrigin);
            res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
        }
        if (req.method === 'OPTIONS') {
            res.writeHead(204, { 'Access-Control-Max-Age': '600' });
            res.end();
            return;
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') return swFail(res, 405, 'method-not-allowed', { Allow: 'GET, HEAD, OPTIONS' });
        const product = route.startsWith('/swpc/') ? route.slice('/swpc/'.length) : '';
        const ttlMs = SWPC_PRODUCTS.get(product);
        if (ttlMs === undefined) return swFail(res, 404, 'unknown-product');
        const client = swTakeClientBudget(req);
        if (!client.ok) return swFail(res, 429, 'client-rate-limited', { 'Retry-After': String(client.retryAfterS) });
        if (url.search) return swFail(res, 400, 'unexpected-parameter');
        // Dedublare: cererile simultane pentru acelasi produs fac o singura cerere upstream si consuma un singur loc din buget.
        const upstreamUrl = `${SWPC_API_BASE}/${product}`;
        return proxyWithCache(swUpstream, res, 'swpc', product.replace(/\.json$/, ''), upstreamUrl, normalizeSwpc, {
            ttlMs,
            cacheControl: 'public, max-age=60',
            beforeFetch: () => (swInflight.has(upstreamUrl) ? null : swTakeUpstreamBudget()),
            fetchShared: (key, fetchOnce) => {
                if (!swInflight.has(key)) swInflight.set(key, Promise.resolve().then(fetchOnce).finally(() => swInflight.delete(key)));
                return swInflight.get(key);
            },
        });
    }

    const server = http.createServer(async (req, res) => {
    const origin = req.headers.origin || '';
    const originAllowed = allowedOrigins.includes(origin);
    if (originAllowed) {
        res.setHeader('Access-Control-Allow-Origin', origin);
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Vary', 'Origin, Accept-Encoding');

    const url = new URL(req.url, `http://${req.headers.host}`);
    const route = stripBasePath(url.pathname, basePath);

    // LOT 86: ramura Helioviewer, cu CORS, metode si validare proprii.
    if (route === '/helioviewer' || route.startsWith('/helioviewer/')) {
        await handleHelioviewer(req, res, url, route, origin);
        return;
    }

    // LOT 91: ramura NOAA SWPC, cu aceleasi reguli.
    if (route === '/swpc' || route.startsWith('/swpc/')) {
        await handleSwpc(req, res, url, route, origin);
        return;
    }

    // Dezactivat: 404 inainte de orice citire a body-ului; Connection: close
    // inchide socket-ul in loc sa mai primeasca restul uploadului.
    if (route === '/convert-h264' && !h264Enabled) {
        res.writeHead(404, { 'Content-Type': 'application/json', 'Connection': 'close' });
        res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'H.264 conversion is not enabled on this server.' }));
        return;
    }

    // Origin checks limit browser access on this loopback service; they are not authentication.
    if (route === '/convert-h264' && origin && !originAllowed) {
        res.writeHead(403, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'Origin is not allowed for local H.264 conversion.' }));
        return;
    }

    // Exportul din browser trimite mereu Origin; un POST fara Origin nu vine de la el.
    if (route === '/convert-h264' && req.method === 'POST' && !origin) {
        res.writeHead(403, { 'Content-Type': 'application/json', 'Connection': 'close' });
        res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'Origin header is required for H.264 conversion.' }));
        return;
    }

    if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
    }

    if (route === '/convert-h264') {
        await handleConvertToH264(req, res, {
            maxUploadBytes,
            timeoutMs,
            runFfmpeg,
            tempDirectory,
            acquireConversion,
            releaseConversion,
            onConversionSettled,
        });
        return;
    }

    if (route !== '/nasa-proxy') {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ proxyStatus: 'error', proxyError: 'Unknown route. Use /nasa-proxy?source=... or POST /convert-h264' }));
        return;
    }

    const source = url.searchParams.get('source') || '';

    if (source === 'eonet') {
        const status = url.searchParams.get('status') || 'open';
        const days = url.searchParams.get('days') || '20';
        const limit = url.searchParams.get('limit') || '250';
        const category = url.searchParams.get('category') || '';

        const params = new URLSearchParams({ status, days, limit });
        if (category && category !== 'all') params.set('category', category);
        const upstreamUrl = `https://eonet.gsfc.nasa.gov/api/v3/events?${params.toString()}`;

        await proxyWithCache(upstream, res,'eonet', require('crypto').createHash('md5').update(upstreamUrl).digest('hex'), upstreamUrl, body => {
            const decoded = JSON.parse(body);
            if (!decoded || !decoded.events) return null;
            return decoded;
        }, liveCache);
        return;
    }

    if (source === 'gdacs') {
        const allowedParams = ['eventlist', 'country', 'fromdate', 'todate', 'alertlevel'];
        const params = new URLSearchParams();
        for (const key of allowedParams) {
            const val = url.searchParams.get(key);
            if (val) params.set(key, val);
        }
        const query = params.toString() ? `?${params.toString()}` : '';
        const upstreamUrl = `https://www.gdacs.org/gdacsapi/api/events/geteventlist/SEARCH${query}`;

        await proxyWithCache(upstream, res,'gdacs', require('crypto').createHash('md5').update(upstreamUrl).digest('hex'), upstreamUrl, body => {
            const decoded = JSON.parse(body);
            if (!decoded) return null;
            return decoded;
        }, liveCache);
        return;
    }

    if (source === 'firms') {
        if (!firmsMapKey) {
            res.writeHead(500, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ proxySource: 'firms', proxyStatus: 'error', proxyError: 'FIRMS_MAP_KEY not configured on server' }));
            return;
        }

        const sensor = (url.searchParams.get('sensor') || 'VIIRS_NOAA20_NRT').toUpperCase().replace(/[^A-Z0-9_]/g, '');
        const area = (url.searchParams.get('area') || 'world').replace(/[^0-9,.\-a-z]/gi, '');
        const dayRange = Math.min(Math.max(parseInt(url.searchParams.get('days') || '1', 10), 1), 3);

        const upstreamUrl = `https://firms.modaps.eosdis.nasa.gov/api/area/csv/${firmsMapKey}/${sensor}/${area}/${dayRange}`;
        const cacheKey = require('crypto').createHash('md5').update(`${sensor}_${area}_${dayRange}`).digest('hex');

        await proxyWithCache(upstream, res,'firms', cacheKey, upstreamUrl, body => {
            const parsed = csvToJsonArray(body);
            if (parsed.length === 0 && body.trim() !== '') return null; // posibil raspuns de eroare FIRMS ca text simplu
            // Formatul {fires:[{...}], count} ramane; doar coloanele nefolosite dispar.
            const rows = parsed.map(row => {
                const compact = { ...row };
                for (const field of FIRMS_UNUSED_FIELDS) delete compact[field];
                return compact;
            });
            return { fires: rows, count: rows.length };
        }, liveCache);
        return;
    }

    if (source === 'wind-day' || source === 'currents-day') {
        await handleFieldDay(source === 'wind-day' ? 'wind' : 'currents', url, res);
        return;
    }

    if (source === 'firms-day') {
        await handleFirmsDay(url, res);
        return;
    }

    if (source === 'gvp') {
        // Smithsonian GVP - Holocene volcanoes (GeoServer WFS). Nu trimite CORS,
        // deci il servim noi. URL fix, fara parametri din client.
        const upstreamUrl = 'https://webservices.volcano.si.edu/geoserver/GVP-VOTW/ows'
            + '?service=WFS&version=2.0.0&request=GetFeature'
            + '&typeName=GVP-VOTW:Smithsonian_VOTW_Holocene_Volcanoes'
            + '&outputFormat=application/json';

        await proxyWithCache(upstream, res,'gvp', 'gvp-holocene-volcanoes', upstreamUrl, body => {
            const decoded = JSON.parse(body);
            if (!decoded || !decoded.features) return null;
            return decoded;
        });
        return;
    }

    res.writeHead(400, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ proxyStatus: 'error', proxyError: "Unknown or missing 'source' parameter. Use source=eonet|gdacs|firms|firms-day|wind-day|currents-day|gvp." }));
    });
    // OPS-01: un cache ramas peste limita scade la pornire, nu abia la prima scriere.
    server.once('listening', async () => {
        const isTile = name => name.endsWith('.bin');
        let removed = 0;
        for (const [directory, matches, limits] of [
            [hvTileDirectory, isTile, { maxFiles: hv.tileMaxFiles, maxBytes: hv.tileMaxBytes }],
            [hvFrameDirectory, isTile, { maxFiles: hv.frameMaxFiles, maxBytes: hv.frameMaxBytes }],
            [cacheDirectory, name => LIVE_CACHE_FILE.test(name), liveCacheLimits],
        ]) removed += await pruneFilesAtStart(directory, matches, limits, () => hvClosed);
        if (removed) console.log(`[proxy] cache cleanup at start: ${removed} files deleted`);
        onStartupCleanup(removed);
    });
    // Timerele cozii Open-Meteo apartin serverului: se curata la inchidere.
    server.on('close', () => {
        fieldQueue.dispose();
        hvClosed = true;
        hvAgent.destroy(); // conexiunile pastrate spre Helioviewer
    });
    return server;
}

// Pornire implicita, NU conditionata de require.main: LiteSpeed (lsnode.js) si
// Passenger incarca startup file-ul prin require(), deci require.main !== module
// in productie si serverul n-ar mai asculta (503). Doar testele care importa
// modulul opresc pornirea, explicit, cu NASA_PROXY_NO_LISTEN=1 (vitest.config).
// Pe server NASA_PROXY_NO_LISTEN nu se seteaza niciodata.
if (process.env.NASA_PROXY_NO_LISTEN !== '1') {
    const server = createProxyServer();
    listenProxyServer(server, PORT, HOST, address => {
    console.log(`[proxy] listening on ${address} - /nasa-proxy?source=eonet|gdacs|firms|gvp (base path ${PROXY_BASE_PATH || 'none'}, H.264 ${H264_ENABLED ? 'enabled' : 'disabled'})`);
    if (!FIRMS_MAP_KEY) {
        console.warn('[proxy] FIRMS_MAP_KEY not set yet - firms source will return an error until configured.');
    }
    });
}

module.exports = {
    createProxyServer,
    runFfmpegToH264,
    fetchUpstream,
    parseAllowedOrigins,
    resolveH264Enabled,
    normalizeBasePath,
    parsePort,
    listenProxyServer,
    // firms-day (LOT 9), pure helpers exported for tests
    FIRMS_DAY_ELIGIBILITY,
    FIRMS_DAY_FIELDS,
    FIRMS_DAY_DEFAULTS,
    firmsConfidenceRank,
    reduceFirmsDayRows,
    parseFirmsDayRequest,
    parseFirmsAvailability,
    chooseFirmsSource,
    firmsDayCachePolicy,
    createUpstreamBudget,
    pruneCacheDirectory,
    // OPS-01, exported for tests
    LIVE_CACHE_LIMITS,
    filesOverLimit,
    pruneLiveCache,
    // wind-day / currents-day (LOT 11), pure helpers exported for tests
    FIELD_GRID,
    FIELD_DAY_LAYERS,
    FIELD_DAY_DEFAULTS,
    fieldGridPoints,
    fieldDayUpstreamUrl,
    parseFieldDayRequest,
    normalizeFieldDay,
    fieldDayCachePolicy,
    createSpacedQueue,
    // helioviewer (LOT 86), pure helpers exported for tests
    HELIOVIEWER_API_BASE,
    HELIOVIEWER_USER_AGENT,
    HELIOVIEWER_SOURCES,
    HELIOVIEWER_ENDPOINTS,
    HELIOVIEWER_DEFAULTS,
    helioviewerCorsOrigin,
    helioviewerClientKey,
    helioviewerClient,
    helioviewerTileHalfRange,
    helioviewerFieldHalfRange,
    helioviewerSourceTiles,
    helioviewerSourceConfig,
    parseHelioviewerRequest,
    normalizeHelioviewerClosest,
    normalizeHelioviewerHeader,
    normalizeHelioviewerSources,
    helioviewerImageType,
    fetchHelioviewer,
    createConcurrencyGate,
    pruneHelioviewerTiles,
    helioviewerFramePolicy,
    prewarmTokenMatches,
    // swpc (LOT 91), exported for tests
    SWPC_API_BASE,
    SWPC_PRODUCTS,
    SWPC_DEFAULTS,
    normalizeSwpc,
};
