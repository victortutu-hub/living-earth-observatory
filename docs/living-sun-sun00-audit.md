# Living Sun — SUN-00: audit al platformei și sondarea surselor

Data: 12 dec. 2026 · Lot 84 · fără cod de produs. Sondele (`tmp/lot84/probe*.mjs`, jurnal `tmp/lot84/probe.jsonl`) au rulat de pe mașina autorului (Node 22, TLS implicit), cu antetul `Origin: https://example.org` ca să se vadă politica CORS pentru o origine oarecare. Valorile de latență sunt dintr-o singură rulare, deci orientative.

## A. Audit: ce se refolosește direct și ce lipsește

| Contract existent | Refolosire pentru living-sun | Ce lipsește / de făcut |
| --- | --- | --- |
| `observatory-registry` + `module-contract` (`validateObservatoryModule`) | Direct: intrarea `living-sun` există (`family: cosmic`, `scale: stellar`, `status: research`, `ROADMAP.sun`). | Surse declarate (acum `sources: []`), criterii de progres, rută. Detalii mai jos. |
| `module-host` / `module-context` / ciclul de viață (LOT 50: `module-ready`, tăcere 10 s, `DESTROYED_IS_TERMINAL`) | Direct, ca Protein: `living-sun-module.js` + `living-sun-atlas-module.js` + `sun-runtime-state.js` care publică prin `context.setRuntime`. | Modulele propriu-zise. Adaptorul trebuie înregistrat în `src/atlas/observatory-module-controller.js`. |
| `data-broker` / `request-runtime` / `persistent-cache` | Direct pentru JSON (SWPC, DONKI, HEK, metadate Helioviewer): `fetchJsonResource(key, url, { ttl, staleTtl, sourceTimeSelector })`, la fel ca OVATION pe Earth (`earth-data-runtime.js`). Imaginile trec prin `fetchBlobResource`. | Chei de cache și selectori de timp per sursă (ora observației, nu ora cererii). |
| `source-registry` + Source Inspector | Direct (`defineSource`, proveniență, acces, licență). `ovation` (NOAA SWPC) e deja declarat. | Surse noi: imagini SDO prin Helioviewer, hărți sinoptice GONG (și eventual HMI), vânt solar / Kp / X-ray SWPC, regiuni active SWPC, evenimente DONKI. Fiecare cu `access.requiresProxy` corect. |
| `resource-catalog` (`src/core/runtime/resource-catalog.js`) | Direct, intrări cu `observatoryId: 'living-sun'`. | Intrările. |
| Control Center (`runtime-control-center.js`, snapshot / replay) | Direct, prin `runtime-states` și diagnosticele request-runtime. | Nimic specific. |
| Atlas (`observatory-atlas.js`, inspectori, badge) | Direct: badge-ul și textul „Research mapped / In development” vin din status. | Nimic, în afară de status. |
| Gateway (portal WebGL) | Doar pentru un modul `live` (garda `gateway-non-live`). Pentru început ajunge adaptorul `procedural-adapter.js`; mai târziu un adaptor de textură SDO, ca `alphafold-adapter`. | Adaptorul de textură, abia la trecerea în live. |
| Turul Director (`dev/tour`) | Mesajele turului acceptă doar observatoarele din `TOUR_PRESETS`; `living-sun` e folosit azi ca exemplu de „unknown-observatory” (`tests/tour-lot58.test.js`). Gărzile turului din pagină (`src/core/tour-gate.js`) sunt generice. | Un preset și cârligele de tur în pagina nouă, atunci când va fi nevoie. Testul LOT 58 va trebui să folosească alt id inexistent. |
| Cerul real (`src/core/sky/*`, asset-uri HYG + Milky Way) | Direct pentru fundalul scenei (stelele în jurul Soarelui, pe direcția reală). | Nimic pentru Observational. Cerul nu se vede într-o vedere de disc. |
| Astronomy Engine (`lib/astronomy-engine@2.1.19`) | Direct: distanța și direcția Pământ–Soare, `RotationAxis(Body.Sun, date)` pentru polul solar IAU, adică unghiul P și B0. | Longitudinea Carrington L0: formulă proprie, simplă, verificabilă cu `CRLN_OBS` din antetele JP2 (exemplu: AIA 171 2026-12-12T06:59:21 → CRLN 61.17°, CRLT −0.53°, CAR_ROT 2318). |
| `check:origins` (`tools/external-origins.mjs`) | Direct. | O pagină nouă `sun: 'living-sun.html'` în `PAGES` și intrări pentru originile noi. `services.swpc.noaa.gov` primește doar pagina `sun`. |
| `perf` (`src/core/perf`) | Direct (harness, raport `lumi-*-perf/1`). | Scenariile Sun, când apare criteriul de performanță măsurată. |

### Ce trebuie schimbat ca living-sun să treacă în `development` (gărzile existente)
1. **Garda LOT 52** (`tests/lot52-statuses.test.js`, `developmentIsHonest`): `development` cere fie cod în `src/` care numește `'living-sun'` (în afara `src/config/`), fie o `route`, fie `roadmap.progress > 0`. Primul lot de cod (modulul și pagina) satisface condiția. Statusul nu se schimbă înaintea codului.
2. **Teste de actualizat în același lot:**
   - `lot52-statuses.test.js`: lista `research`, scena „Research scoped”, badge-ul RESEARCH, numărătoarea `{ live: 3, research: 8, planned: 1 }` devine `{ live: 3, development: 1, research: 7, planned: 1 }`, și exemplul din linia 76;
   - `observatory-runtime-badge.test.js`, linia 15;
   - `tour-lot58.test.js` (id-ul „necunoscut”).
3. **Registru:**
   - `status: 'development'`, `route: './living-sun.html'` (o rută e permisă în development fără avertisment);
   - `sources: [...]` cu id-uri existente în `SOURCE_DEFINITIONS`, altfel apare eroarea `unknown-source`;
   - `representations`: azi `observed`, `physical-model`, `interpretive`, `fallback`. Se adaugă `prediction` dacă intră prognozele SWPC, eventual `reconstructed` pentru hărțile sinoptice;
   - `ROADMAP.sun.stage` și `next` actualizate;
   - criterii `{ id, label, done }` cu progres calculat (garda `manual-progress-with-criteria`).
4. **Gateway:** rămâne `enabled: false` până la `live`.

## B. Sondarea surselor (52 de cereri, 5,36 MB descărcați)

Legendă CORS: ACAO = antetul `Access-Control-Allow-Origin` primit pentru `Origin: https://example.org`.

### 1. Imagini SDO — Helioviewer API v2 (`https://api.helioviewer.org/v2/`)
- **CORS: listă de origini permise.** Pentru `example.org` nu vine ACAO. Pentru `Origin: https://helioviewer.org` vine `ACAO: https://helioviewer.org`. Preflight-ul `OPTIONS` nu întoarce ACAO. **Concluzie:** din pagina noastră nu se pot citi JSON-ul sau pixelii (WebGL cere CORS). E nevoie de una din două: o ramură nouă în proxy (`nasa-proxy-server.js`, neatins în acest lot) sau includerea originii de producție în lista Helioviewer, la cerere.
- **Surse (sourceId):** HMI Int 18, HMI Mag 19, AIA 304 13, AIA 171 10, AIA 193 11, AIA 131 9 (`getDataSources`, 1,6 s).
- **Cât de recente sunt** (`getClosestImage` la 2026-12-12T07:3x Z; ~0,2 s per cerere):

  | Instrument | Ora observației (DATE-OBS, UTC) | Întârziere |
  | --- | --- | --- |
  | AIA 171 | 2026-12-12 06:59:21 | 34 min |
  | AIA 193 | 06:59:41 | 34 min |
  | AIA 131 | 06:58:43 | 35 min |
  | AIA 304 | 07:01:05 | 33 min |
  | HMI Continuum | 04:27:23 | 186 min |
  | HMI Magnetogram | 04:18:23 | 195 min |

  `getStatus` confirmă: AIA ~28 min, HMI ~3 h (nivel 1 = „la zi” în scala Helioviewer).
- **Geometrie per imagine (JSON):** 4096×4096, `scale` ≈ 0.5909″/px, `rsun` ≈ 1624 px, `refPixel` 2048.5, `dsun`, `rotation` 0. Ajunge pentru a plasa exact discul.
- **Ora exactă și procesarea** (`getJP2Header`, XML de 5–6 KB):
  - AIA 171: `DATE-OBS 06:59:21.352`, `T_OBS 06:59:22.352`, `LVL_NUM 1.5`, `EXPTIME 2.0 s`, `CDELT1 0.6″`, `QUALITY`, `PERCENTD 100`, `CRLN_OBS`, `CRLT_OBS`, `CAR_ROT 2318`;
  - HMI: `CONTENT CONTINUUM INTENSITY` (`BUNIT DN`) sau `MAGNETOGRAM` (`BUNIT Gauss`, `DATAMIN2/DATAMAX2 ±4881.8` = intervalul folosit la scalare), `T_OBS` în TAI.
  - JP2-urile sunt generate de LMSAL cu `hv_aia_list2jp2` / `hv_hmi_list2jp2` (`HV_HVS_DETAILS_FILENAME`). AIA e nivel 1.5 (aliniat, scalat la 0.6″). Scalarea de afișare (log / sqrt și decupare) și harta de culoare sunt cele standard Helioviewer, per lungime de undă. Antetul nu le descrie numeric, deci în UI trebuie scris „imagine procesată pentru afișare (Helioviewer), nu radianță calibrată”.
- **Dale:** `getTile` dă PNG de 512 px.
  - Nivelurile sunt `imageScale` în ″/px; nativ 0.6, apoi 1.2, 2.4, 4.8… La 4.8″/px tot discul încape în ~2×2 dale.
  - Măsurat: o dală AIA 171 la 4.8 are 70,8 KB (0,8 s), la 1.2 are 303 KB (1,5 s); o dală HMI Int la 4.8 are 27,6 KB.
  - `Cache-Control: max-age=2592000` (30 de zile), fiindcă dalele unei imagini sunt imuabile.
- **JP2 complet** (HEAD): 1,08 MB, `image/jp2`. Nu e utilizabil direct în browser (fără decodor JPEG 2000).
- **takeScreenshot:** un PNG compus de 512 px are 268 KB (0,65 s). Util pentru o previzualizare, cu aceeași problemă de CORS.

**Alternative (notă):**
- **SDO direct** (`sdo.gsfc.nasa.gov/assets/img/latest/latest_512_HMIIC.jpg`): 47 KB, fără ACAO. Imaginea „latest” nu are ora observației ca metadată, doar arsă în pixeli. `latest_4096_0171.jpg` (doar HEAD): 2,57 MB.
- **JSOC:**
  - `jsoc.stanford.edu` pe https eșuează la TLS cu Node (`ERR_SSL_UNSUPPORTED_PROTOCOL`), deci TLS-ul serverului e incompatibil cu un client modern;
  - pe http face redirect la `https://jsoc1.stanford.edu`, care merge;
  - `jsoc1…/cgi-bin/ajax/jsoc_info` a întors 404.
  - Concluzie: din browser nu se poate folosi; doar offline, cu unelte dedicate.

### 2. Hărți sinoptice / Carrington (partea nevăzută, PFSS)
- **GONG (`gong.nso.edu/data/magmap/`):**
  - hărți sinoptice **orare** (`mrzqs…c2318_00N.fits.gz`, ~237 KB fiecare, FITS gzip), zero-point corrected;
  - cea mai recentă: CR 2318_002, 12 dec. 2026 06:14 UT;
  - pagina GONG oferă și modele **PFSS** gata calculate (imagini și coeficienți armonici sferici);
  - fără ACAO, deci e nevoie de proxy sau de o conversie offline (FITS → textură);
  - formatul hărții: grilă longitudine Carrington × sin(latitudine).
- **HMI sinoptic (JSOC):** neverificat; JSOC nu e accesibil din browser (vezi mai sus). Rămâne o variantă offline.
- **Concluzie:** GONG e sursa practică pentru partea nevăzută și pentru PFSS. Recomand un pas offline sau de server care convertește FITS-ul într-o textură PNG/KTX2 cu ora hărții. Nu se citește FITS în browser.

### 3. Evenimente
- **NASA DONKI:**
  - `api.nasa.gov/DONKI/FLR` **fără cheie → 403** (cheie obligatorie). Cu `DEMO_KEY` → **404** `{"path":"/DONKI-API/get/FLR/"}` de două ori, deci ruta prin api.nasa.gov pare mutată sau oprită. ACAO `*`.
  - `kauai.ccmc.gsfc.nasa.gov/DONKI/WS/get/*` (fără cheie): **timeout la conectare** de 5 ori din rețeaua autorului.
  - **Concluzie:** neconfirmat. De verificat dintr-o altă rețea sau din browser înainte de a planifica DONKI. Dacă rămâne așa, DONKI cere proxy (și cheie, care rămâne în proxy).
- **HEK (`www.lmsal.com/hek/her`):** **403 cu corp gol** de 3 ori (regiuni active și găuri coronale), probabil blocat pentru clienți neinteractivi. Fără ACAO. Neconfirmat; de verificat din browser. Ca rezervă, regiunile active cu coordonate vin din SWPC (mai jos).
- **NOAA SWPC (`services.swpc.noaa.gov`, ACAO `*`, 16–100 ms):**

  | Produs | Mărime / format | Observații |
  | --- | --- | --- |
  | `products/solar-wind/plasma-1-day.json`, `mag-1-day.json` | **404** | Retrase. |
  | `json/rtsw/rtsw_wind_1m.json` | > 2 MB (tăiat la 2 MB) | Prea mare pentru pagină. |
  | `json/rtsw/rtsw_mag_1m.json` | 1,68 MB | Prea mare pentru pagină. |
  | `products/summary/solar-wind-speed.json` | 59 B: `{"proton_speed":423,"time_tag":"2026-12-12T07:31:00Z"}` | Bun pentru valoarea curentă. |
  | `products/summary/solar-wind-mag-field.json` | 61 B: `{"bt":3,"bz_gsm":-1,…}` | IMF Bt și Bz. |
  | `products/noaa-planetary-k-index.json` | 4,5 KB, 58 de valori la 3 h | Kp, cu `station_count`. |
  | `json/goes/primary/xrays-1-day.json` | 657 KB, 2876 de rânduri | Ambele benzi; `xrays-6-hour.json` ar fi mai mic (neverificat). |
  | `products/alerts.json` | 24 KB, 43 de mesaje | Alerte text (exemplu: ALTK04, Kp 4, 05:23 UTC). |
  | `json/solar_regions.json` | 109 KB, 190 de rânduri | Regiuni NOAA cu lat./long. heliografică, longitudine Carrington, clasă, probabilități de erupție. Utile pentru etichete pe disc. |

  Nu e nevoie de proxy; originea e deja declarată pentru pagina `earth`.

- **Confirmare din browser (autorul, de pe `luminomorphism.ro`, 12 dec. 2026):**
  - Helioviewer: **blocat de CORS**;
  - HEK: **blocat de CORS**;
  - DONKI CCMC (`kauai.ccmc.gsfc.nasa.gov`): **fără răspuns**;
  - `api.nasa.gov/DONKI`: **404**.

  Concluzie: Helioviewer, HEK și DONKI nu se pot folosi direct din pagină. Helioviewer intră doar printr-o ramură de proxy aprobată separat (sau dacă Helioviewer adaugă originea noastră în lista lor). HEK și DONKI rămân în afara planului până la o cale de acces confirmată.

### 4. Proxy și origini noi pentru `check:origins`

| Origine | Rol propus | Proxy |
| --- | --- | --- |
| `https://api.helioviewer.org` | `proxy` (prin ramura nouă) sau `data` dacă Helioviewer adaugă originea noastră | Da, azi (listă de origini permise) |
| `https://gong.nso.edu` | `proxy` sau doar offline | Da (fără ACAO) |
| `https://services.swpc.noaa.gov` | `data` (există; se adaugă pagina `sun`) | Nu |
| `https://kauai.ccmc.gsfc.nasa.gov` / `https://api.nasa.gov` (DONKI) | `proxy` dacă se confirmă | Probabil |
| `https://www.lmsal.com` (HEK) | De confirmat | Probabil |
| `https://helioviewer.org`, `https://sdo.gsfc.nasa.gov`, `https://www.swpc.noaa.gov`, `https://gong.nso.edu` | `doc-link` pentru credit | — |

**Credit** (formule obișnuite ale furnizorilor; pentru SDO, Helioviewer și SOHO/LASCO **final din LOT 105**, 17 dec. 2026 — textul afișat pe pagină e cel din `src/config/source-registry.js`; restul rămân formulele obișnuite, pentru surse încă nefolosite în pagină):
- **SDO:** „Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams.” — final (LOT 105), urmat pe pagină de „Images via the Helioviewer Project (helioviewer.org)”.
- **Helioviewer:** „Images via the Helioviewer Project (helioviewer.org)” — final (LOT 105); propunerea inițială era „Images served by Helioviewer.org (Helioviewer Project, ESA & NASA)”.
- **SOHO/LASCO C2** (adăugat în LOT 105, doar cu stratul C2 pornit): „LASCO C2: courtesy of the SOHO/LASCO consortium. SOHO is a project of international cooperation between ESA and NASA. Images via the Helioviewer Project (helioviewer.org).” — final.
- **GONG:** „Data obtained by the Global Oscillation Network Group (GONG) program, managed by the National Solar Observatory (NSO/AURA/NSF)”.
- **NOAA SWPC:** „NOAA Space Weather Prediction Center” (date guvernamentale SUA, domeniu public).
- **DONKI:** „NASA CCMC / Space Weather Database Of Notifications, Knowledge, Information (DONKI)”.
- **HEK:** „Heliophysics Events Knowledgebase (LMSAL)”.

## C. Recomandare

### Ordinea fazelor, ajustată după ce permit datele
1. **SUN-01 — scheletul observatorului:**
   - pagina `living-sun.html`;
   - modul, adaptor și publicarea runtime prin `setRuntime`;
   - geometria discului din Astronomy Engine (P, B0, L0, raza aparentă) pentru ora curentă;
   - fundal de cer real;
   - surse declarate.
   - Aici registrul trece în `development`, împreună cu testele de mai sus.
2. **SUN-02 — accesul la imagini** (decizia autorului): fie o ramură Helioviewer în proxy (lot separat, aprobat explicit; doar `getClosestImage`, `getJP2Header`, `getTile` și `getDataSources`, cu cache pe id, fiindcă dalele sunt imuabile), fie cererea către Helioviewer de a adăuga originea de producție.
3. **SUN-03 — modul Observational (primul rezultat vizibil):** discul văzut de pe Pământ, comutarea instrumentului pe aceeași regiune, timpii observațiilor (detalii mai jos).
4. **SUN-04 — vremea spațială SWPC** (fără proxy): viteză, Bt/Bz, Kp, X-ray (fișierul de 6 h dacă există), alerte. Cu proveniența corectă: `observed` pentru măsurători, `prediction` pentru prognoza Kp.
5. **SUN-05 — regiunile active NOAA pe disc** (SWPC `solar_regions`, coordonate heliografice → disc), verificate cu imaginea HMI de la aceeași oră.
6. **SUN-06 — partea nevăzută:** harta sinoptică GONG, convertită offline sau pe server, cu ora hărții.
7. **SUN-07 — PFSS:** liniile de câmp din coeficienții GONG, `physical-model`, cu momentul hărții.
8. **SUN-08 — evenimentele DONKI / HEK**, doar după confirmarea accesului (azi: 404 / timeout / 403).
9. **SUN-09 — legătura cu Pământul:** sosirile CME (DONKI IPS/GST) și Kp → aurora OVATION de pe Earth, cu timpii fiecărei verigi.

### Primul rezultat vizibil propus (SUN-03) și costul lui
- **Ce se vede:** discul solar ca de pe Pământ, orientat cu unghiul P real, cu nordul solar marcat. Comutator AIA 171 / 193 / 304 / 131 / HMI Int / HMI Mag pe aceeași regiune; camera și zoom-ul rămân pe loc.
- **Lângă fiecare instrument:** ora exactă a observației (`DATE-OBS`, UTC) și vechimea („acum 34 min”). Diferența dintre instrumente rămâne vizibilă (HMI ~3 h în urma AIA): nu se pretinde simultaneitate.
- **Etichetă:** „observed (SDO, processed for display by Helioviewer)”. Fallback explicit dacă imaginea nu vine.
- **Rețea, pe instrument:** 1 cerere `getClosestImage` (~0,3 KB) + 1 antet JP2 (~6 KB) + 4 dale la 4.8″/px (~30–300 KB, după instrument). Zoom-ul la 2.4″ / 1.2″ cere dale noi, ~300 KB fiecare. Dalele se pot păstra în cache 30 de zile.
- **Cost de implementare (estimare):** 2–3 loturi.
  - SUN-01: scheletul și geometria, ~1 lot.
  - SUN-02: ramura de proxy, ~0,5 lot, separat, cu teste de proxy.
  - SUN-03: discul cu dale, comutatorul și timpii, ~1–1,5 loturi.
  - Riscurile principale sunt CORS-ul Helioviewer (rezolvat prin proxy sau prin lista lor) și cadența HMI.

## Jurnalul cererilor (exact)
52 de cereri externe (buget 60), 5 355 940 B descărcați. Nicio imagine 4096² descărcată: JP2-ul de 1,08 MB și JPG-ul de 2,57 MB au fost cerute doar ca HEAD.

| Gazdă | Cereri | Octeți |
| --- | --- | --- |
| api.helioviewer.org | 18 | 697 061 |
| services.swpc.noaa.gov | 12 | 4 591 386 (RTSW 2 MB + 1,68 MB; vânt tăiat la 2 MB) |
| kauai.ccmc.gsfc.nasa.gov | 5 | 0 (timeout) |
| jsoc.stanford.edu (+1 redirect la jsoc1) | 5 | 0 (TLS) |
| gong.nso.edu | 3 | 19 259 |
| www.lmsal.com | 3 | 0 (403) |
| api.nasa.gov | 3 | 333 |
| sdo.gsfc.nasa.gov | 2 | 47 449 |
| jsoc1.stanford.edu | 1 | 452 |
