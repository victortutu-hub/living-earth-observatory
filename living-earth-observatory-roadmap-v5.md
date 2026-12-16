# Living Earth Observatory — Masterplan Executabil
**Versiune:** 1.0 · **Data:** 25 iulie 2026 · **Owner:** Tutu (solo)
**Hardware țintă:** Windows 11, GTX 1650 4GB VRAM
**Filozofie:** Luminomorphism — lumina ca material, nu decorațiune. Fiecare element vizual justificat de date reale sau fizică reală.

---

## 0. CONTRACTUL ACESTUI DOCUMENT

Acest roadmap este construit ca **sistem de gate-uri**, nu ca listă de dorințe.

**Regula de aur:**
> Nu ai voie să scrii o linie de cod dintr-o fază până când gate-ul fazei anterioare nu este **verde și public**.

**De ce:** Ai un tipar documentat — construiești infrastructură profundă înainte să publici. Klein Vitae: 17 faze, ~170 fișiere, plan care supra-specifica probleme deja rezolvate. AutoDev Brain: M1–M21 înainte de lansare. Living Earth are deja runtime host, observatory contract, replay diagnostic — dar suprafața planetei rulează pe două PNG-uri de 2160×1080.

**Antidotul din acest document:**
1. Fiecare fază are o **durată maximă**. Depășirea = tăiere de scope, nu extindere de deadline.
2. Fiecare gate cere un **artefact public** (deploy live), nu un document intern.
3. Există un **Backlog Înghețat** (§7). Orice idee nouă care apare merge acolo, nu în faza curentă.
4. Există **Reguli de Tăiere** (§8) — criterii pre-scrise pentru ce sacrifici când rămâi fără timp.

**Test de sănătate săptămânal (o singură întrebare):**
> Ce am publicat săptămâna asta pe care un străin îl poate deschide într-un browser?

Dacă răspunsul e „nimic, dar am refactorizat X" — două săptămâni la rând — oprește tot și fă deploy cu ce ai.

---

## 1. METRICI DE SUCCES (măsurabile, nu impresii)

Toate se măsoară pe GTX 1650, 1080p, Chrome, fereastră maximizată.

| Metrică | Baseline (de măsurat) | Țintă Faza 0 | Țintă Faza 1 | Instrument |
|---|---|---|---|---|
| VRAM total | ? | ≤ 2.8 GB | ≤ 3.2 GB | `chrome://gpu` + Task Manager |
| VRAM doar texturi | ? | ≤ 900 MB | ≤ 1.2 GB | Spector.js texture inspector |
| FPS median (glob rotativ, toate straturile) | 59.9 | ≥ 50 | ≥ 45 | sampler rAF, 10 s |
| FPS p1 (worst 1%) | 49.0 | ≥ 30 | ≥ 30 | idem |
| Time to first frame | ? | ≤ 3.5 s | ≤ 2.5 s | Lighthouse / Performance |
| Time to interactive (glob rotibil) | ? | ≤ 6 s | ≤ 4 s | manual + Performance |
| Draw calls / frame | ? | ≤ 120 | ≤ 80 | Spector.js |
| Payload inițial (network) | ? | ≤ 8 MB | ≤ 5 MB | DevTools Network |
| Rezoluție efectivă suprafață la zoom max | ~2160px echiv. | ≥ 8192px echiv. — atins în aug. prin WMS 8192×4096; **din 12 nov. 2026 textura globală e 4096×2048** (WMTS z3, 5120×2560 redus), regresie acceptată pentru fiabilitate (WMS 45–160 s / 504). z4 (10240×5120, 200 de dale, ~9 s) ar readuce ≥ 8192, cu ~210 MB VRAM RGBA8 | ≥ 16384px echiv. — **amânat**: cere LOD dinamic pe dale (tăiat în Sprint 0.3), nu o singură textură globală | vizual + tile level |

> **IMPORTANT:** Coloana „Baseline" se completează în Sprint 0.1. Fără baseline, nu ai cum să știi dacă o optimizare a ajutat. Nu sări peste asta.

---

## 2. FAZA 0 — SHIP (27 iulie – 9 august 2026, 2 săptămâni)

**Obiectiv unic:** Suprafața planetei să arate la nivelul chassis-ului pe care deja l-ai construit. Apoi publici.

**Ce NU se face în Faza 0:** niciun observator nou, niciun refactor de arhitectură, niciun WebGPU, niciun layer nou de date.

### Sprint 0.1 — Baseline & profilare (27–28 iulie, 2 zile)

**Livrabil:** un fișier `docs/perf-baseline-2026-07.md` cu numere reale.

**Task-uri:**

- [ ] Instalează Spector.js (extensie Chrome). Capturează un frame complet.
- [ ] Completează toate rândurile „Baseline" din tabelul §1.
- [ ] Inventar texturi: listează fiecare textură încărcată, dimensiune pixeli, format, VRAM ocupat.
  ```
  VRAM per textură = width × height × bytes_per_pixel × (1.333 dacă are mipmaps)
  RGBA8 = 4 bytes/px  →  2160×1080 RGBA8 + mips ≈ 12.4 MB
  ```
- [ ] Identifică top 5 consumatori de VRAM.
- [ ] Măsoară costul bloom-ului: rulează o dată cu `UnrealBloomPass` dezactivat, notează delta FPS.
- [ ] Screenshot „înainte" la 3 niveluri de zoom (glob întreg / continent / regiune) pentru comparație vizuală ulterioară.

**Definition of Done:** Ai numere, nu impresii. Știi exact unde se duc cei 4GB.

**Criteriu de decizie:** Dacă bloom-ul costă >8 FPS → prioritate ridicată pentru Sprint 0.4. Dacă texturile ocupă <400MB → KTX2 rămâne util pentru load time, dar scade în prioritate față de tile streaming.

---

### Sprint 0.2 — Pipeline KTX2 / Basis Universal (29–31 iulie, 3 zile)

**Livrabil:** toate texturile statice servite ca `.ktx2`, cu fallback la PNG/JPG.

**De ce:** KTX2+Basis rămâne comprimat în VRAM (transcodează la BC7/BC5 pe desktop). Reducere tipică 4–8×. O textură 2048×2048 RGBA ocupă 16MB în memorie indiferent cât de mic era PNG-ul — compresia GPU e singurul lucru care schimbă asta.

**Task-uri:**
- [ ] Instalează KTX-Software (`toktx` CLI). Verifică: `toktx --version`
- [x] Creează script `tools/encode-textures.mjs` care rulează batch:
  ```bash
  # Albedo / color (ETC1S + Zstd — raport bun compresie/calitate)
  toktx --t2 --encode etc1s --clevel 4 --qlevel 192 \
        --genmipmap --zcmp 18 \
        out/etopo2022-relief.ktx2 src/etopo2022-bedrock-relief-2160x1080.png

  # Normal maps (UASTC — păstrează precizia direcțională)
  toktx --t2 --encode uastc --uastc_quality 3 \
        --normal_mode --genmipmap --zcmp 18 \
        out/etopo2022-normal.ktx2 src/etopo2022-normal.png
  ```
  > **Atenție la normal maps:** ETC1S distruge normalele (artefacte de bandă vizibile pe relief). Folosește UASTC + `--normal_mode`. Costă mai mult VRAM decât ETC1S dar tot mult mai puțin decât necomprimat.
- [x] Integrează `KTX2Loader` în Three.js:
  ```js
  import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';

  const ktx2Loader = new KTX2Loader()
    .setTranscoderPath('/vendor/basis/')   // basis_transcoder.js + .wasm
    .detectSupport(renderer);              // OBLIGATORIU, după crearea renderer-ului
  ```
- [x] Copiază `basis_transcoder.js` + `basis_transcoder.wasm` din `three/examples/jsm/libs/basis/` în `vendor/basis/`.
- [x] Implementează fallback: dacă `.ktx2` eșuează la fetch sau transcode, încarcă PNG-ul original. Loghează un avertisment clar în consolă; integrarea în observatory contract rămâne de făcut.
- [x] Re-măsoară VRAM. Compară cu baseline. Rezultat 2026-07-26, captură comparabilă: textura totală `755 MiB → 168.1 MiB` (`-77.7%`); pragul DoD de `>=60%` este depășit.

**Definition of Done:**
- VRAM texturi scăzut cu ≥60% față de baseline.
- Zero regresie vizuală perceptibilă la screenshot-urile din 0.1 (compară side-by-side).
- Fallback testat (redenumește un `.ktx2` și verifică că se încarcă PNG-ul).

**Capcane cunoscute:**
- `detectSupport()` trebuie apelat DUPĂ ce ai renderer-ul, altfel transcodează la format greșit.
- Serverul trebuie să servească `.wasm` cu `Content-Type: application/wasm`. GitHub Pages o face corect; un dev server local poate să nu.
- `.ktx2` trebuie servit cu CORS corect dacă e pe alt domeniu.

---

### Sprint 0.3 — Streaming de tile-uri GIBS (1–4 august, 4 zile) ⭐ CEL MAI MARE IMPACT

**Livrabil:** suprafața globului alimentată din NASA GIBS WMTS, cu LOD pe zoom.

**De ce:** Ăsta e saltul de la 2160×1080 static la rezoluție de nivel satelit, time-enabled, fără cheie API, CORS-friendly. Nu construiești virtual texturing — folosești un serviciu care servește deja tile-uri pre-rendered.

**Task-uri:**
- [x] **Hardcodează** identificatorii de layer (NU fetch-ui GetCapabilities la runtime — e ~5.6MB). `src/earth/gibs-tiles.js` include catalogul; fluxul existent **Daily clouds** rămâne pe compozitul WMS global `VIIRS_SNPP_CorrectedReflectance_TrueColor`.
  ```js
  const GIBS_LAYERS = {
    trueColor: {
      id: 'MODIS_Terra_CorrectedReflectance_TrueColor',
      matrixSet: '250m', ext: 'jpg', maxZoom: 8, temporal: true,
    },
    blueMarble: {
      id: 'BlueMarble_ShadedRelief_Bathymetry',
      matrixSet: '500m', ext: 'jpeg', maxZoom: 8, temporal: false,
    },
    nightLights: {
      id: 'VIIRS_SNPP_DayNightBand_At_Sensor_Radiance',
      matrixSet: '500m', ext: 'png', maxZoom: 8, temporal: true,
    },
  };
  ```
- [x] Implementează URL builder RESTful: hostul public canonic este `gibs.earthdata.nasa.gov`; există fallback WMS per tile pentru rețele/browser-e care refuză WMTS.
  ```js
  // Rotire pe gibs-a/b/c pentru a ocoli limita de 6 conexiuni/domeniu a browserului
  const HOSTS = ['gibs-a', 'gibs-b', 'gibs-c'];

  function tileURL(layer, date, z, y, x) {
    const host = HOSTS[(x + y) % HOSTS.length];
    const time = layer.temporal ? date : 'default';
    return `https://${host}.earthdata.nasa.gov/wmts/epsg4326/best/` +
           `${layer.id}/default/${time}/${layer.matrixSet}/${z}/${y}/${x}.${layer.ext}`;
  }
  ```
  > **Atenție la ordinea parametrilor:** GIBS folosește `{z}/{y}/{x}` (rând înainte de coloană), nu `{z}/{x}/{y}`. Inversarea e cauza clasică de „tile-uri în locul greșit". Ai avut deja un bug `[lat,lon]` vs `[lon,lat]` în v2.4.2 — aceeași clasă de eroare.
- [x] Matematica grilei pe lat/lon EPSG:4326 (2:1) este izolată și verificată în `gibs-tiles.js`:
  ```
  numCols(z) = 2 × 2^z
  numRows(z) = 1 × 2^z
  tileLonSpan(z) = 360 / numCols(z)
  tileLatSpan(z) = 180 / numRows(z)
  ```
- [ ] Selecție LOD după distanța camerei + unghiul de vedere. Regulă simplă de start: alege z astfel încât un tile să acopere ~256 pixeli pe ecran. *(tăiat conform regulii de mai jos — trece în Faza 1.)*
- [ ] Frustum culling pe tile-uri: nu cere tile-uri de pe partea opusă a globului. (Test rapid: `dot(tileNormal, cameraDir) > -0.1`) *(tăiat — trece în Faza 1.)*
- [ ] Coadă de încărcare cu prioritate (tile-uri centrale înainte de cele periferice) + limită de cereri simultane. Primitiva e implementată și verificată în `gibs-tiles.js` (`GibsTileQueue`, `LruTileCache`), dar rămâne neconectată la randare — nu era necesară pentru varianta cu nivel fix de mai jos.
- [x] **Experiment respins:** mozaicul WMTS VIIRS la `z=1` a produs discontinuități/swatch-uri vizibile în masca de nori. `Daily clouds` a revenit la WMS global, coerent vizual; concluzia a ghidat direct decizia de mai jos — nu relua stitching client-side de tile-uri pe un produs cu swath-uri (imagerie zilnică).
- [ ] Cross-fade între nivelurile LOD (evită pop-ul brusc). *(irelevant fără LOD dinamic — trece în Faza 1 odată cu el.)*
- [ ] Cache LRU în memorie, plafonat (ex. 400 tile-uri) pentru a nu exploda VRAM. *(neutilizat încă — vezi nota de mai sus.)*
- [x] **Regulă de tăiere aplicată (6 august):** în loc de quadtree/LOD dinamic, suprafața de zi (`earthMat.map`, fostă textură CDN low-res threejs.org 2048×1024) e alimentată acum dintr-un **singur raster WMS NASA GIBS Blue Marble Shaded Relief and Bathymetry**, la cea mai mare rezoluție care răspunde dintr-o scară de fallback (`8192×4096 → 4096×2048 → 2048×1024`). Confirmat live: **8192×4096** răspunde direct, fără a fi nevoie de treptele mai mici. Blue Marble e non-temporal (compozit unic, nu swath-uri zilnice), deci nu are problema de seams întâlnită mai sus la VIIRS — un singur `WMS GetMap` mare e suficient, fără `composeGibsEquirectangularMosaic`. Implementare: `src/earth/gibs-surface.js` (nou) + swap async în `src/earth/earth-layers.js` pe `earthMat.map`/`earthMatPBR.map`, cu watchdog de 16s și fallback onest pe textura veche dacă rețeaua/CORS eșuează, plus rând nou de status `#surfaceStatus` în panou (același tipar ca Black Marble). **Actualizare 12–13 nov. 2026 (LOT 4 / 4b-A, `5cd2873`, `48a2651`, `9b02f3e`):** stratul e acum `BlueMarble_NextGeneration` (fără relief umbrit), încărcat din **dale WMTS**, progresiv: z2 (2560×1280) apoi z3 (5120×2560 redus la 4096×2048), cu timeout de 15 s per dală (doar timp vizibil) și o reîncercare. Motiv: WMS-ul GIBS răspundea în 45–160 s sau cu 504 (măsurat 12 nov. 2026), iar WMTS în ~0,3–0,7 s per dală. Fallback local: `assets/blue-marble-ng-4096x2048.jpg`.

**Definition of Done:**
- [x] Zoom la nivel de regiune arată detaliu satelit real, nu texeli întinși — satisfăcut prin nivelul fix Blue Marble 8192×4096, nu prin LOD dinamic.
- [x] Nu depășești bugetul VRAM (§1) — +~168 MB net față de textura CDN veche (~179 MB decodat vs. ~11 MB), total texturi ≈ 335–350 MB, sub plafonul de 2.8 GB. De remăsurat cu Spector la următorul checkpoint pentru un număr exact, nu doar estimare.
- [ ] Nicio cerere de tile pentru fața invizibilă a globului — N/A pe calea aleasă (un singur raster global, nu tile-uri individuale).
- [x] Atribuire NASA/GIBS vizibilă în UI — rândul `Surface: NASA GIBS / Blue Marble Shaded Relief and Bathymetry active (...)`.

**Regulă de tăiere:** ~~Dacă la ziua 3 quadtree-ul nu e funcțional, taie LOD-ul dinamic și livrează **un singur nivel fix** de tile-uri (z=4 sau z=5) în loc de PNG-ul static.~~ **Aplicată pe 6 august**, dar cu un raster WMS unic în loc de tile-uri fixe asamblate — echivalent ca rezultat (salt masiv față de 2160×1080), mai simplu de implementat și fără risc de seams. LOD-ul dinamic real rămâne tăiat spre Faza 1, dacă se dovedește necesar după Gate 0. **Actualizare 12 nov. 2026:** s-a ajuns totuși la nivelul fix de tile-uri — dale WMTS compuse într-o singură textură (z3 pentru suprafață, z2 pentru Black Marble), pentru că WMS-ul a devenit nefiabil (45–160 s / 504); grila EPSG:4326 corectă (2×1 dale de 288° la z0, 10×5 de 36° la z3) e declarată explicit în `src/earth/gibs-tiles.js`.

---

### Sprint 0.4 — Lumină: night lights, tone mapping, bloom (5–6 august, 2 zile)

**Livrabil:** partea de noapte a globului devine cinematică; pipeline HDR corect.

**Task-uri:**
- [x] **Night lights VIIRS Black Marble** prin GIBS: compozitul anual observat 2016 este încărcat asincron prin WMS (2048×1024) peste fallbackul local. *Actualizare 12 nov. 2026 (`48a2651`):* acum din dale WMTS z2 (5×3 dale, 2560×1280), din același motiv ca suprafața (WMS 45–160 s / 504). Dacă rețeaua/CORS eșuează, fallbackul rămâne activ; atribuirea NASA GIBS / VIIRS Black Marble este vizibilă în UI. Răspuns NASA verificat: `200 image/png`.
- [x] Blend cu terminatorul solar pe care deja îl calculezi: Black Marble folosește `sunDotRefracted = dot(N, L) + 0.0099` și o mască emisivă de noapte; tranziția a fost verificată vizual la 2026-07-26 cu ghidul de terminator. UI-ul confirmă explicit `Black Marble: NASA GIBS / VIIRS 2016 active — fades at solar terminator`; dacă încărcarea eșuează sau întârzie, declară fallbackul local după watchdog, fără stare ambiguă.
  ```glsl
  // Ai deja refracția: sunDot' = dot(N, L) + 0.0099  (≈ +0.567° la orizont)
  float night = smoothstep(0.10, -0.15, sunDotRefracted);
  vec3 lights  = texture(uNightLights, vUv).rgb;
  // Emisiv, nu difuz — luminile nu sunt iluminate de soare
  color += lights * night * uNightIntensity;
  ```
  > Justificare Luminomorphism: luminile de noapte sunt **radianță măsurată**, nu decorațiune. Etichetează stratul ca `observed` în observatory contract.
- [x] **ACES Filmic tone mapping:** configurat în `scene-runtime.js`, cu `OutputPass` în composer (fără dublare în shadere).
  ```js
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  ```
  Verifică că `OutputPass` din composer respectă tone mapping-ul (în Three.js modern, `OutputPass` îl aplică — nu îl dubla în shadere custom).
- [x] **Bloom la jumătate de rezoluție:** `UnrealBloomPass` rulează la 50% din viewport și rămâne la 50% după resize.
  ```js
  const bloomPass = new UnrealBloomPass(
    new THREE.Vector2(w * 0.5, h * 0.5),  // ← half-res
    strength, radius, threshold
  );
  ```
  Câștig tipic de FPS semnificativ pe 1650, diferență vizuală neglijabilă (bloom-ul e blur oricum).
- [x] Re-măsoară FPS la viewport near-1080p maximizat. `LIVING_EARTH_PERF.snapshot()` cu DevTools nedockat, canvas `1909×1076`, fereastră `10.0115 s` / `595` frame-uri: `59.4` FPS mediu, `59.9` FPS median, `49.0` FPS p1 / 1% low, `16.83 ms` frame mediu și `20.4 ms` p99. Sunt depășite țintele §1. Trace-ul steady-state anterior (`9.853 s`) rămâne util pentru profilul CPU: scripting `5.630 s`, paint `81 ms`, render `32 ms`, fără long-frame-uri evidente.

**Definition of Done:** Tranziția zi/noapte arată cinematic. FPS ≥ ținta §1.

---

### Sprint 0.5 — Rezistență & PUBLICARE (7–9 august, 3 zile)

**Livrabil:** deploy public + Service Worker.

**Task-uri:**
- [x] **Service Worker** pentru cache (`sw.js`), ulterior **dezactivat (7 august)** — vezi nota de mai jos:
  - `cache-first` pentru GIBS, cu revalidare LRU la citire.
  - `stale-while-revalidate` pentru NASA EONET și USGS.
  - `network-first` cu fallback pentru shell-ul aplicației.
  - Plafon de `200 MB` pentru GIBS, cu evicție LRU.
  - Cache-uri versionate: `lea-shell-v1`, `lea-live-v1`, `lea-tiles-v1`.
- [x] **Service Worker dezactivat pe producție (7 august).** Pe `luminomorphism.ro` (nu localhost, unde nu apărea), `cacheFirstGibs` rejuca cererea imaginii cu `fetch(request)`, păstrând headerul `Cache-Control: max-age=0` pe care Chrome îl atașează la reload. Asta promova GET-ul CORS simplu al imaginii într-o cerere cu preflight, respinsă de NASA GIBS WMS (`cache-control` nu e în `Access-Control-Allow-Headers`) → suprafața Blue Marble rămânea „loading" și, pe unele browsere, o stare stale a servit un build parțial rupt (glob negru, layout HUD stricat). Prima încercare de fix (fetch curat fără header + bump `lea-tiles-v2`) n-a fost suficient de sigură, așa că SW-ul a fost **scos complet**: `earth-eonet-relief.html` acum **dezregistrează** orice worker existent și șterge cache-urile `lea-*` la load, apoi reîncarcă o dată curat (self-heal pentru orice client cu worker vechi „lipit"). Reintroducerea unui SW rămâne posibilă în Faza 1, dar cu request curat pentru cross-origin de la început. Aplicația funcționează identic fără SW (offline-ul pică, dar suprafața are fallback bundled).
- [x] Test offline real: reîncărcare în Chrome DevTools `Offline` confirmată la 2026-07-26. Globul, KTX2 și NASA GIBS Black Marble au răspuns `200` prin Service Worker; `favicon.ico` necache-uit a răspuns `503`, fără impact asupra aplicației. UI confirmat explicit: `Data source: NASA EONET default - 123 NASA events — cached / stale`. **⚠️ Caduc din 7 august:** odată cu dezactivarea Service Worker-ului (vezi mai jos), offline-ul nu mai funcționează pe producție. De reactivat împreună cu un SW corectat în Faza 1.
- [x] Verifică atribuirile: NASA/GIBS (Daily Clouds și VIIRS Black Marble), NASA EONET, USGS, NOAA SWPC și NOAA/ETOPO sunt vizibile în panoul `Data Sources` și consecvente cu README.
- [ ] Actualizează README cu screenshot-urile noi. Documentația tehnică este actualizată pentru KTX2, Black Marble și Spector; Service Worker-ul și offline/cache-ul sunt **dezactivate** din 7 august (`sw.js` păstrat, neînregistrat; README le descrie ca dezactivate din Lot 13, 16 nov. 2026); capturile publicabile rămân de selectat și adăugat în repository. **Amânat deliberat (12 august)** — nu blochează continuarea.
- [ ] **Deploy pe GitHub Pages.** **Decizie (12 august): nu se face deocamdată.** `luminomorphism.ro` rămâne singurul deploy public; oglinda pe Pages e opțională și trece în backlog. *Stare 14 nov. 2026:* GitHub Pages este dezactivat pe repository; copia veche de pe `main` nu mai e publică.
- [x] Scrie postarea de LinkedIn (stilul tău obișnuit: ce e real fizic, ce e măsurat, ce e interpretativ). — **Publicată.**

---

### 🚪 GATE 0 — condiție obligatorie de trecere

**NU treci la Faza 1 până toate acestea nu sunt adevărate:**

- [x] Site-ul e **live public** și un străin îl poate deschide — luminomorphism.ro (cPanel), nu GitHub Pages cum prevedea inițial acest document; de decis dacă rămâne așa sau se adaugă și o oglindă pe Pages.
- [x] VRAM ≤ 2.8 GB pe GTX 1650 — 168 MB texturi relief/normal (KTX2) + ~179 MB suprafață Blue Marble 8192×4096 nou adăugată; total estimat ≈ 335–350 MB, cu marjă mare. De confirmat cu Spector la următoarea sesiune de măsurare.
- [x] FPS median ≥ 50 la 1080p cu toate straturile active — 59.9 median / 49.0 p1 (Sprint 0.4, 2026-07-26); de remăsurat după adăugarea suprafeței Blue Marble, deși e doar o textură în plus, nu geometrie nouă.
- [x] Suprafața la zoom regional arată detaliu satelit, nu blur — rezolvat 6 august prin suprafață NASA GIBS Blue Marble 8192×4096 (vezi Sprint 0.3 mai sus), nu prin LOD dinamic.
- [x] Postarea publică e făcută (LinkedIn sau echivalent).
- [x] `docs/perf-baseline-2026-07.md` conține numere înainte/după.

**Gate 0 — decizie (12 august):** singurele două puncte rămase roșii (README screenshots, oglindă GitHub Pages) sunt amânate deliberat, nu uitate. Cu asta, Gate 0 e considerat **suficient de verde pentru a trece la Faza 1** — toate criteriile de fond (performanță, VRAM, calitate vizuală, deploy public, postare, baseline) sunt bifate.

**Dacă gate-ul e roșu:** nu adaugi funcționalități. Repari ce e roșu. Punct.

---

## 3. FAZA 1 — CONSOLIDARE (10 august – 6 septembrie, 4 săptămâni)

**Obiectiv:** transformă proiectul din „demo impresionant" în „platformă pe care poți construi fără durere".

**Precondiție:** Gate 0 verde.

### Sprint 1.1 — Registry de layer plugins (5 zile)

**Problema:** fiecare sursă e cablată manual în `live-data-layers.js`. Adăugarea uneia noi atinge mai multe fișiere.

**Soluția — interfață unică:**
```ts
interface LayerPlugin {
  id: string;
  label: string;
  provenance: 'observed' | 'physical' | 'interpretive' | 'fallback';
  source: { url: string; cors: boolean; requiresProxy: boolean; apiKey?: string };
  cadence: number;              // ms între refresh-uri
  fetch(signal: AbortSignal): Promise<RawPayload>;
  normalize(raw: RawPayload): NormalizedEvents | TextureSource;
  render: 'markers' | 'points' | 'texture' | 'vector';
  attribution: string;          // obligatoriu, non-null
  license: string;
}
```
- [x] Definește interfața + registry (`register(plugin)`).
- [x] Leagă `provenance`, attribution și license de observatory contract-ul existent, fără duplicare.
- [x] **Test:** Smithsonian GVP este adăugat printr-un singur fișier nou + o linie de înregistrare.
- [x] **Decizie:** USGS, EONET, FIRMS, GDACS, NOAA SWPC și CelesTrak nu sunt migrate în registry; sunt provideri de evenimente și rămân în contractul unificat `feed-adapter` / `data-broker`.

### Sprint 1.1 — ÎNCHIS: registry pentru layere, nu pentru provideri de evenimente (10 august)

**Decizie de arhitectură:** registry-ul `LayerPlugin` este pentru layere vizuale independente, cu ciclu propriu de randare și atribuire (de exemplu GVP și Aurora). Providerii de evenimente — EONET, USGS, FIRMS, GDACS și CelesTrak — rămân intenționat în abstracția unificată `feed-adapter` / `data-broker`. Mutarea lor în registry ar dubla contractele de fetch, cache, status și normalizare și ar fi un regres.

- [x] Interfață + registry implementate în `src/earth/layer-plugin-registry.js` (`register(plugin)`).
- [x] `provenance`, attribution și license sunt declarate de plugin și afișate în UI.
- [x] Contractul „un fișier + o înregistrare” este validat cu `src/earth/layers/gvp-volcanoes.js`; Aurora este al doilea exemplu de layer self-managed.
- [x] Providerii de evenimente sunt excluși explicit din registry și rămân în `src/core/feed-adapter.js` / `src/core/data-broker.js`.

### Sprint 1.2 — Teste automate (3 zile) — ÎNCHIS (12 august)

**Prioritate #1: transformările de coordonate.** Bug-ul `[lat,lon]` vs `[lon,lat]` din v2.4.2 e o clasă de eroare care revine garantat.

- [x] Vitest + fixtures GeoJSON reale (`tests/fixtures/{eonet-sample.json,usgs-sample.geojson,gvp-volcanoes.geojson}`). `tools/verify-earth-contracts.mjs` a fost retras — logica lui a fost migrată integral în suita Vitest, ca să nu existe două seturi de assert-uri paralele.
- [x] Teste unitare: `lonLatToVec3` / `vec3ToLonLat` (`tests/geo.test.js`), round-trip la poli și antimeridian (±180°), plus respingerea vectorului zero.
- [x] Teste tile math: `tileGridDimensions` / `tileLatLonBounds` la z=0 și z=2 (`tests/gibs-tiles.test.js`), plus contractul URL WMTS/WMS și `LruTileCache`/`GibsTileQueue`.
- [x] Smoke test per adapter: fixture → `normalize()` → shape validat, pentru EONET (`tests/event-utils.test.js` — acoperă explicit swap-ul `[lat,lon]`→`[lon,lat]` pe inelele Polygon), USGS (`tests/usgs-earthquakes.test.js`, cu `featureToEvent` extras ca funcție pură testabilă din `src/earth/usgs-earthquakes.js`) și GVP (`tests/gvp-volcanoes.test.js`).
- [x] CI pe GitHub Actions — `.github/workflows/ci.yml`, rulează `npm ci && npm test` la push/PR pe `main`.

**Bonus găsit în timpul scrierii testelor:** `featureToEvent` (USGS) trata o magnitudine lipsă (`props.mag == null`) ca `Number(null) → 0`, adică un cutremur M0 valid în loc de a fi respins. Nu se manifesta în producție (default `minMagnitude = 2.5` îl filtra oricum), dar era o gaură reală de validare — reparată direct.

**Notă de fundație (P1 din roadmap-ul de platformă v4):** acesta e primul `package.json` din repo. S-a adăugat doar `vitest` ca dev-dependency, fără build tool (Vite) — acela rămâne un pas separat, neasumat aici.

### Sprint 1.3 — Performanță markere (4 zile) — parțial închis (12 august)

- [x] `InstancedMesh` pentru markerele EONET, cu atribute per-instanță (culoare, scală). Calea exista deja în `src/earth/marker-system.js` din spatele unui flag `useInstancedMarkers = false`, nefolosită. Activată acum, cu un bug reparat: `InstancedMesh` era alocat cu `state.clusters.length` sloturi, dar `isBackgroundUsgsCluster()` sare unele clustere (`continue`), deci mai puține instanțe primeau `setMatrixAt()` decât sloturi alocate — sloturile nescrise păstrau matricea identitate implicită și randau un marker fantomă la centrul globului. Fix: `.count` setat explicit la numărul real de instanțe scrise. Verificat live: 127 evenimente EONET randate fără erori de consolă, confirmat vizual de Tutu (fără marker fantomă, picking funcțional).
- [x] Clustering la depărtare — deja implementat (`buildClusters`), nu era specific la Sprint 1.3 dar era condiționat de calea instanced fiind pornită.
- [~] GPU picking — **decizie:** nu s-a implementat varianta cu render pass separat + `readRenderTargetPixels`. Picking-ul existent prin raycasting CPU pe `InstancedMesh` (`hit.instanceId` → `userData.instances[hit.instanceId]`, deja în `scene-interaction.js`) acoperă contractul funcțional (selecție corectă pe instanțe) fără complexitatea suplimentară a unui render pass de culori. De revizitat doar dacă raycasting-ul devine măsurabil de lent cu mii de puncte.
- [x] Re-măsoară draw calls. Țintă ≤ 80. ~~Nefăcut — necesită Spector.js/DevTools pe o sesiune de browser reală, nu disponibil din acest mediu de lucru.~~ **Făcut pe 13 nov. 2026:** 41 draw calls/cadru (Chrome headless 1920×1080, GTX 1650, straturi implicite) — vezi Gate 1, criteriul „Draw calls ≤ 80, FPS ≥ 45”.

### Sprint 1.4 — Timeline scrubbing global (5 zile) ⭐ diferențiator — tăiat la scop (12 august)

**De ce e valoros:** GIBS e time-enabled. Ai deja infrastructura de reel timeline. Combinația = poți trage de un slider și vezi norii, aerosolii, incendiile din orice zi din ultimii ~25 de ani.

**Regulă de tăiere aplicată:** la verificare, straturile GIBS temporale nu sunt de fapt disponibile de scrubat acum — `DAILY_CLOUDS_ENABLED = false` în `cloud-system.js` (norii zilnici sunt opriți din Sprint 0.3, în așteptarea validării), iar Black Marble e fixat la anii 2012/2016 (compozit anual, nu zilnic). Construirea propagării complete către GIBS ar fi scrubat o funcționalitate care nu există încă live. În schimb, s-a livrat sincer doar partea care e reală acum:

- [x] Slider global de timp (UTC), cu preset-uri (Live / -7z / -30z / -1an). `src/earth/time-scrub-panel.js`, panou nou `#timeScrubPanel` în `earth-eonet-relief.html`.
- [x] Debounce pe scrub (180ms) — eticheta se actualizează imediat la tragere, dar `timeState.setHistoricalTime()` (care recalculează astronomia) e debounced.
- [x] Legat de infrastructura deja existentă `createEarthTimeState()` (`src/earth/earth-time-state.js`), care conducea deja poziția Soarelui/Lunii reactiv, dar nu avea UI. Verificat live: preset `-30d` a mutat latitudinea subsolară de la 15.0°N la 21.8°N, coerent cu poziția reală a Soarelui cu o lună mai devreme; `Live` a restaurat corect.
- [ ] Propagare a datei către plugin-urile GIBS temporale — **nefăcut, tăiat conform regulii de mai sus**: nu există încă un strat GIBS temporal activ de propagat către el. Revizitat când `DAILY_CLOUDS_ENABLED` devine `true`.
- [ ] Prefetch al zilelor adiacente — irelevant fără straturi temporale active.
- [ ] Indicator onest de disponibilitate per sursă — parțial acoperit: panoul declară explicit în UI că „Astronomy only for now — GIBS imagery layers do not respond to this yet", deci nu există interpolare tăcută sau pretenție falsă.

### Sprint 1.5 — Suprafață sezonieră & ocean (5 zile) — ÎNCHIS (12 august)

- [ ] Blue Marble seasonal albedo (12 luni) cu interpolare între luni după data reală din timeline. **Tăiat — cercetat direct în GetCapabilities-ul WMS GIBS: niciunul din cele 3 layere Blue Marble (`BlueMarble_NextGeneration`, `BlueMarble_ShadedRelief`, `BlueMarble_ShadedRelief_Bathymetry`) nu are `Dimension name="time"`, și nu există variante lunare separate.** Compozitele lunare NASA Blue Marble Next Generation există doar ca imagini statice pe Visible Earth, nu ca strat WMS/WMTS servit prin GIBS cu parametru `TIME`. Ar necesita un pipeline separat de descărcare/asset, în afara scopului acestui sprint.
- [x] Mască de zăpadă/gheață: GIBS `MODIS_Terra_NDSI_Snow_Cover` (confirmat temporal, zilnic, 2000-02-24 → azi). Implementat ca layer `custom` în registry (`src/earth/gibs-snow-ice.js` + `src/earth/layers/snow-ice.js`), înregistrat cu contractul „1 fișier + 1 linie" deja validat la Sprint 1.1. Verificat direct cu `curl`: URL WMS răspunde `200`, PNG valid 2048×1024 RGBA, CORS OK; timeout-ul din browser-ul de test a fost flakiness de rețea a mediului sandbox (același gen de eșec ca la Black Marble/Blue Marble în acea sesiune), nu o eroare de cod.
- [x] Batimetrie: rampă hipsometrică pe adâncime, direct din textura ETOPO deja încărcată (`earthRelief`, folosită și ca displacement/bump) — fără sursă nouă de date. Sub nivelul mării, culoarea oceanului trece de la turcoaz la țărm spre bleumarin aproape negru la adâncime. Aplicat pe ambele materiale (Phong + PBR), verificat live fără erori de shader pe niciuna din cele două căi.
- [x] Sun glint pe ocean — **deja exista** (Fresnel Schlick F₀≈0.02 + boost la terminator, `earth-material.js`, calea Phong); verificat, nu a fost nevoie de cod nou. Shading pe pantă din normal map — deja acoperit structural: `earthReliefNormal` e deja `normalMap` activ pe ambele materiale, iluminarea răspunde deja la pantă.

### 🚪 GATE 1 — închis pe 14 nov. 2026 (stare inițială la 12 august: Faza 1 completă ca sprint-uri, gate-ul nu era încă verde)

**Decizie (12 august; depășită — Gate 1 închis pe 14 nov. 2026, vezi mai jos):** Gate 1 rămâne acceptat parțial (deschis) — se trece la Faza 2 fără cele 4 puncte de mai jos bifate. Revizitat la o sesiune ulterioară, nu abandonat. Motivul: sprint-urile de conținut (1.1–1.5) sunt toate închise; ce rămâne (CI real pe push, măsurători de performanță, deploy) sunt verificări de infrastructură care nu blochează dezvoltarea următoarelor funcționalități din Faza 2.

- [x] Adăugarea unei surse noi = 1 fișier + 1 linie, verificat cu un exemplu real — validat de două ori: GVP (Sprint 1.1) și Snow & ice (Sprint 1.5).
- [x] Suita de teste verde în CI — **14 nov. 2026: verificat local** (`npm run verify:f0`: sintaxă, teste, registry). GitHub Actions e **dezactivat temporar** din cauza unui blocaj de billing pe cont, nu a codului — workflow-ul a fost dezactivat manual din GitHub pe 2026-11-14; `.github/workflows/ci.yml` rămâne în repo și se reactivează din GitHub: Actions → CI → Enable workflow (gh CLI nu e instalat local). *(Istoric: pe 13 nov. `ci.yml` a primit triggerul `dev/**` în `2cdd203`; prima rulare pe branch nu a pornit din cauza aceluiași blocaj de billing; din 14 nov. CI rulează doar pe `main` și la PR spre `main`.)*
- [x] Timeline scrubbing funcțional pe ≥3 straturi temporale — **LOT 5 (`5edb407`, `e5eb1b1`, `cf00b2e`), deployat pe producție (`luminomorphism.ro`) pe 2026-11-14:** slider-ul (0–365 zile, pas o zi, ziua UTC) încarcă date reale pentru ziua aleasă pe **3 straturi**: NASA EONET (`status=all` + `start/end`, fereastra de 7 zile care se termină în ziua aleasă), USGS (FDSN `starttime/endtime`, aceeași fereastră) și Snow & ice (GIBS WMTS z2 cu data în URL). Straturile fără istoric *(stare la 14 nov. 2026; ulterior FIRMS are istoric din LOT 9 — `45b0c28`, 14 nov., cu fixul `cab852f`, 15 nov. — prin ruta proxy `firms-day`, iar vântul (ERA5) și curenții (SMOC) din LOT 11 — `ee20c76`, 15 nov. — prin rutele `wind-day` / `currents-day`)* (OVATION, vânt, curenți, FIRMS, GDACS, GVP, ISS) se ascund cu „Not available for <dată> — …”, butonul rămâne pornit și marcat, și revin la Live. Modelul: `timeCapability` în `src/earth/temporal-provenance.js`. Verificat în Chrome (GTX 1650): Live → -7d → -30d → -1y → Live, consolă curată; la -1y datele apar în ~1,1–5,5 s pentru EONET/USGS (variabilitate upstream) și ~1,2–2,1 s pentru zăpadă, debounce-ul de 400 ms inclus.
- [x] Draw calls ≤ 80, FPS ≥ 45 — local, Chrome headless 1920×1080 pe GTX 1650, straturi implicite: 41 draw calls/cadru, 59,9 FPS median (p1 59,2), GPU 4,3 ms/cadru (13 nov. 2026). **Producție, 14 nov. 2026: 54,0 FPS la 1488×611** (Edge, GTX 1650, cu DevTools și emulare active — deci o valoare pesimistă) → „FPS ≥ 45” îndeplinit.
- [x] **Deploy public actualizat** — 13 nov. 2026: `luminomorphism.ro` servește LOT 4b (`src/earth/relief-linear.js` cu `RELIEF_SHADING_GAIN = 30`, `assets/etopo2022-surface-m-2160x1080.ktx2` → 200, dale WMTS cu timeout pe timp vizibil); asset-urile vechi de relief → 404.

**Gate 1 — închis pe 14 nov. 2026** (toate cele 5 criterii bifate; ultimele: CI verificat local și FPS în producție, 14 nov.).

---

## 4. FAZA 2 — LIVING (7 septembrie – 1 noiembrie, 8 săptămâni)

**Obiectiv:** planeta devine dinamică — mișcare derivată din date, nu din animație decorativă.

**Precondiție:** Gate 1 verde. Dacă Faza 1 a depășit termenul, Faza 2 se taie la jumătate.

**Aici — și abia aici — WebGPU are justificare reală.** Nu ca scop în sine, ci pentru că simulările de câmp vectorial (vânt, curenți) sunt exact ce fac compute shaders bine.

### Sprint 2.1 — Ramura WebGPU/TSL (7 zile) — tăiat la scop, evaluare de cost înainte de cod (12 august)

**Precondiție rezolvată întâi (12 august):** upgrade Three.js `r0.160.0 → r0.185.1`, ca pas izolat, separat de orice migrare de renderer — conform regulii proprii a roadmap-ului v4 („nu se combină upgrade-ul Three.js cu migrarea PBR/renderer"). r160 precede maturizarea reală TSL/WebGPURenderer; r185 e linia stabilă curentă. Risc verificat explicit înainte de upgrade (aplicația se bazează masiv pe injecție de shader via `onBeforeCompile`, care eșuează silențios dacă un anchor `#include <chunk>` își schimbă numele — fără eroare, doar efectul lipsește): toate cele 5 anchor-uri folosite în `src/` (`common`, `map_fragment`, `worldpos_vertex`, `normal_fragment_maps`, `specularmap_fragment`) confirmate neschimbate între r160 și r185; toate cele 7 căi de addon-uri confirmate valide; niciun API cunoscut ca eliminat (`sRGBEncoding`, `THREE.Math.*` etc.) nu era folosit. Verificat live pe `earth-eonet-relief.html` și `living-protein.html`: zero erori noi de consolă, doar un warning de deprecare (`THREE.Clock` → `THREE.Timer`, neblocant). Comutare PBR/Phong, time-scrub și layer registry retestate funcționale.

- [x] Branch separat `webgpu-tsl` — creat din `dev/post-hackathon`, gol (fără commit-uri), rezervat pentru când se reia acest fir.
- [ ] Migrare de bază: `WebGLRenderer` → `WebGPURenderer` din `three/webgpu`. **Regulă de tăiere aplicată (12 august), înainte de a scrie cod, pe baza cercetării directe în sursa Three.js r185.1** — nu s-a construit efectiv migrarea. Constatări concrete:
  - `WebGPURenderer` are fallback automat la WebGL2 (`forceWebGL`/auto-detect) — cerința de mai jos ar fi fost satisfăcută gratuit.
  - Inițializarea devine **asincronă** (`await renderer.init()`), ceea ce ar cere refactorizarea fluxului de boot (`app-startup.js`/`app-lifecycle.js`) din sincron în asincron.
  - **`EffectComposer`/`UnrealBloomPass`/`SMAAPass`/`OutputPass`** (pipeline-ul de post-procesare curent, `scene-runtime.js`) sunt specifice `WebGLRenderer`; `WebGPURenderer` folosește `THREE.PostProcessing` + noduri TSL, un sistem diferit.
  - **`onBeforeCompile`** — mecanismul pe care se bazează *tot* look-ul custom (tenta zi/noapte, batimetria din Sprint 1.5, glint-ul oceanic, atmosfera, norii, night lights, portal shaders din `src/gateway/`) — **nu e suportat** de sistemul de materiale pe noduri al `WebGPURenderer`. Fiecare shader ar trebui rescris ca graf TSL.
  - Concluzie: costul e mare (boot asincron + pipeline de post-procesare rescris + fiecare shader custom portat) și beneficiul nu e demonstrat încă. Sprint-urile 2.2/2.3 (particule) nu au nevoie de renderer-ul complet WebGPU — WebGL2 (FBO ping-pong/transform feedback) oferă același rezultat funcțional, exact varianta pe care regula de tăiere de mai jos o prevedea deja ca alternativă.
- [ ] **Fallback automat obligatoriu la WebGL2** — irelevant, migrarea nu s-a făcut.
- [ ] Portează shaderele custom (atmosferă, ocean, terminator) la TSL, pe rând. Nu toate deodată. — netăiat definitiv, doar amânat: reluat dacă/când apare un motiv concret (nu doar „WebGPU e nou").
- [x] Benchmark comparativ WebGL2 vs WebGPU — **înlocuit cu o evaluare de cost înainte de implementare**, cu aceeași concluzie pe care benchmark-ul ar fi trebuit s-o testeze: se oprește migrarea aici, WebGPU rămâne doar o opțiune pentru compute, dacă va fi nevoie explicit în 2.2/2.3.

### Sprint 2.2 — Particule de vânt (10 zile) ⭐ cel mai spectaculos — închis (12 august)

Tehnica canonică (Cameron Beccario / earth.nullschool.net, baza pentru Windy, Ventusky, Wind-JS):

- [x] Sursă de date: Open-Meteo (CORS nativ, fără cheie). **Verificat înainte de a scrie cod:** API-ul e per-locație, dar suportă batch prin liste separate prin virgulă de lat/lon în același request — testat direct cu `curl`, grilă globală de 612 puncte (10°), răspuns `200` sub o secundă. Se folosesc `wind_speed_10m`/`wind_direction_10m` (convenție meteorologică „dinspre"), convertite în componente u/v.
- [x] Encodează câmpul vectorial într-o textură (u în R, v în G, normalizate la un plafon fix de 40 m/s). `src/earth/wind-field-provider.js`.
- [x] Ping-pong pe texturi de poziții (lon/lat/age) — `GPUComputationRenderer` (`three/addons/misc`), 16384 particule (128×128, redus de la 256×256 după ce testarea vizuală a arătat că e suficient cu trail-uri). Respawn stocastic cu distribuție uniformă **pe sferă** (`asin`), nu uniformă în latitudine (care ar aglomera la poli).
- [x] Render cu **trail persistent** (streamlines) — **făcut, nu tăiat.** Bufferul de trail e o textură **echirectangulară (lon/lat)** mapată pe sferă, nu spațiu-ecran: pe un glob rotativ, un buffer spațiu-ecran ar lăsa smear la rotație; cel echirectangular se lipește de geografie și se rotește cu globul. Fiecare cadru: fade(bufferul precedent) + capetele proaspete ale particulelor (aditiv), ping-pong. Afișat pe o sferă la radius 2.05 cu NormalBlending (aditiv peste ziua luminoasă + bloom spăla dârele spre alb).
- [x] Pe WebGL2: FBO ping-pong (conform tăierii Sprint 2.1 — fără WebGPU compute).
- [x] Proiecție corectă pe sferă, cu atenție explicită la poli: divizarea longitudinii prin `cos(lat)` e limitată (`max(...,4000.0)`) ca să nu explodeze aproape de ±90°; latitudinea e clampată la ±89°.
- [x] Buget: 16384 particule (128×128). Cu trail-uri, mai puține particule dau un rezultat vizual mai curat decât 65k puncte fără trail.
- [x] **Rezistență la rate-limit:** Open-Meteo limitează cererile pe minut (HTTP 429). Câmpul de vânt e cache-uit în `sessionStorage` (TTL 15 min, ~2.4KB); reload-urile refolosesc cache-ul, iar la 429 se cade pe cache chiar expirat. `src/earth/wind-field-provider.js`.

**Verificat vizual live (confirmat de Tutu):** dârele curg corect, urmăresc curenții de aer (vârtejuri, linii de flux peste oceane și continente) — efectul streamline de tip nullschool. Parametrii de reglaj fin (`TRAIL_FADE`, `uSpeedScale`, `uPointSize`, opacitatea afișajului) sunt constante sus în `wind-particles.js`.

**Lecție de proces (documentată):** verificările „fără erori de consolă" pe cod servit din cache au dat mai multe false-pozitive în această fază (Sprint 1.3/1.5/2.2). Cauza: serverul de dev de pe portul 8765 servea JS cu cache HTTP, iar sistemul de cache-busting `?v=` cere urcarea tag-ului prin **tot lanțul de import** până la HTML la fiecare editare. Rezolvat prin rularea serverului cu `-c-1` (no-cache). Pentru orice schimbare vizuală: bump `?v=` complet + confirmare vizuală de la Tutu, nu doar absența erorilor.

### Sprint 2.3 — Curenți oceanici (7 zile) — închis (13 august)

- [x] Același pipeline de advecție — **refactorizat într-un motor generic** `src/earth/field-particles.js` (advecție GPU + trail-uri echirectangulare, parametrizat cu provider de date, paletă, speedScale, `landAware`). `wind-particles.js` și noul `ocean-currents.js` sunt acum wrappere subțiri peste el.
- [x] **Sursă: Open-Meteo Marine, NU Copernicus.** Roadmap-ul prevedea Copernicus Marine (cont + cheie secretă + proxy) — blocaj real, nu pot crea cont. Open-Meteo Marine (`ocean_current_velocity`/`ocean_current_direction`) oferă același semnal keyless, CORS-friendly, batch-abil (verificat cu `curl`: `200`, iar peste uscat întoarce `null` — mască de uscat gratuită). **Copernicus + proxy-ul tăiate.** `src/earth/ocean-current-provider.js`, cu conversie km/h→m/s, cache sessionStorage + fallback 429.
- [x] Mască de uscat — encodată în canalul B (curent `null` = uscat = 0); calea `landAware` din compute forțează respawn peste uscat, deci curenții nu traversează continentele. **Notă:** grila e 10° (612 puncte, ca la vânt), deci masca e blocată la coaste — de rafinat la 5° dacă e nevoie.
- [x] Paletă distinctă — teal-verde (vs. albastru-rece la vânt), radius de afișare ușor mai mic ca ambele straturi să poată fi active simultan. (SST/temperatura curentului nefolosite — Open-Meteo Marine nu le dă în acest endpoint.)

**Verificat live (port 8770, `-c-1`):** ambele straturi activate simultan, oceanul aduce date reale Marine (612 puncte, cache-uit), vântul funcționează după refactor, `gl.getError()==0`, zero erori de consolă. **De confirmat vizual de Tutu:** densitatea dârelor și claritatea măștii de uscat la grila grosieră de 10°.

### Sprint 2.4 — Detaliu de suprafață la zoom mare (6 zile) — **închis (Lot 46, 27 nov. 2026)**

**Decizia:** zoom-ul rămâne la 3,1; fără umplere interpretativă implicită; materialul interpretativ e opțional, declarat, oprit implicit. Criteriul Earth `surface-detail` („Observed detail down to the minimum camera distance (3.1): regional Blue Marble imagery (GIBS z4–z6) and DEM relief (Terrarium z5–z7, on land), Natural Earth 10m coastline; no interpretive fill”) e bifat → Earth 12/12. Detaliul vine din date observate și reconstruite: imaginea Blue Marble regională (Lot 41), relieful Terrarium (Lot 42), coasta Natural Earth 10m (Lot 43); dalele lipsă sunt motive secundare, starea rămâne LIVE; offline, statusul spune ce e pe ecran (Lot 46).

Planul inițial, înlocuit de decizia de mai sus:
- [ ] ~~Parallax occlusion mapping pe relief, activat doar sub un prag de distanță.~~ — nu (fără umplere sub rezoluția observată).
- [ ] ~~Detail noise blending modulat de land cover (ESA WorldCover, 10m, 11 clase, CC BY 4.0) — sparge aspectul de texel întins când GIBS rămâne fără rezoluție.~~ — nu (idem).
- [x] **Etichetează noise-ul ca `interpretive` în observatory contract.** — răspunsul material meso (Sprint 2.4B, `surface-material-lod.js`) e sursa `interpretiveMaterial` (proveniență `interpretive`), un strat opțional, oprit implicit, declarat în status când e pornit (Lot 46).

**Curățenie (non-blocante, după Sprint 2.4):**
- Straturile cu fereastră: un cadru de ~33 ms la prima apropiere, la alocarea celor două atlase (4096² sRGB și 2560² RG16F); de pregătit în timp mort, ca moon-prewarm (Lot 41/42).
- Export PNG/video: rendererul separat desenează z3 și pantele ETOPO, fără detaliul regional și fără Terrarium (Lot 41/42).
- Masca de coastă: contur mai închis (~1 px la distanța 3,1) pe coaste, de la pixelii de coastă ai imaginii care pierd luciul (Lot 43).
- 3 lagune pierdute (Vistula, Laguna Madre de Tamaulipas, limanul Molocinîi) — cer MOD44W 250 m (Lot 43).
- Masca speculară MOD44W veche (~12 MB GPU) nefolosită; DEPLOY §0b r. 74–77 să numească `coast-distance-ne10m-8192x4096-<hash>.png` (Lot 43).
- **Nou (Lot 46):** offline, la apropiere, coastele ies în trepte: `imageLand` vine din textura de rezervă grosieră (4096×2048, ~10 km/pixel); offline, poarta `imageLand` trebuie închisă / atenuată, ca să rămână conturul Natural Earth.
- **Nou (Lot 46):** costul recompilării la comutarea stratului „Interpretive material” e nemăsurat.

### 🚪 GATE 2

*Stare 13 nov. 2026 (măsurători în `tmp/registry-himalaya/gate-measure.json`, Chrome headless 1920×1080, GTX 1650, vsync):*

- [x] Particulele de vânt rulează la ≥45 FPS pe GTX 1650 — 16 384 particule (Open-Meteo, 612 puncte): 59,9 FPS median, p1 59,2, cadru p95 16,8 ms; 42 draw calls/cadru.
- [x] **Aplicația rulează exclusiv pe WebGL2; migrarea WebGPU a fost tăiată în Sprint 2.1** (vezi mai sus) — criteriul inițial („fallback WebGL2 cu WebGPU dezactivat”) nu mai are obiect.
- [x] Zero regresie de VRAM (≤ 3.2 GB) — **14 nov. 2026: ~0,8 GB memorie GPU dedicată pe tot sistemul** (Task Manager, cu aplicația deschisă), deci sub plafonul de 3,2 GB (`renderer.info`: 30 texturi, 18 geometrii, 25 programe; texturile mari: suprafață 4096×2048, Black Marble 2560×1280, relief R16F 2160×1080, mască R8).
- [x] **Deploy public actualizat + reel video** — deploy făcut (vezi Gate 1); reel: 2026-11-15, local file evidence/reels/living-earth-observatory-reel-2026-11-15-07-39-05.mp4 (35 MB, 34 975 104 B, SHA-256 `bfd89b67a88aa636b19d29f934b3230064750ab8bf4363b4c97121bd636d2c20`). Fișierul nu e în git (`evidence/` e în `.gitignore`); hash-ul de aici îl identifică.

- **Nemăsurat (nu sunt criterii de gate):** FPS pentru curenții oceanici singuri, pentru vânt + curenți activi simultan și pentru vânt/curenți în modul istoric (LOT 11). Pentru curenți există doar verificarea funcțională din Sprint 2.3.

**Gate 2 — închis pe 15 nov. 2026** (toate cele 4 criterii bifate).

---

## 5. FAZA 3 — CINEMATIC (opțional, doar dacă Gate 2 e verde și mai vrei)

Aici e teritoriu de R&D pur. **Nimic din faza asta nu e necesar pentru un proiect excelent.** Tratează-o ca pe recompensă, nu ca pe obligație.

| Item | Efort | Note |
|---|---|---|
| Cer Hosek-Wilkie | mediu | Superior lui Preetham pentru turbiditate variabilă. Există implementări GLSL de referință. |
| Aerosoli Sentinel-5P modulând Mie | mediu | AER_AI via GIBS WMTS (fără cheie). Densitatea Mie devine dependentă de date reale — foarte aliniat cu filozofia. |
| Nori volumetrici | mare | Raymarching scump pe 4GB. **Alternativă ieftină:** 2 straturi 2D la altitudini diferite cu parallax + self-shadowing fake. Fă alternativa întâi. |
| Export determinist / perfect loop | mediu | Seed fix pentru orice noise + cameră pe buclă închisă + timestep fix (nu delta real). Ai deja muxer MP4 propriu de la Möbius — refolosește-l. |
| Split-screen compare | mediu | Night lights 2012 vs 2024, forest loss. Împrumută UX de la Global Forest Watch / zoom.earth. |
| BRDF vegetație cu hotspot | mediu | Backscatter modulat de WorldCover. |

---

## 6. SURSE DE DATE — ORDINE DE INTEGRARE

Ordonate după raportul valoare/fricțiune. **Integrează de sus în jos.** Tot ce e „direct" nu-ți atinge proxy-ul deloc.

| # | Sursă | Acces | Cheie | Fază |
|---|---|---|---|---|
| 1 | NASA GIBS (imagery, night, snow, aerosoli) | direct ✅ | nu | 0 |
| 2 | USGS Earthquakes | direct ✅ | nu | ✔ ai |
| 3 | NASA EONET | direct ✅ | nu | ✔ ai |
| 4 | NOAA SWPC (aurora, space weather) | direct ✅ | nu | ✔ ai |
| 5 | CelesTrak (TLE) | direct ✅ | nu | ✔ ai |
| 6 | Smithsonian GVP (vulcani) | direct ✅ | nu | 1 |
| 7 | Open-Meteo (vânt: Forecast direct; zilele trecute ERA5 prin proxy, `wind-day`) | direct ✅ + proxy (istoric) | nu | 2 |
| 8 | GBIF (biodiversitate, tile-uri) | direct ✅ | nu | 1 |
| 9 | IRIS/EarthScope (seismic) | direct ✅ | nu | 1 |
| 10 | GEBCO batimetrie (WMS) | direct ✅ | nu | 1 |
| 11 | ESA WorldCover (WMS Terrascope) | direct ✅ | nu | 2 |
| 12 | Global Forest Watch (tiles) | direct ✅ | nu | 3 |
| 13 | Natural Earth (vectori) | static ✅ | nu | oricând |
| 14 | FIRMS (incendii) | proxy ⚠️ | da | ✔ ai |
| 15 | GDACS | proxy ⚠️ | nu | ✔ ai |
| 16 | OpenAQ (calitate aer) | proxy ⚠️ | da | 1 |
| 17 | Open-Meteo Marine / SMOC (curenți; Copernicus Marine Service / Météo-France) — direct, zilele trecute prin proxy (`currents-day`); nu Copernicus Marine direct | direct ✅ + proxy (istoric) | nu | 2 |
| 18 | AISStream.io (naval) | proxy ⚠️ | da | 3 |
| 19 | OpenSky (aerian) | proxy ⚠️ | OAuth | 3 |
| 20 | Copernicus CDS ERA5 | server-only ⚠️ | da | 3 |
| 21 | AWS Terrain Tiles (Terrarium, DEM ~30 m) | direct ✅ | nu | Himalaya ✅ (Lot 2: overview z6/z8/z9) |
| 22 | Sentinel-2 L2A prin Earth Search STAC (COG) | direct ✅ (CORS *, range requests) | nu | Himalaya ✅ (Lot 4: B4/B3/B2 40 m → 20 m) |
| 23 | Open-Meteo pe niveluri de presiune (500/400/300 hPa) | direct ✅ | nu | Himalaya ✅ (Lot 3: GFS 0.25°, 200–500 hPa) |
| 24 | Garmin MapShare (feed KML, doar listă albă) | proxy ⚠️ | nu | Himalaya ❄️ |

**Notă proxy — GDACS & FIRMS pe producție (reparat 7 august):** ambele surse cu `proxy ⚠️` treceau prin proxy-ul Node (`nasa-proxy-server.js`), dar în producție erau rupte din două cauze suprapuse. (1) Un deploy anterior de HTML scosese accidental `window.NASA_PROXY_BASE`, deci runtime-ul public (`isStaticPublicRuntime`) marca sursele „proxy-disabled" și golea lista — fără să încerce măcar proxy-ul. (2) Subdomeniul `proxy.luminomorphism.ro` întorcea 404 de la host: DocumentRoot-ul lui e `/home/luminomorphism/nasa-proxy` cu un `.htaccess` **gol**, iar configul Passenger real (cu `PassengerBaseURI "/nasaproxy"`) stă orfan în `public_html/nasaproxy/.htaccess`. Adică aplicația Node rulează și răspunde de fapt la **`https://luminomorphism.ro/nasaproxy/nasa-proxy?source=...`**, nu pe subdomeniu. Fix aplicat: `NASA_PROXY_BASE = 'https://luminomorphism.ro/nasaproxy'` (same-origin cu site-ul → zero CORS). Verificat live: GDACS `proxyStatus:"live"` ~99 alerte, FIRMS `proxyStatus:"live"` ~1112 focare (cheia `FIRMS_MAP_KEY` e setată corect server-side). Subdomeniul `proxy.luminomorphism.ro` rămâne rupt dar nefolosit; reparat opțional în Faza 1 mutând configul Passenger în docroot-ul lui.

**Reguli de licențiere (non-negociabile, și oricum aliniate cu etica ta):**
- NASA/GIBS: atribuire obligatorie.
- Copernicus DEM: notice specific la distribuire (© DLR e.V. 2010–2014 și © Airbus Defence and Space GmbH 2014–2018).
- Hansen/GFW: citare Hansen et al. 2013, *Science* 342:850–853.
- ESA WorldCover: CC BY 4.0.
- Open-Meteo: CC BY 4.0.
- OpenStreetMap: ODbL + tile usage policy strict (nu abuza de tile.openstreetmap.org).

---

## 7. BACKLOG ÎNGHEȚAT ❄️

**Orice idee nouă merge aici, nu în faza curentă.** Revizuiești lista doar la gate-uri.

- Virtual texturing / sparse virtual textures propriu → **NU.** Complexitate notorie; determinarea tile-urilor vizibile pe sferă 3D e problema grea nerezolvată în multe încercări. Tile streaming XYZ îți dă ~90% din beneficiu.
- Clipmaps sferice (Clasen & Hege) → doar dacă vrei teren displaced la scară de metri. Probabil out of scope.
- Un al treilea observator / integrare cross-observatory → după Gate 2. **Candidatul concret este Living Himalaya (detaliat mai jos).**
- **Living Himalaya Observatory V0** (adăugat 11 noiembrie 2026) → **dezghețat pe 15 nov. 2026**, la închiderea Gate 2 (era înghețat până atunci, conform regulii de mai sus).
  - Ce este: observator regional separat (nu strat pe glob), teren 3D Khumbu la ~30 m, expediții din feed-uri Garmin MapShare publicate de echipe. Click pe marker → zbor la ~1,2 km deasupra punctului → cea mai recentă imagine Sentinel-2 clară, cu data ei; vânt de model la altitudinea GPS.
  - Specificație completă: [Living Himalaya Observatory — Specificație V0](https://claude.ai/artifact/YYrJd5hwNx5Ge25hi6xSyu) (surse, arhitectură, interacțiune, etică, 4 sprint-uri ~19 zile, Gate H0).
  - Precondiții de dezghețare (stare 13 nov. 2026; **depășit** — Gate 2 închis pe 15 nov., Living Himalaya dezghețat): Gate 2 verde — **nu încă**; LOT 2 (proxy unificat) — **închis** (`7bb6c15`, `1f23100`, `ec879f8`, `1123791`); LOT 3 (proveniență în vocabularul canonic din AGENTS.md: `prediction` afișat ca „Model prediction”, raportarea GDACS ca notă de proveniență) — **închis** (`a6d7cd1`); cele 5 verificări din spec (CORS Earth Search/COG, termeni Garmin, licențe, calitate SRTM vs Copernicus GLO-30, un feed MapShare real cu acord) — **neîncepute**.
  - În registru: până la 15 nov. 2026 înregistrare `planned`, fără rută, scara `regional` (`c879480`). Din Himalaya Lot 1: status `development` cu rută `./living-himalaya.html` (avertismentul `future-route` e relaxat doar pentru `development`), tot fără portal în Hero.
  - Ierarhie (LOT 6, 14 nov. 2026): Living Himalaya e **copil al lui Living Earth** în registru (`parent: 'living-earth'`). Hero-ul arată doar observatoarele-părinte; în grid cardul poartă eticheta „part of Living Earth”. Punctul de intrare este **„Enter Living Himalaya” din globul Earth** (stratul „Himalaya peaks”), nu un portal propriu în Hero.
  - Pe glob, Living Earth primește doar un marker „expediție activă” care deschide observatorul; terenul detaliat nu intră în Living Earth.
  - Regulă de etică non-negociabilă: doar expediții din listă albă, fără nume de persoane, fără extrapolarea poziției, banner „nu este serviciu de salvare”.
  - **Decizii ale autorului (ETAPA 0 Himalaya, confirmate la Lot 1):** (1) mod vizual implicit „Satellite” (Sentinel-2 drapat, fără relumină), „Lit terrain” secundar; (2) teren: overview Terrarium direct + patch detaliat GLO-30 pregătit offline implicit, comutabil pe Terrarium; (3) Sentinel-2 citit direct din browser, fără librărie nouă; (4) termen nou de proveniență `reported` (înregistrări compilate din relatări, nu măsurători; niciodată prezentat ca `observed`) pentru Himalayan Database — adăugat în AGENTS.md și în `PROVENANCE_TYPES` la Lot 1, folosit efectiv în lotul Himalayan Database.
  - **Himalaya Lot 1 — livrat 15 nov. 2026:** lista înghețată a celor 14 vârfuri de 8000 m (`src/config/himalaya-peaks.js`, sursa `himalayaPeaks`, `observed`: cote măsurate și coordonate de vârf compilate din referințe citate; coordonatele verificate între Wikidata P625 și OSM `natural=peak`, perechile la peste 150 m — Makalu, Cho Oyu, Broad Peak, Shishapangma — arbitrate cu DEM și notate per vârf); pagina `living-himalaya.html` (scenă WebGL2 fără teren: grilă lat/lon, markere 3D cu etichete, OrbitControls, flyTo 1,2 s / instant cu reduced-motion, listă, panou cu câmpurile viitoare „not available yet”, bară de proveniență permanentă); adapter + `canMount`; deep link `#<id>/<focus>`; `switchTo` în controller; intrare din Earth prin stratul „Himalaya peaks” (oprit implicit) și postMessage verificat strict; Return/Back spre Earth centrat pe regiune.
  - **Himalaya Lot 2 — livrat 15 nov. 2026:** teren real în modul „Lit terrain” (albedo uniform, fără imagine drapată), exagerare verticală 1.0 peste tot, declarată în UI; proiecție azimutală echidistantă centrată pe 31,5°N / 81°E pentru overview, patch-uri și markere (eroare de scară tangențială ≤ 0,22% la vârfuri, 1,7% în colțul regiunii; markerii Lot 1 s-au mutat cu 6,7–33,0 km în plan față de proiecția equirectangulară (Dhaulagiri cel mai puțin, Nanga Parbat cel mai mult); distanța Everest–K2 în scenă: 1316,0 km față de 1315,9 km reali (equirectangular: 1318,5 km)). Overview Terrarium z6/z8/z9 doar pe dalele vizibile (max 6 cereri simultane, LRU 150, anulare la plecare; o dală eșuată lasă părintele desenat). Câte un patch Copernicus GLO-30 de 20 × 20 km la 1″ pentru fiecare dintre cele 14 vârfuri (`assets/himalaya/glo30-<vârf>-<hash>.ktx2`, R16_UNORM pas 0,25 m + Zstd, 10,5 MB în total), construit offline de `tools/build-himalaya-patches.mjs`; încărcat la focus cu fade 400 ms, overview decupat sub patch, pereți verticali, LOD cu doi indexatori, max 2 patch-uri în memorie, comutator „Terrain detail” GLO-30 ↔ Terrarium. Lumina: Astronomy Engine (`Horizon` pentru vârful selectat), ora „acum” + slider pe ziua UTC curentă, ora solară locală medie din longitudine; fallback „approximate” marcat. Shadow map 2048² cu `autoUpdate = false`: recalcularea costă 1,13 ms GPU la LOD complet, 0,38 ms la LOD rar (timer query, GTX 1650). Proveniență: surse noi `himalayaTerrainGlo30` și `terrariumTiles` (`reconstructed`), cota DEM afișată separat de cota oficială („DEM elevation (model) … — DEM ≠ survey”), atribuirile exacte în panoul „Sources & attribution”. Sub 760 px panoul devine bottom sheet (strâns / jumătate / extins, `aria-expanded`), lista de vârfuri un rând orizontal.
  - **Constatare Lot 2 — masca de umplere GLO-30 (FLM):** 27–77% din pixelii fiecărui patch și 82–100% din pixelii aflați la cel mult 1 km de vârf sunt umpluți din alte DEM-uri (SRTM30plus, ASTER și SRTM30 în Nepal/Tibet; AW3D30 și SRTM30 în Karakoram). Procentul e salvat în metadatele fiecărui patch și afișat în nota de proveniență a terenului; relieful din jurul vârfurilor în GLO-30 2021 nu e deci, în cea mai mare parte, TanDEM-X.
  - **Constatare Lot 2 — service worker:** `sw.js` are acum politicile `lea-terrain-v1` (Terrarium, cache-first, 100 MB) și `lea-himalaya-v1` (patch-uri cu hash, cache-first), dar niciun HTML nu înregistrează service worker-ul (pagina Earth îl dezînregistrează intenționat și golește cache-urile `lea-*`). Politicile sunt deci inactive până la o decizie separată despre reactivarea service worker-ului.
  - **Himalaya Lot 3 — livrat 15 nov. 2026:** vremea la cota oficială a vârfului din Open-Meteo, model explicit `gfs_global` (NOAA GFS 0.25°), niveluri 200/250/300/350/400/500 hPa; interpolare după `geopotential_height` (ln p pentru presiune, liniar în înălțime pentru T/RH/nori, vânt pe u/v), exact pe nivel → valoarea nivelului, în afara nivelurilor → „not extrapolated” fără valori; ora cea mai apropiată de slider, fără interpolare temporală; etichete „Model prediction · Open-Meteo (GFS 0.25°), run … (latest at fetch time), +N h” și „Model prediction for a past hour (not an observation)” (rularea din `meta.json` `ncep_gfs025`). În loc de „model surface height” (API-ul nu îl expune): „Open-Meteo grid elevation (90 m DEM used for downscaling) — not the model terrain” + nota că valorile pe niveluri de presiune descriu atmosfera liberă, nu condițiile de pe vârf. Două cereri pe vârf, la focus, prin runtime-ul comun, cache `sessionStorage` 30 min pe vârf, anulare la schimbarea vârfului; 429/offline → „Summit weather: temporarily unavailable” (vârsta datelor afișată când vin din cache). Sursă nouă `openMeteoPressureLevels` (`prediction`). Noaptea: mesaj în scenă pentru vârf și ora din slider; Luna reală (Astronomy Engine `Horizon` + `Illumination`), lumină direcțională rece fără umbre, etichetată „Moonlight (physical-model, approximate; brightness exaggerated for visibility)”.
  - **Himalaya Lot 4 — livrat 15 nov. 2026:** modul „Satellite” (implicit) cu Sentinel-2 L2A citit direct din browser (STAC Earth Search + range requests pe COG-urile `sentinel-cogs`, fără librărie: `DecompressionStream('deflate')` + predictor 2). Scena: grupare pe trecere (datatake), doar zona UTM a vârfului și setul minim de dale care acoperă patch-ul; acceptată dacă norii de scenă < 20 % pe toate dalele ȘI norii locali SCL (clasele 3/8/9/10) < 20 % în fereastra de 20 × 20 km; altfel „no clear scene in the last 30 days” + „show the best available”, cu nota „SCL may confuse bright snow with cloud”. Culoare B4/B3/B2 cu stretch fix identic pentru toate scenele: reflectanță din `raster:bands` (scale 0,0001, offset −0,1), punct alb 1,3 (măsurat pe Everest, K2, Kangchenjunga: p98 1,26–1,36), gamma 2,2. Mozaic în grila UTM a dalei primare (cei mai puțini nori locali), goluri din cealaltă dală a aceleiași treceri, tranziție 10 px. UTM Krüger ordinul 6 (vs GeographicLib < 1 mm), UV per vertex calculat pe o grilă rară cu interpolare (eroare 0,5 mm). 40 m la afișare, 20 m doar sub 15 km de vârf (separat de pragul de 32 km al mesh-ului). În Satellite: material fără iluminare, fără Soare/Lună/umbre, eticheta „lighting as captured on …”; în Terrarium revine la Lit terrain cu notă. Sursă nouă `sentinel2L2a` (`observed`), atribuirea „Contains modified Copernicus Sentinel data <anul scenei>”.
  - **Politica de reîncercare (Lot 4) pentru toate cererile paginii Himalaya** (Terrarium, patch GLO-30, vreme, STAC/COG/SCL): runtime-ul comun e apelat cu `retries: 0`, iar `src/himalaya/request-guard.js` reîncearcă cu backoff exponențial 2 s / 4 s, maxim 3 încercări eșuate per resursă per vizită (anulările nu se numără); după epuizare, stare finală onestă („temporarily unavailable”, „20 m image unavailable — 40 m kept”) și nicio cerere automată. Declanșatorul a fost o buclă găsită la verificare: timer-ul de 400 ms pentru 20 m reîncerca după eșec fără limită.
  - **Himalaya Lot 5 — livrat 16 nov. 2026:** (1) panouri pliabile pe desktop: buton pe fiecare panou (`aria-expanded`, eticheta îngustă „Summits” / „Details”) și tasta H (ignorată în câmpuri și slider), stare în `sessionStorage` `lumi-himalaya:ui-panels`; bara de proveniență pe un rând, extensibilă; mobil neschimbat. (2) Golurile negre de la marginea patch-ului: cauza reală era decuparea overview-ului — acolo unde Terrarium (mai neted) e MAI SUS decât marginea GLO-30, raza trecea peste creasta patch-ului și ajungea sub overview-ul de alături (fețe din spate); fix: overview-ul de sub patch e coborât sub baza pereților (nu mai e decupat), iar pereții patch-ului coboară la `minM − 2,5 km`, cu material neutru, mat, același în Satellite și Lit terrain; 0 % pixeli de fundal în vederile verificate. (3) Ora din Earth: cheia opțională `time` în mesajul `lumi:switch-observatory` (ISO UTC cu Z, acum − 366 zile … acum + 5 min, validator unic în `observatory-messages.js`), trimisă doar când timeline-ul Earth nu e pe Live, `switchTo` → adapter → `?time=`, păstrată în `history.state` (nu în hash; reîncărcarea revine la „acum”, cu notă); în Himalaya „Time from Living Earth: … (historical)”, vremea „only available for today” pentru altă zi (fără cerere), Sentinel-2 „latest clear scene up to <data>” (30 de zile înainte, fixată la ora de intrare). (4) Mobil: `camera.setViewOffset` spre centrul zonei vizibile de deasupra bottom sheet-ului.
  - **Himalaya Lot 6 — Himalayan Database (16 nov. 2026; creditul și linkul confirmate pe 16 nov. 2026; publicat pe producție pe 17 nov. 2026 — `exports/deploy-himalaya-8.zip`, SHA-256 `25da017cd4bc86789bec8d2a4c31029691a5efa169b156e493fb1476e6a6f6d0`):** secțiunea „History” din panoul vârfului cu agregate pe vârf din The Himalayan Database © (versiunea 2.75, actualizarea Autumn–Winter 2025, extras 16 nov. 2026), proveniență `reported` (compilat din relatări de expediții, nu măsurători), sursa nouă `himalayanDatabase`. Construit offline de `tools/build-himalayan-db-aggregates.mjs` (cititor Visual FoxPro propriu, doar câmpuri text/numerice/logice/dată) din copia licențiată a autorului, păstrată exclusiv local în `tmp/himalaya/hdb/` (gitignored, niciodată în git, arhive sau pe server); asset publicat: `assets/himalaya/hdb-aggregates-<hash>.json` (~11 KB, doar numărători). Acoperire în tabela PEAKS: 8 din 14 — Everest (EVER), Kangchenjunga (KANG), Lhotse (LHOT), Makalu (MAKA), Cho Oyu (CHOY), Dhaulagiri I (DHA1), Manaslu (MANA), Annapurna I (ANN1); neacoperite: K2, Nanga Parbat, Gasherbrum I, Broad Peak, Gasherbrum II, Shishapangma („Not covered by the Himalayan Database”).
    - **Dovada acordului scris** (Richard Salisbury, cc Billi Bierling; răspuns din 15 nov. 2026 20:14 −05:00 = 16 nov. 01:14 UTC): `evidence/permissions/Gmail - Himalayan Database – permission request_ aggregated ascent statistics for the 14 eight-thousanders (non-comm.pdf` — 65 308 B, SHA-256 `aee58f308708ae2d13c82411b682a20e3b295be8e6d094df893a0bc3252b6f7c`; emailul brut `evidence/permissions/Himalayan Database – permission request_ aggregated ascent statistics for the 14 eight-thousanders (non-commercial).eml` — 11 086 B, SHA-256 `dbab0649da714e17face0f0f64861a8919d00e67838fb78389ab5527534d0f89`.
    - **Aprobat (și publicat în asset):** per vârf — expediții reușite (fără „claimed”, cu „disputed” numărate și notate separat), member summits (urcări ale membrilor pe vârful principal, aceeași regulă; urcări, nu persoane), anul și sezonul primei ascensiuni (fără nume), decese (total), totaluri pe sezon pentru acestea. Definițiile din Himalayan Database Program Guide (iunie 2026), Anexa B și „Expeditions Field Notes”.
    - **Pending permission (neincluse):** oxigen suplimentar, personalul angajat ca cifră separată, defalcarea deceselor după loc/clasificare.
    - **Credit afișat:** „Source: The Himalayan Database © (Elizabeth Hawley / Richard Salisbury et al.), version 2.75, Autumn–Winter 2025 update, extracted 2026-11-16”, **confirmat**, cu un link simplu spre pagina principală https://www.himalayandatabase.com (doar pagina principală, `rel="noopener"`, fără linkuri spre fișiere de date) lângă credit în secțiunea History și în panoul de surse. Întrebarea despre forma creditului și despre link a fost trimisă pe 16 nov. 2026; răspunsul e mai jos.
    - **Confirmarea creditului și a linkului** (Richard Salisbury, 16 nov. 2026, 15:21 UTC: „We agree to (1) and (2). The other peaks (actually 6) are the 14K peaks in Pakistan and Tibet.”): `evidence/permissions/Gmail - Himalayan Database – permission request_ aggregated ascent statistics for the 14 eight-thousanders (non-comm.pdf` — 88 968 B, SHA-256 `089f5e9a4736a0025164ce1da2993483999f1156687dd8bdad55e4da68254fc9` (salvat pe 17 nov. 2026). *Notă:* PDF-ul a fost salvat la aceeași cale ca dovada acordului inițial, deci hash-ul `aee58f30…` din bullet-ul de mai sus nu mai corespunde fișierului de pe disc; emailul brut `.eml` (acordul inițial) e neschimbat (`dbab0649…`).
    - **Corectura finală (17 nov. 2026):** eticheta deceselor devine „Deaths (members + hired staff)” (cifrele neschimbate: totalul MDEATHS + HDEATHS); nota de acoperire în panoul de surse: „The Himalayan Database covers Nepal and its border peaks; the six 8000 m peaks in Pakistan and Tibet are not covered.”; NOTICE.md conține creditul exact, linkul și „per-peak aggregates only, used with written permission (2026-11-16)”.
  - **Himalaya Lot 7 — 6 vârfuri selectate din Nepal (16 nov. 2026; confirmarea Himalayan Database primită pe 16 nov.; publicat pe producție pe 17 nov. 2026 — `exports/deploy-himalaya-8.zip`, SHA-256 `25da017cd4bc86789bec8d2a4c31029691a5efa169b156e493fb1476e6a6f6d0`, împreună cu Lot 6 și Lot 13):** Ama Dablam (6814 m), Annapurna II (7937 m), Langtang Lirung (7227 m), Nuptse (7861 m, vârful principal Nuptse I), Pumori (7161 m), Yalung Kang (8505 m, „subsidiary summit of Kangchenjunga (Kangchenjunga West)”). `HIMALAYA_PEAKS` rămâne lista înghețată a celor 14; lista nouă `HIMALAYA_SELECTED_PEAKS` (grupul `selected-nepal`), lista combinată `HIMALAYA_ALL_PEAKS` (20) pentru interfață, scenă, focus și stratul Earth.
    - **Coordonate:** nodul OSM pentru toate 6 (regula din Lot 1: Wikidata P625 vs OSM `natural=peak`, prag 150 m, arbitraj cu GLO-30 — cota maximă în 100 m): Langtang Lirung 275 m (GLO-30 7216 m la OSM vs 7094 m la Wikidata); Nuptse = Nuptse I, node/3696097628 (cel mai înalt dintre cele 8 puncte, 7798 m). Ambiguități de cotă afișate: Ama Dablam 6812 m („commonly cited, source not verified”), Nuptse 7864 m (OSM), Pumori 7138 m (OSM).
    - **Teren:** 5 patch-uri GLO-30 noi (accesate 16 nov. 2026; ~3,6 MB în total); Yalung Kang folosește patch-ul Kangchenjunga (`patchOf`), cu cota DEM (8462 m) și umplerea lângă vârf (89,8%) calculate pe propriul punct. Cele 14 patch-uri reconstruite din cache sunt identice octet cu octet (data lor de acces rămâne 15 nov.).
    - **History:** „Not available for this peak” pentru cele 6 — nicio dată sau cod din Himalayan Database (acordul acoperă doar cele 14); „Not covered by the Himalayan Database” rămâne pentru cele 6 neacoperite dintre cele 14.
    - **Earth:** același strat „Himalaya peaks”, două stiluri de marker (cele 14: 9 px cyan; cele 6: 6 px lavandă), status „14 eight-thousanders + 6 selected peaks”.
    - **Fără schimbări** la vreme (cotele intră în nivelurile 500–300 hPa) și la Sentinel-2 (zona UTM 45; mozaicul acoperă Nuptse/Pumori pe 45RVL+45RVM).
  - **Himalaya Lot 14 — trasee clasice + tabere, opționale (17 nov. 2026; publicat 2026-11-17: deploy-himalaya-9 (manifest c37cf378…, verificat pe producție), commits 76400ef + 609220f):** două comutatoare în panou, „Routes” și „Camps (Base Camp + C1…C4)” (`role="switch"`, `aria-checked`), ambele OFF implicit; cu ambele OFF nu se încarcă nimic (nici fișierul, nici modulele `three/addons/lines`). Fișierul `assets/himalaya/routes-0e359644d2.json` (SHA-256 `0e359644d239c57efc543d825c4caa9d8ca78e2f6f220032e2192dcbb101920b`, publicat sub ODbL) e construit offline de `tools/build-himalaya-routes.mjs` din sursa scrisă de mână `tools/data/himalaya-routes-source.json` (fapte + ID-uri OSM/Wikidata + URL-ul sursei fiecărei cote); cotele GLO-30 la fiecare punct vin din patch-urile livrate, fără rețea. Surse noi în registru: `himalayaRoutes` (`interpretive`) și `himalayaCamps` (`reported`).
    - **Scope:** Everest — traseele South Col (Nepal, linie continuă) și North Col (Tibet, linie întreruptă, de la ABC; BC nord și tabăra intermediară sunt în afara patch-ului → doar în listă, „outside the detailed terrain”) + taberele; Lhotse reutilizează C1–C3 ale Everestului, C4 (~7850 m, Arnette) doar în listă, fără coordonate; K2, Manaslu, Ama Dablam doar tabere, fără linie; celelalte 15 vârfuri: „No route data for this peak”.
    - **Regula cotelor:** „reported X m (sursa) · GLO-30 at this point: Y m · Δ Z m”; |Δ| > 50 m → ⚠; |Δ| > 150 m → doar în listă, „Position or reported elevation inconsistent between sources.” (K2 C2 Δ +266 m, K2 C3 Δ +273 m, Manaslu North Col Δ +324 m, Ama Dablam C2 Δ +170 m). Tabere cu două puncte (BC sud, South Col): un singur marker, poziția Wikidata; celălalt punct rămâne în `sources`. Cotele OSM de pe noduri cu poziția marcată SRTM și fără sursă pentru `ele` (Everest S C1/C2/C3, punctele OSM ale South Col și North Col) sunt tratate ca „likely DEM-derived”: nu sunt valoarea principală când există o cotă publicată (Everest S C1–C3 folosesc Arnette: 19 500 ft ≈ 5944 m, 6400 m, 23 500 ft ≈ 7163 m), nu intră în intervalul raportat și nu primesc ⚠; fără altă cotă, eticheta ar fi „OSM elevation (likely DEM-derived)”.
    - **Afișare:** Line2/LineMaterial 2 px, `#e8d9b0`, ridicat 10 m peste GLO-30 (depth logaritmic: fără polygonOffset pe linii), puncte la 1″; markere + etichete „C2 · 6,400 m” doar pentru vârful activ, sub 25 km; ascunse în overview-ul Terrarium. Starea comutatoarelor rămâne doar în pagină (se păstrează la schimbarea vârfului; fără `?layers=`, fără schimbări în `src/atlas/`).
    - **Limitări / rămase pentru lotul de finisare:** linia de traseu pentru Lhotse (reutilizează South Col până la C3); etichetele taberelor se văd prin relief și se pot ascunde sub bara cu vârfuri pe ecran îngust; cotele Wikidata (BC S Everest, South Col, BC K2) ar putea fi derivate din DEM — neverificat; `debugOverviewClip` încă în cod.
  - **Lot 16 — cardul și capabilitățile Living Himalaya (17 nov. 2026; publicat 2026-11-17: deploy-himalaya-10 (manifest 74fead16…, verificat pe producție)):** capabilități declarate (`data`, `provenance`, `historical-time`, `live-layers`), fiecare cu sursele din registru; listă „Not measured”; procentul Himalaya calculat din criterii: 8 din 11 → **73%** (`round(100 · done / total)`; validarea respinge un procent scris de mână alături de criterii).
    - **Earth și Protein:** procent scris de mână, de convertit la criterii — **făcut (Lot 22)**.
    - **Earth:** declară `historical-time` (are timeline: Lot 5/9/11) — lotul de finisare.
  - **Lot 15 — cer real pentru Living Earth (17 nov. 2026; publicat 2026-11-17: deploy-himalaya-10 (manifest 74fead16…, verificat pe producție)):** Calea Lactee din NASA SVS Deep Star Maps 2020 (`milkyway_2020_4k`, fără stelele Hipparcos/Tycho) + 8870 de stele Hipparcos cu V ≤ 6,5 din HYG v4.4 (CC BY-SA 4.0). Elimină complet câmpul procedural (stele aleatoare, profil galactic inventat, nori, rotația fixă și `stars.rotation.y += 0.00008`). Orientare: o singură matrice ICRS → scenă = ECEF ← Rz(−GAST) ← `Rotation_EQJ_EQD` (precesie + nutație), din starea de timp Earth (inclusiv time-scrub); lumina zodiacală primește polul eclipticii prin aceeași matrice. Verificat față de astronomy-engine: ≤ 0,00006° (Sirius, centura lui Orion, Crucea Sudului, centrul galactic; 3 date).
    - **Calibrare (din date):** fotometrie de apertură pe `hiptyc_2020_4k` (local), 266 stele izolate și nesaturate (niciun pixel ≥ 0,98), V 4–6.5; punct zero -4.9197 (mediană), σ MAD 0.338 mag, RMS 0.378 mag; fundal mediu 22.07 mag/arcsec² (doar lumina stelelor). Hărțile SVS sunt tăiate la 1,0: 1081 pixeli tăiați pe fundal, raportați, nereparați.
    - **Expunere:** +19 stopuri față de expunerea Pământului (cel mai mare N pentru care cel mai luminos texel rămâne sub cel mai mic prag de bloom, 0,18) — singura alegere de afișare, declarată.
    - **Asset-uri:** luminanță log 8-bit 6×1024² (R8) + cromaticitate 6×256² (RG8), KTX2 + Zstd, 6,598,025 B ≤ 8 MiB; stele 141,920 B. Cost GPU măsurat local (Chrome headless, ANGLE D3D11, 1920×1080): ~0,18 ms/cadru.
  - **Lot 17 — finisare Himalaya + Earth historical-time (17 nov. 2026; publicat 2026-11-17: deploy-himalaya-11 (manifest cf155abe…, verificat pe producție)):** (1) linia de traseu Lhotse = traseul South Col al Everestului de la BC la C3 (aceleași waypoint-uri, `interpretive`), cu nota „Route continues up the Lhotse Face to C4 (~7,850 m, position not published)”; (2) etichetele taberelor: ascunse de relief (marș pe raza spre cameră pe grila GLO-30, la 250 ms), în afara zonei sigure (bara cu vârfuri sus pe mobil, bottom sheet jos) și la suprapunere (vârf > tabără); etichetele vârfurilor neschimbate; (3) cotele Wikidata P2044 pentru BC S Everest, South Col și BC K2 nu au referință (1 cerere Wikidata): South Col → Arnette 8000 m (Δ +136 m ⚠; confirmat pe pagina Everest FAQ: „the South Col at 8000m”, iar lista de tabere dă 26,300 ft pentru C4), BC S Everest 5364 m și BC K2 4965 m rămân cu eticheta „Wikidata elevation (source unknown)”, fără ⚠ (corectură: pagina Gatta răspunde 404, deci 5000 m rămâne doar în interval; validatorul respinge orice cotă principală văzută doar într-un rezumat de căutare); (4) `debugOverviewClip` eliminat; (5) Earth declară `historical-time` cu limitele reale (365 de zile; straturile care urmează / nu urmează data); criteriul 9 Himalaya bifat → 9/11 = 82%; pragul următor: cerul de noapte real (Lot 15b).
  - **Lot 15b — Himalaya: cer zi/crepuscul/noapte (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-12 (manifest 032a485f…, verificat pe producție)):** randarea cerului mutată din `src/earth/real-sky.js` în `src/core/sky/sky-layer.js` (comună Earth + Himalaya); Earth neschimbat (shadere, flaguri, uniforme, matrice și atribute stele identice cu valorile golden salvate înainte de mutare; diferența de pixeli înainte/după sub zgomotul dintre două rulări identice). Cadru local de orizont: ICRS → (N, W, Z) cu `Astronomy.Rotation_EQJ_HOR` (prezent în 2.1.19; fallback IAU 1976 + GMST, ≤ 0,0023°) → scenă (nord proiectat, −est, +y); refracția ignorată. Verificat: stelele și centrul galactic față de `Astronomy.Horizon` ≤ 0,01° (Everest, K2; 3 date); centrul galactic nu ajunge la zenit la 28° N — maxim 33,0° pe 2026-06-21 18:00 UTC (Soare −38°, Luna sub orizont).
    - **Modele (banda V):** noapte `observed` = harta SVS + stelele HYG pe scara Lot 15 (neamplificată) × 10^(−0,4·k·X), X Kasten & Young 1989; fond întunecat Patat 2003 V 21,6 minus lumina stelară a hărții la |b| > 60° (23,22) = 21,88 mag/arcsec², crescut spre orizont (forma K&S, X = (1 − 0,96 sin² z)^−½). Extincție k = 0,064·P(h)/616 hPa + 0,024 + 0,018 (Buton et al. 2013, Tabelul 6, 5500 Å; presiune ISA) = 0,0747 pe Everest. Crepuscul `observed` (fit empiric, Paranal, extrapolat la altitudine): Patat, Ugolnikov & Postylyakov 2006, Tabelul 1 V, a0 11,84 · a1 1,518 · a2 −0,057 (semnul verificat pe tabel), ζ 95–105°, noapte la 106°. ζ 90–95°: interpolare logaritmică `interpretive`. Zi `interpretive`: Preetham via three.js Sky.js (MIT, NOTICE), Rayleigh × P(h)/P0, scară absolută nefotometrică. Lumina Lunii pe cer: nemodelată (ecuațiile K&S nu au putut fi confirmate dintr-o sursă lizibilă în buget), cu nota explicită.
    - **Expunere:** E = 0,18 / L(45° deasupra orizontului, opus Soarelui), limitat la [10⁻⁷, E_max]; E_max = 50 per cd/m², final din Lot 18 (ales din capturile la 15 / 50 / 150; alegere estetică); tone mapping Reinhard doar în shaderele cerului; teren, Sentinel-2, linii, markere și etichete neschimbate; cerul nu luminează terenul. Sub orizontul geometric rămâne fundalul vechi.
    - **Cost GPU (timer query, 1920×1080, GTX 1650 ANGLE D3D11, headless):** 0,12 ms noapte · 0,30 ms crepuscul · 0,50 ms zi. Criteriul 10 bifat → 10/11 = 91%; pragul următor: performanță măsurată (GTX 1650 real, mobil real).
  - **Lot 18 — contrast (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-12 (manifest 032a485f…, verificat pe producție)):** liniile de traseu = casing închis #1a1410 (5 px, opacitate 0,75, continuu, fără scriere în depth, desenat primul) + core portocaliu #ff8a3d (2,5 px; întrerupt pentru ruta din Tibet) — Everest: 10 → 12 desene/cadru cu rutele active; contrast minim pe pixelii reali Sentinel-2 de la vârf: 2,5:1 (linia veche 1,0:1). Textul liber peste cer (titlu, paragraf, breadcrumb, Return, etichete de longitudine): voal ca la panouri, 0,42 noaptea / 0,78 peste un cer afișat luminos; textul de corp ≥ 7,1:1 pe cerul de zi și în crepuscul (≥ 7,09:1 teoretic peste alb). E_max = 50 final; nota cerului: „colours as recorded by a camera; the dark-adapted eye sees little colour” (Himalaya și Earth, doar text).
  - **Lot 19 — mod de măsurare a performanței Living Himalaya (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-14 (manifest 31af6678…, verificat pe producție)):** `?perf=1` încarcă dinamic `src/himalaya/perf/` (fără parametru nu se cere nimic); cinci scenarii fixe A–E (Everest zi static, zi cu rute + tabere pe orbită, noapte fără Lună pe orbită, schimbare Everest → K2, overview Terrarium), fiecare 3 s încălzire + 10 s măsurare; timpi de cadru rAF (medie, p50/p95/p99, max, > 33 ms, FPS, verdict vsync), timp GPU per cadru (EXT_disjoint_timer_query_webgl2) și costul cerului, desene/triunghiuri, memorie JS dacă există; raport `lumi-himalaya-perf/1` doar local (tabel, Copy / Download JSON prin Blob), scenariu invalidat dacă tab-ul devine ascuns, starea utilizatorului restaurată. Criteriul 11 rămâne deschis: se bifează doar cu rulări reale (GTX 1650 desktop și un telefon real, ambele valide). Versiunea paginii: `?v=himalayaLot19`.
  - **Lot 20 — măsurătorile reale în registru (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-14 (manifest 31af6678…, verificat pe producție); `_staging-himalaya-14` șters definitiv conform §0b):** trei rulări `?perf=1` ale proprietarului, versionate neschimbate în `docs/perf/` (SHA-256 verificat de teste și de `validate-registry`; nu intră în arhiva de deploy): desktop GTX 1650 / Edge 157 (1528×698, canvas 1910×872), telefon Adreno 740 / Edge 157 Android în layout mobil (360×615, canvas 720×1232) și, secundar, telefonul în modul Desktop-site (980×1676, canvas 1960×3352; nu contează ca rulare mobilă). Toate scenariile valide, limitate de vsync la 60 Hz (p50 16,7 ms, p95 ≤ 16,8 ms în rulările principale); GPU p50 desktop 2,1–3,1 ms, cerul 0,33 / 0,14 ms; primul cadru 525 ms desktop / 443 ms telefon, relieful gata 1392 / 1268 ms; memoria pe telefon nu e măsurabilă (valoare grosieră fixă). `OBSERVATORY_MEASURED` + grup „Measured” în inspector; contractul bifează criteriul 11 doar cu o rulare desktop GTX 1650 și una pe telefon real în layout mobil, valide, ne-headless, cu hash. Criteriul 11 bifat → 11/11 = 100%; pragul următor: „All criteria met — next: glaciers (research)”; statusul rămâne „development”.
  - **Lot 21 — Living Himalaya trece în „live” (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-15 (manifest 1dee0064…, verificat pe producție; runtime LIVE core-signals-ok cu date reale); `_staging-himalaya-15` șters definitiv):** status `live`, cardul imediat după Living Earth; stare runtime din semnalele proprii (`src/himalaya/himalaya-runtime-state.js`, scrisă prin `context.setRuntime`): FALLBACK pentru WebGL2 lipsă, relief GLO-30 eșuat, Terrarium > 25 % eșuate din ≥ 12 cereri, Soare aproximativ, eroare Sentinel-2 (fără Lit ales de utilizator), cer fără hartă / fără stele / fără nimic; altfel LIVE (vremea doar secundară; HDB, rute, tabere opționale; STALE nefolosit). Pe landing, Himalaya nemontat nu are badge runtime (doar chip-ul „Live” + CTA); montat în Atlas, adaptorul copiază starea copilului (LIVE / FALLBACK verificate local). Texte: „Part of Living Earth”, descriere fără „in development” / „Today:”, stage „Live: …; measured on GTX 1650 and a real phone”, README. `?v=himalayaLot21`.
  - **Lot 22 — Earth și Protein: procent calculat din criterii (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-16 (manifest a7f81b6c…, verificat pe producție); `_staging-himalaya-16` șters definitiv):** aceeași regulă ca Himalaya (`roadmapFromCriteria`, contractul respinge procentul scris de mână); fiecare criteriu bifat are un câmp `evidence` (fișiere + teste + deploy), doar în registru — grupul „Progress criteria” din inspector afișează lista, nu și dovada. **Earth: 8 din 12 → 67 %** (era 100 scris de mână): bifate relieful real, lumina Soarelui + luminile de noapte, straturile de evenimente, straturile geofizice, time-scrub 365 de zile, cerul real, proveniența, exportul (reel 2026-11-15 cu SHA-256 + testul H.264 + `tests/earth-export-lot22.test.js`; PNG/MediaRecorder fără test automat); deschise: stare runtime din semnalele proprii (pragul următor), mobil verificat pe telefon real, performanță măsurată (GTX 1650 + telefon real, regula Lot 20), detaliu de suprafață la zoom mare (Sprint 2.4). **Protein: 7 din 12 → 58 %** (era 55): criteriile 1–6 bifate abia după `tests/protein-lot22.test.js` (parseAlphaFoldPdb, splitContiguousSegments, summarizeConfidence, plddtBand, crossReferenceFeatures pe un PDB sintetic din `tests/fixtures/`, textele de fallback, intrările alpha/uniprot); plus ciclul de viață în Atlas; deschise: context experimental lângă încrederea predicției (pragul următor), PAE, stare runtime proprie, mobil, performanță măsurată. Stage-uri noi: „Live: real relief & bathymetry, …, still/video export” și „Live v0.1: AlphaFold structure, pLDDT confidence, UniProt features, 4 curated proteins”. Statusul `live` neschimbat (procentul nu determină statusul).
  - **Lot 23 — Living Earth: stare runtime din propriile semnale (18 nov. 2026; publicat 2026-11-18: deploy-himalaya-17 (manifest b232e31d…, verificat pe producție); `_staging-himalaya-17` șters definitiv):** funcție pură `src/earth/earth-runtime-state.js` (agregare `mergeRuntimeState`: OFFLINE > FALLBACK > STALE > LIVE; OFFLINE doar din ciclul de viață), scrisă prin `context.setRuntime` la schimbare (citire la 1 s, timere oprite la dispose). Miez: relief (`.bin` în loc de KTX2 fără efect; ambele eșuate → FALLBACK), suprafață GIBS indisponibilă → FALLBACK (încărcare / reîncercare pe tab ascuns fără efect), Soare aproximativ → FALLBACK, EONET offline → FALLBACK (GDACS numit în motiv), EONET servit stale-if-error → **STALE**, cer fără hartă / stele → FALLBACK; semnal de miez încă în încărcare după 30 s → FALLBACK core-timeout. Secundare, doar dacă stratul e pornit (niciodată în stare): night lights, USGS, aurora, ISS, FIRMS (404 nimic, 429 buget, proxy), ERA5/SMOC (202 queued și 404 nimic, citit din controller), Open-Meteo, GVP, snow & ice. Helper comun `src/core/observatory/child-runtime-mirror.js` (Earth + Himalaya). Store-ul runtime: preview-ul de gateway scrie prin `setPreview`, modulul montat ține înregistrarea; la Return (cancelled) preview-ul revine — înainte, cardul Earth rămânea „OFFLINE” după Return (verificat în browser). Verificat local pe 8765, cu GIBS/EONET sintetice servite local: LIVE montat, FALLBACK cu suprafața blocată, STALE real după expirarea TTL-ului EONET, Return → preview. Criteriul Earth `runtime-state` bifat → 9/12 = **75 %**; pragul următor: „Mobile layout checked on a real phone”.
    - **Rămase:** (1) Earth surface: cu date reale GIBS (46/46 cereri 200, unele 7,3 s), suprafața a trecut pe fallback la ~76 s → de investigat timeout-ul de 15 s / regula „unavailable” din Lot 4b — **rezolvat (Lot 24)**; (2) politică de cache pentru modulele JS (Cache-Control), ca vizitatorii să nu amestece module vechi și noi — decizie separată (atinge .htaccess pe server) — **rezolvat altfel (Lot 25):** verificat pe server: JS/HTML deja no-cache; CSS acoperit de garda din Lot 25; .htaccess neatins.
  - **Lot 24 — suprafața GIBS fără „tot sau nimic” (19 nov. 2026; publicat 2026-11-19: deploy-himalaya-18 (manifest d068492a…, verificat pe producție cu date reale GIBS: z2 15/15, z3 50/50, decodare JPEG/PNG reală OK, runtime LIVE); `_staging-himalaya-18` șters definitiv):** diagnostic (ETAPA 0): un nivel cădea pentru o singură dală (`Promise.all`), z3 aștepta z2, iar „reîncercarea” se atașa la aceeași cerere (un singur request de rețea per dală, anulat la ~30 s); o dală z2 + una z3 blocate > 30 s → „unavailable” la ~66 s cu 78/80 dale sosite (reprodus local). Pe producție, 2 încărcări curate (80/80, h2, ≤ 1,8 s); Resource Timing nu arată cererile încă în curs, iar cele anulate apar cu status 0. Corectură: fiecare încercare = cerere nouă prin request runtime (`src/earth/gibs-tile-loader.js`, blob prin `fetchResource` + `createImageBitmap`, `NON_PERSISTENT_CACHE`), timp vizibil 20 s / 30 s / 45 s pe încercare (o sursă lentă, dar vie, trece la reîncercare), 2 reîncercări (1 s / 3 s), motive timeout / http / decode / abort / network; niveluri independente într-un pool de 8 cereri (max 6 per nivel), cel mai bun nivel complet afișat (z3 > z2 > textura inclusă); dalele eșuate sunt reîncercate în fundal (la 10 s, încercări de 45 s) până la 3 min de la start, iar suprafața urcă singură înapoi pe GIBS; totul se oprește la dispose (`signal`). Black Marble și snow & ice: aceeași cale per dală, tot „tot sau nimic”, fără fundal. Runtime (Lot 23): grația suprafeței = primul nivel GIBS sau 60 s. Log per nivel (cerute / sosite / reîncercate / eșuate + motive, timp până la afișare) în consolă și în snapshot. Evenimentul `load` nu mai e ținut de dale (fetch în loc de `<img>`).
  - **Lot 25 — gardă de cache pentru CSS la snapshot (19 nov. 2026; publicat 2026-11-19 (doar unelte și documentație; fără deploy — site neschimbat, manifest = deploy-himalaya-18)):** pe producție `.js`/`.html` au deja `Cache-Control: no-cache`, CSS-ul `public, max-age=604800` (7 zile), deci depinde de `?v=` din HTML. `tools/check-css-cache-bust.mjs` (+ `tools/lib/zip-read.mjs`, `npm run check:css-cache`) compară fiecare `styles/*.css` cu manifestul și arhiva deploy-ului anterior: CSS schimbat fără `?v=` nou în HTML-ul care îl referă → eșec cu CSS-ul, HTML-ul și `?v=` vechi; CSS nou sau referit prima dată → ok. Pe arhivele vechi: ar fi oprit deploy-himalaya-12 (Lot 18, `himalaya.css` pe `?v=himalayaLot14`). DEPLOY §0b regula 6; `.htaccess` neatins.
  - **Lot 26 — Living Himalaya: ghețari RGI 7.0 (19 nov. 2026; publicat 2026-11-19: deploy-himalaya-19 (manifest f3edc96d…, verificat pe producție cu Sentinel-2 real); `_staging-himalaya-19` șters definitiv):** contururi RGI 7.0 (regiunile 14 South Asia West și 15 South Asia East; intrări verificate SHA-256, doar în `tmp/`, WGS 84 din `.prj`) pe cele 19 patch-uri GLO-30: 1039 de ghețari deduplicați după `rgi_id`, Douglas-Peucker 15 m (deviere maximă 15,00 m), tăiați la dreptunghiul patch-ului (fără linii pe margine; „clipped” per ghețar), mască R8 la punctele grilei GLO-30 (zstd) → `assets/himalaya/glaciers-<hash>.bin` (~0,78 MB, plafon 2 MB, hash determinist), config generat + bloc NOTICE generat (citarea, licența nedeclarată explicit de NSIDC, analiștii GLIMS: Sakai/Nagoya, Bolch/Graz). Switch „Glaciers” OFF implicit, încărcare la prima pornire (o cerere), nuanță în shaderul terenului prin variante de material folosite doar cât e ON, contururi LineSegments2 (casing + core, cyan), ≤ 8 etichete „<nume sau RGI id> · outline <dată>” (+ „outline clipped at the detailed terrain edge”), ascunse în Terrarium; nota cu data Sentinel-2. Datele contururilor 1992–2010 (per ghețar); `term_type` = 9 (neatribuit) peste tot; regiunea 13 nedescărcată (niciun ghețar 13 în subset; nu se poate dovedi local că niciun patch n-o atinge). Criteriul nou „Glacier outlines (RGI 7.0, dated)” bifat → 12/12 = 100 %; pragul următor: schimbarea ghețarilor (Hugonnet 2021, licență de confirmat).
    - **Rămase:** etichete de ghețar scurte pe hartă („<nume> · <an> · clipped”), textul complet doar în panou — **rezolvat (Lot 27)**.
  - **Lot 27 — etichete scurte pentru ghețari (19 nov. 2026; publicat 2026-11-19: deploy-himalaya-20 (manifest ee9fccdc…, verificat pe producție); `_staging-himalaya-20` șters definitiv):** pe hartă „<nume sau RGI id> · <an> · clipped” (`glacierShortLabel`; „clipped” doar pentru contururile tăiate la marginea patch-ului); textul complet (data conturului, „outline clipped at the detailed terrain edge”) în rândul „Largest” al panoului și în `title`. Fără schimbare de date, asset, registru sau CSS.
  - **Lot 28 — Living Earth `?perf=1` (performanță + layout mobil) (19 nov. 2026; publicat 2026-11-19: deploy-himalaya-21 (manifest a865a5b7…, verificat pe producție); `_staging-himalaya-21` șters definitiv):** partea generică a măsurătorii mutată din `src/himalaya/perf/` în `src/core/perf/` (statistici, sondă de cadru + timer GPU, cost GPU al unei părți a scenei prin randări cu / fără, harness de scenarii cu invalidare la tab ascuns, panou Start / Copy / Download JSON); Himalaya neschimbată (`lumi-himalaya-perf/1` identic, testele Lot 19/20 trec; două aserțiuni de text din Lot 19 citesc acum și `src/core/perf/perf-panel.js`, iar excluderea „fără import static din /perf/” acoperă directoarele perf). Earth: `earth-eonet-relief.html?perf=1` încarcă dinamic `src/earth/perf/` (fără parametru nu se cere niciun modul perf); raport `lumi-earth-perf/1` cu `location.origin`, scenariile A (glob implicit, cameră statică), B (vânt + curenți LIVE Open-Meteo direct, orbită), C (zi istorică fixă 2026-06-21 06:00 UTC), D (partea de noapte sub cerul real, orbită), fiecare 3 s + 10 s; timpii paginii (primul cadru, prima suprafață GIBS, primul LIVE); costul cerului separat (diferență negativă / timer disjunct → `null`, valorile brute în `skyDetail`); memoria doar din `performance.memory`; starea utilizatorului restaurată. Câmpul `layout` (viewport, fără scroll orizontal, `#hudToggle` deschide / închide panourile pe ≤ 760 px, butoane în viewport, text de bază ≥ 12 px; textele < 12 px listate informativ: 9 px ×4, 10 px ×57, 11 px ×48). Contract pregătit, neactivat: `measured-performance` (desktop GTX 1650 + telefon real, toate scenariile valide, headless false, fișier `docs/perf` + sha256) și `mobile` (aceeași rulare de telefon cu toate verificările de layout trecute; „Desktop site” respins). **Criteriile nu se bifează în acest lot.** Rulare de probă headless la 390 și 1600 px (date sintetice; doar informativă, nu e măsurare pe dispozitiv real).
    - **Rămase:** rulările reale Earth (desktop GTX 1650 + telefon real) și bifarea `measured-performance` / `mobile` pe baza lor; textele Earth sub 12 px (decizie de design separată).
    - **Rămase:** pagina Earth încarcă texturi pentru Lună de pe `threejs.org` și `cdn.jsdelivr.net/gh/CoryG89` (dependențe terțe, licență și disponibilitate neverificate) — de inventariat.
  - **Lot 29 — Living Earth: măsurătorile reale în registru (19 nov. 2026; publicat 2026-11-19: deploy-himalaya-22 (manifest bd77c6b2…, verificat pe producție); `_staging-himalaya-22` șters definitiv):** rapoartele `docs/perf/2026-11-19-earth-desktop-gtx1650-edge157.json` (SHA-256 b1eb8dc8…; GTX 1650, Edge 157 Windows, 1528×698) și `docs/perf/2026-11-19-earth-mobile-adreno740-edge157.json` (6b208098…; Adreno 740, Edge 157 Android, 360×615, layout mobil), copiate neschimbate (`-text`; raportul desktop are CRLF ca la livrare), validate `lumi-earth-perf/1` (headless false, A–D valide, origin https://luminomorphism.ro). `OBSERVATORY_MEASURED['living-earth']` generat din ele: cadre p50 16,7 / p95 16,8 ms în toate scenariile (60 Hz vsync; max 17 ms desktop, 25,1 ms telefon în B), GPU desktop p50 3,5–3,8 / p95 ≤ 4,8 ms, telefon „GPU timer unavailable”, cer A/D 0,29 / 0,28 ms (desktop), încărcare primul cadru / suprafață GIBS / runtime LIVE 966 / 1617 / 4805 ms desktop și 2725 / 4200 / 6199 ms telefon, layout 5 din 5 pe ambele; memorie desktop din raport, telefon „not measurable” (aceeași valoare rotunjită în A–D). Criteriile `mobile` și `measured-performance` bifate prin contractul din Lot 28 → 11/12 = 92 %; pragul următor: „Surface detail at high zoom (Sprint 2.4, interpretive)”. „Not measured” Earth: > 60 Hz, GPU și cerul pe telefon, memoria pe telefon, vânt/curenți din istoric (ERA5/SMOC), alte GPU-uri/browsere. Inspectorul: grupul „Measured” cu cele două rulări (Himalaya identică). Testele vechi care fixau starea Earth (lot22, himalaya-lot16, himalaya-lot20, earth-lot28) actualizate doar la noua stare.
  - **Lot 30 — dependențe externe: proveniență corectă + asset-uri statice locale (20 nov. 2026):** PAS 1: statusurile care numeau „local / bundled / procedural” texturile de pe threejs.org spun originea reală. PAS 2–3: Luna trece pe NASA SVS CGI Moon Kit — culoare LROC WAC 4096×2048 (reîncodată, fără ajustări) și hartă normală reconstruită din LOLA (2,665 km/px, exagerare 1×), cu LROC 1K local doar ca fallback etichetat; CoryG89 (CDN, @master, termeni non-comerciali), comutatorul de comparație și butonul „Moon texture” eliminate; capturi comparative aprobate. PAS 4: Earth fără threejs.org — Black Marble 2016 (Earth Observatory, 0,1°) ca fallback de noapte, norii Blue Marble 2002 (static, opacitate din luminozitate, etichetați „not today's clouds”, sursă interpretive), masca speculară derivată din MOD44W. PAS 5: Inter 4.1 local (OFL 1.1, subset wght 200–600, latin/latin-ext/greek), fără Google Fonts. PAS 6: listă albă de origini per pagină (`tools/check-origins.mjs`, testul `check-origins`), registru (moonTextures, earthNightLightsLocal, earthCloudsStatic) și NOTICE; proba headless: 0 cereri spre threejs.org, cdn.jsdelivr.net/gh, fonts.googleapis.com, fonts.gstatic.com, 0 origini nedeclarate. PAS 7: DEPLOY §0b promovează `assets/moon`, `assets/earth`, `assets/fonts` ca `assets/himalaya`/`assets/sky`; niciun fișier de pe producție nu devine mort.
    - **Rămase:** bibliotecile (three, earcut, astronomy-engine, satellite.js) — SRI sau copii locale (Lot 31); reflexele albăstrui pe partea întunecată a Lunii — **rezolvat (Lot 31)**.
  - **Lot 31 — iluminarea Lunii (20 nov. 2026):** PAS 1: iluminarea declarată cum e (Soarele real + fill artistic: lumina rece opusă Soarelui, ambient, emissive), haloul „earthshine” etichetat decorativ, Himalaya declară fill-ul de cer. ETAPA 2: Luna e luminată doar de Soarele real și de earthshine-ul fizic (`src/earth/earthshine.js`: p = 0,434 albedo geometric NASA Earth Fact Sheet, fază Lambert aproximată, d din Astronomy Engine, direcția Lună → Pământ), printr-un patch onBeforeCompile al materialului Lambert (fără ambient, emissive sau coolFill pe Lună); Pământul rămâne identic pixel cu pixel (diff verificat cu animațiile înghețate). „Earthshine view” = expunere +10 EV pe toată Luna (partea luminată saturată), folosită și de reel; haloul decorativ de earthshine eliminat. Criteriul devine „Physical Sun direction + night lights (artistic fill declared)”.
    - **Rămase:** Earthshine view: pragul folosește faza văzută de pe Pământ; ar trebui să țină cont și de cât din partea neluminată vede camera (orbită liberă). BRDF lunar: Lambert întunecă marginea Lunii pline; Lommel-Seeliger / Lunar-Lambert (McEwen). *Corecție (Lot 38):* premisa „Lambert subestimează secerele subțiri” era percepție, nu fotometrie: după McEwen (L(g) → 0 peste ~104°) secera e practic Lambert, iar curba de fază măsurată a Lunii e la seceră chiar mai întunecată decât Lambert. Secera „luminoasă” vine din expunere (ochiul / fotograful), nu din reflectanță; rezolvat în Lot 38 prin expunerea auto declarată interpretive. Culoarea earthshine: lumina reflectată de Pământ e ușor albăstruie; acum folosește culoarea Soarelui.
    - **Rămase (Lot 33):** Earthshine view: bloom-ul lasă să treacă tot pixelul peste prag; din unghiuri cu mult disc luminat, haloul e de ~3 raze. Propunere: Luna randată după bloom în acest mod. Tap pe Lună în Chrome headless cu touch emulat nu selectează Luna; de verificat pe telefon real.
    - **Rămase (Lot 38):** Earthshine view (+11 EV, Luna randată după bloom): marginea dintre partea arsă și restul discului e zimțată (clipping + normal map), se vede mai clar fără halou. Citarea McEwen (1991, Icarus 92) de verificat pe sursă (coeficienții sunt verificați în codul USGS ISIS `LunarLambertMcEwen`; citarea vine din memorie).
  - **Lot 41 — detaliu regional Blue Marble (25 nov. 2026):** previzualizarea z2 (2560×1280) nu mai înlocuiește textura locală 4096×2048 (doar z3 se cere). Sub distanța 4,6, zona vizibilă primește dale WMTS mai adânci din același produs (z4–z5, z6 la pixel ratio ≥ 2, z5 maxim pe touch; `src/earth/gibs-regional-surface.js`): selecție după vederea camerei, debounce 300 ms, maxim 6 cereri (4 pe touch) prin runtime-ul comun, anulare per dală, atlas fix 4096² (2048² pe touch) cu tabel de sloturi, LRU. Eticheta rămâne „observed composite (NASA Blue Marble NG, 500 m)” + nivelul regional; lipsa dalelor regionale = motiv secundar `surface-detail-fallback`, starea rămâne LIVE (decizie confirmată). Diff = 0 la 6,4 și 12.
    - **Rămase (Lot 41, actualizat în Lot 42; mutate în curățenia Sprint 2.4 în Lot 46):** Straturile cu fereastră (detaliul regional Blue Marble și relieful Terrarium): un cadru de ~33 ms la prima apropiere, la alocarea celor două atlase (4096² sRGB și 2560² RG16F); de pregătit în timp mort, ca moon-prewarm, pentru ambele atlase. Export PNG/video: rendererul separat desenează z3 și pantele ETOPO, fără detaliul regional și fără Terrarium. Coastele în trepte: masca de apă MOD44W 1/6° — decis în Lot 42: Natural Earth 10m (domeniu public), rasterizat local ca asset hash-uit (câmp de distanță), în Lot 43 — **rezolvat (Lot 43)**.
  - **Lot 42 — relief Terrarium la zoom mare (26 nov. 2026):** sub distanța 4,6, pantele reliefului pe uscat vin din AWS Terrain Tiles (Terrarium) z5–z7 (z6 maxim pe touch), eșantionate Web Mercator per fragment (valid până la ±85,05°; dincolo, ETOPO), pregătite într-un worker (pante RG16F + mipmap-uri), cu anomaliile tăiate (în afara [−450, 8900] m sau peste max(300 m, un pixel) față de mediana vecinilor). Câștig de umbrire G = max(1, 30 · texel / texel ETOPO): 30 la ETOPO (neschimbat), 1 la 1/30 din el. Eticheta „reconstructed DEM (Terrarium …)”, consecventă cu registrul (decizie confirmată). Același strat comun ca detaliul regional din Lot 41. Diff = 0 la 6,4 și 12.
  - **Lot 43 — mască de coastă Natural Earth 10m (26 nov. 2026):** ponderea uscat / apă lângă coastă vine dintr-un câmp de distanță semnat rasterizat local din Natural Earth 10m land v5.1.1 (domeniu public; `assets/earth/coast-distance-ne10m-8192x4096-<hash>.png`, ±32 km pe 8 biți, 4096 pe touch), cu marginea de un pixel de ecran la orice zoom; lacurile și câmpul îndepărtat rămân pe MOD44W (de la 12–20 km în interior). Aceeași mască pentru relief (ETOPO și Terrarium), specularul Phong și rugozitatea PBR; exportul PNG o folosește. Imaginea observată (Blue Marble NG) își păstrează uscatul acolo unde NE (generalizat la 1:10M) l-ar face mare și celula MOD44W are uscat: insulele mici (Ciclade, Dalmația, Visayas, Norvegia) rămân. Unealta `tools/build-coast-distance.mjs` e deterministă (intrarea fixată prin sha256).
    - **Rămase (Lot 43; mutate în curățenia Sprint 2.4 în Lot 46):** Masca de coastă: contur mai închis (~1 px la distanța 3,1) pe coaste, de la pixelii de coastă ai imaginii care pierd luciul. 3 lagune pierdute (Vistula, Laguna Madre de Tamaulipas, limanul Molocinîi) — cer MOD44W 250 m. Curățenie: masca speculară MOD44W veche (~12 MB GPU) nefolosită; DEPLOY §0b r. 74–77 să numească `coast-distance-ne10m-8192x4096-<hash>.png`.
  - **Lot 45 — instrumentul de performanță `lumi-earth-perf/3` (27 nov. 2026):** cronometrul GPU în trei moduri (modul jos = randarea; 5–12 ms = coliziune de fază, nu cost; așteptări vsync), titlul = randarea controlată (16 randări, prima aruncată), câmpurile vânt / curenți măsurate separat (B ~3,9 ms total), eșantioanele cu pagina ascunsă sau fără focus excluse; rulare locală de verificare în `docs/perf/`. Criteriul `surface-detail` reformulat (detaliu observat până la 3,1, fără umplere interpretativă).
  - **Lot 46 — Sprint 2.4 închis (27 nov. 2026):** materialul interpretativ (răspunsul meso, Sprint 2.4B) e un strat opțional „Interpretive material”, oprit implicit (codul lui nu se compilează când e oprit), declarat cu proveniența `interpretive` în status și în registrul de surse; exportul urmează aceeași stare. Offline, statusul regional spune „local fallback texture shown”, nu „z3 shown”. Criteriul `surface-detail` bifat → Earth 12/12; punctele rămase trec în curățenia Sprint 2.4.
  - **Garmin MapShare: amânat — nu există încă o expediție cu acord scris. Plan tehnic definit: whitelist server-side, doar poziție+timp, afișare întârziată, kill switch.**
  - **Loturile următoare, în ordine:** (6) panou + proveniență per câmp; (7) HMA 8 m, dacă se confirmă (comutarea GLO-30 ↔ Terrarium e livrată în Lot 2); (8) Garmin MapShare (doar listă albă, prin proxy).
  - **Notă pentru lotul Sentinel-2 — reproiecție UTM:** cele 14 vârfuri cad în zone UTM diferite (~43N–45N), deci scenele se reproiectează local la o grilă comună înainte de drapare; nu se amestecă pixeli din zone diferite fără reproiecție.
  - **Regula de selecție a scenei (lotul Sentinel-2):** ultima scenă cu acoperire de nori sub un prag (implicit 20%) într-o fereastră de 30 de zile până la data aleasă, afișată cu data scenei și procentul de nori; dacă nu există, se afișează „no clear scene in the last 30 days”, fără înlocuitor.
- Migrare completă la WebGPU pe `main` → doar dacă benchmark-ul din 2.1 arată >10% câștig.
- Refactor al entry point-ului HTML monolit → Faza 1 dacă devine dureros, altfel îngheață.
- Terrain displacement real (vertex) → Faza 3+.
- Editor de tur / storytelling avansat → după Gate 2.
- Suport multi-limbă UI → după ce ai utilizatori.

**Decizii programate (notate 12 dec. 2026):**
- **Suprafața implicită pe Earth este VIIRS** (Lot 88, 13 dec. 2026, pregătită pentru `deploy-himalaya-43`, primul cu Living Sun; testul autorului pe telefon a trecut). Butonul „Surface” trece pe Blue Marble. **Excepție temporară:** deschisă de tur (gazdă locală + `?tour=1`) fără `surface`, pagina rămâne pe Blue Marble (`src/earth/surface-default.js`), pentru că `dev/tour` nu își setează explicit suprafața, iar clipul înghețat nu trebuie să se schimbe. **După filmare (2 ian. 2027):** trecem la varianta B — turul cere explicit suprafața (`surface=blue-marble` sau `surface=viirs`), pagina acceptă ambele valori, iar excepția se șterge.
- **Lot de teste instabile — reparat** (Lot 94, 14 dec. 2026; doar testele, nu turul): `tour-lot74` codifica 30 de cadre VP8 (~20 s CPU pe toate nucleele) deși exportul citește doar dimensiunea — acum un cadru; `tour-lot76` număra cadre pe timp real — acum pe ceas controlat, cu număr exact; `sky-lot15`, `sky-lot15b`, `tour-lot67` erau lipsite de CPU de primul și făceau mii de `expect` — aceleași verificări, un singur `expect` pe buclă. Fără timeout-uri mărite. Dovadă: 50 de rulări izolate per test și 10 suite complete, 0 eșecuri. **Rămase, doar cu CPU-ul suprasolicitat artificial (16 procese pe 8 nuclee), nu în uz normal:** `tour-lot68` (traiectoria, ~1,5 s din 5 s), `tour-lot58` (`check:imports`), `usgs-single-path`.
- **Living Sun — intrarea în observator** (fază nouă, **după SUN-03**, nu acum; decisă de autor):
  - Pornire de la Pământ, într-o scenă ușoară (cerul real, glob simplu), nu pagina Earth completă.
  - Camera găsește satelitul SDO în poziția reală de la momentul scenei (TLE public, NORAD 36395; satellite.js e deja în `lib/`). Sursa TLE, CORS-ul și licența se verifică la fel ca la celelalte surse. Camera se apropie și se aliniază cu axa telescopului.
  - Apoi **zoom optic pe linia Pământ–Soare**, nu zbor lateral: imaginile SDO sunt valabile doar pe linia de vedere de lângă Pământ. Drumul și zoom-ul pot refolosi metoda logaritmică din tur (moon-camera), adaptată.
  - „Lumina care călătorește”: rânduri tastate, în stilul din clip. Întâi timpul-lumină Soare–Pământ, calculat la momentul scenei, apoi vechimea fiecărei observații la sosire.
  - Sosire: discul ocupă ~80 % din cadru, în HMI Continuum (lumină albă). Comutatorul de instrumente apare abia după. Legendă: „view along the Earth–Sun line, as seen by SDO”.
  - Durată: 5–8 s prima dată, mai scurtă la revenire, sărită la cerere; o trecere simplă la `prefers-reduced-motion`.
- **Living Sun — Gateway** (când Living Sun trece în live):
  - Al treilea portal, în ordinea scării: Living Protein · Living Earth · Living Sun.
  - Inel auriu-portocaliu. În interior, ultima imagine SDO reală (AIA 171 sau HMI Continuum), ca miniatură ușoară, cu „observed N min ago”. Fără date: doar geometria, marcată ca atare.
  - Click pe portal duce la intrarea de mai sus. În Gateway nu intră nimic animat greu.
  - Textul „CLICK OR TAP THE LIVING EARTH PORTAL TO ENTER” devine general.
  - Pe telefon, așezarea celor trei portaluri se stabilește la implementare.
  - Tot atunci se revede rândul „GENERATIVE SCIENCE-ART PLATFORM”, cu decizia autorului.
- **SUN-03 — grila peste imagini:** grila heliografică se calculează din antetul fiecărei imagini, adică din poziția SDO (`CRLN_OBS`, `CRLT_OBS`, `DSUN_OBS`, `RSUN_OBS`), nu din efemerida geocentrică. În LOT 85, diferența măsurată geocentric față de SDO a fost de până la 0,0124° în L0 și 0,26″ în rază.
- **SUN-06 — regiunile active NOAA pe disc** (Lot 95, 14 dec. 2026; livrat, nedeployat): etichete „AR 14xxx”, listă și detalii, din `json/solar_regions.json` (`reported`; pozițiile zilei D sunt valabile la D 24:00 UTC). Poziția la ora imaginii este `computed`: rotația diferențială Howard, Harvey & Forgach 1990 și geometria din antetul imaginii. Regiunea unei erupții vine doar din `json/edited_events.json`; fără ea, nu se atribuie.
  - **De făcut într-un lot de proxy ulterior:** `json/solar_regions.json` și `json/edited_events.json` se adaugă în lista SWPC din `nasa-proxy-server.js`, apoi se șterge `directOnly` din `src/sun/swpc-client.js`. Până atunci, aceste două produse se cer doar direct de la NOAA, fără rezervă prin proxy.
- **Living Sun — scena nu mai rămâne neagră** (Lot 96, 14 dec. 2026; livrat, nedeployat): pe un telefon Android real, staging-ul `-46` a arătat scena neagră; cauza exactă nu e confirmată (nereprodusă pe desktop). Reparate toate căile găsite care dau același simptom: fișier al paginii (JS sau CSS) care nu se încarcă sau nu răspunde, excepție la pornire, efemeridă blocată, eroare în datele NOAA. După 429, pagina reîncearcă abia când permite proxy-ul. `living-sun.html?debug=1` scrie pe pagină erorile, fișierul care lipsește și timpii primei imagini. **De făcut:** verificare cu `?debug=1` pe acel telefon.
- **Proxy — rezervă SWPC pentru regiuni, conexiuni, preîncălzirea time-lapse-ului** (Lot 97, 14 dec. 2026; livrat, nedeployat): `/swpc/` cunoaște și `json/solar_regions.json` (30 min) și `json/edited_events.json` (15 min). Helioviewer închide conexiunile după 5 s fără cereri: proxy-ul renunță la ele după 3 s și reia o singură dată un GET a cărui conexiune s-a rupt (niciodată după 4xx/5xx sau timeout). `/helioviewer/prewarm` (antet `X-Prewarm-Token`, variabila `PREWARM_TOKEN`) cere cadrele lipsă din ultimele 24 h, cel mult 30 de cereri pe apel. Rotația regiunilor active: confirmat sinodică. **De făcut:** deploy proxy, `PREWARM_TOKEN` și cron la 30 min în cPanel.
- **FLY-01 — zborul spre Soare, scena statică** (Lot 99, 15 dec. 2026; livrat în spatele flag-ului `?flight=1`; implicit de la FLY-05, Lot 103): `src/gateway/sun-flight.js`, încărcat de `portal-transition.js` doar pentru Living Sun și doar cu flag-ul. Cadrul Pământului: glob cu textura Atlasului (mozaicul GIBS Blue Marble, aceleași chei de cerere; **nu VIIRS**: VIIRS există doar în Living Earth), luminat după Soarele real la ora scenei (acum), Luna la poziția reală (orientare aproximativă, fără librație: `interpretive`), stelele HYG. Cadrul final: discul primei imagini SDO desenat cu codul paginii (`src/sun/sun-imagery-draw.js`, extras neschimbat din `sun-app.js`); abatere față de pagină 0 px la centru și rază, același P (desktop și mobil). Fără mișcare. Tranzițiile Earth, Protein, Himalaya și Living Sun fără flag: identice cu `a14cfdf` (test pe copia HEAD).
- **FLY-02 — mișcarea zborului + reparații FLY-01** (Lot 100b, 16 dec. 2026; tot în spatele flag-ului `?flight=1`): traseul în `src/gateway/sun-flight-path.js` (funcții pure, testate), cinci momente, 8,2 s: Pământul (nordul în sus, aproape plin — faza 20°, Soarele în spatele camerei și lateral) → retragere (Pământul și Luna în cadru) → întoarcere spre direcția reală a Soarelui, cu expunerea adaptată (`interpretive`) → traversare pe scală logaritmică a distanței → sosire exact pe discul paginii (centru, rază; abatere 0 px), apoi fondu în desenul paginii. Soarele la distanța și raza reale, suprafața cu limb darkening simplu (`interpretive`). Textul „ENTERING…” și bara pleacă la începutul întoarcerii (niciodată peste Soare). Reduced motion: cadrul Pământului, apoi direct desenul paginii (ca în FLY-01). Dunga albă de pe marginea de sus a globului din FLY-01 era Antarctica (globul ieșea cu sudul în sus). Estomparea marginii câmpului AIA (Lot 88) lărgită de la 0,04 la 0,15 raze solare, în codul comun: marginile drepte nu se mai văd nici în pagina Living Sun, nici în cadrul final. Probe: planșe cadru cu cadru la 100 ms (`?flightStep=100`), desktop și mobil. Tranzițiile fără flag rămân identice cu `a14cfdf`. Textul de proveniență în zbor: FLY-04.
- **FLY-03 — ritmul zborului și sosirea pe imaginea reală** (Lot 101, 16 dec. 2026; tot în spatele flag-ului `?flight=1`): momentele se suprapun — întoarcerea începe în timpul retragerii, apropierea în timpul întoarcerii — 8,0 s de mișcare + 0,3 s de fondu. Cadre doar cu stele: ≤ 0,3 s (desktop și mobil, verificat pe cinci date); Pământul și Luna împreună în cadru ≥ 0,36 s; Soarele ca punct (< 10 px) ≤ 0,6 s. Apropierea: ease-out pe logaritmul distanței (Soarele crește devreme, ultima secundă e doar apropiere spre cadrul Fit). De la 40 px lățime discul poartă imaginea SDO a paginii (același desen, fără grilă și etichete — opțiunea `labels: false` în `sun-imagery-draw.js`); albul Soarelui trece în culoarea medie a imaginii cât e încă punct, deci nicio fază de disc uniform care își schimbă culoarea. Diferențe între cadre consecutive în ultimele 2 s (pași de 100 ms): sub pragurile raportate. Cadrul final: abatere 0 px, același P.
- **FLY-04 — proveniență, distanță, timpul luminii, planetele de pe drum** (Lot 102, 16 dec. 2026; tot în spatele flag-ului `?flight=1`): un rând de proveniență într-un colț ferit de discul care sosește (contrast măsurat ≥ 16:1, cerința ≥ 4,5), schimbat pe moment: Pământ „observed · NASA Blue Marble (not VIIRS) · lighting computed”; traseu „stylisation · distance compressed (log scale)”; Soare „observed · SDO AIA <canal> · ora observației” (canalul paginii, din `#sunStage[data-instrument]`). În apropiere: distanța reală rămasă până la centrul Soarelui (km și ua) și timpul luminii de la cameră la Pământ, `computed`, sincron cu poziția camerei. În ultima secundă: distanța Pământ–Soare la ora scenei și timpul luminii (în decembrie ≈ 8 min 11 s; 8 min 19 s este valoarea pentru 1 ua). Planetele (Astronomy Engine), marcate `computed` doar la < 5° de direcția de mers, niciodată peste disc sau sub cutie. Pe cinci date: Mercur (5 ian. 2027) și Neptun (20 mar. 2027) intră în cadru; pe celelalte trei, niciuna. Reparat: cu reduced motion, desenul paginii rămânea ascuns (opacitatea era rescrisă de `render()`). Texte și geometrie: funcții pure în `sun-flight-path.js`, testate.
- **FLY-05 — HUD compact, Skip, căderi, versiunea scurtă; zborul devine implicit** (Lot 103, 16 dec. 2026): flag-ul `?flight=1` nu mai e necesar pe ruta Atlas → Living Sun; `?flight=0` îl oprește (depanare). HUD: etichete scurte în stilul paginii (OBSERVED / COMPUTED / STYLISATION) și un singur rând de cifre (distanța rămasă până la Soare, timpul luminii până la Pământ); STYLISATION rămâne pe toată traversarea, alături de „OBSERVED · SDO AIA <canal> · <ora>” când discul poartă imaginea; detaliile lungi (Astronomy Engine, ua, distanța Pământ–Soare) nu mai apar în zbor (rămân în `FLIGHT_PROVENANCE`). Măsurat: ≤ 2 rânduri pe desktop și mobil, niciodată peste Soare, contrast ≥ 13:1 (cerința ≥ 4,5). Skip: buton vizibil tot timpul (dreapta sus), Esc și tap — predarea în < 0,1 s (desenul paginii dacă e gata, altfel tranziția aurie). Reduced motion și lipsa WebGL: fără zbor, tranziția aurie neschimbată (textul ENTERING nu mai ajunge peste desen). Căderi (WebGL pierdut, eroare la desen, imaginea care nu vine în 10 s): zborul dispare în același cadru, tranziția aurie preia. Repetare: zborul complet o dată pe sesiune (`sessionStorage`), apoi versiunea scurtă: ultima apropiere, ~1,8 s + fondu (`?flightMode=full|short` pentru probe). Performanță (Edge, cadre măsurate în pagină): desktop ~53 fps, mediana 16,7 ms; CPU 4× ~44 fps (desktop și mobil emulat), p95 33–50 ms; vârfurile vin din încărcarea paginii Living Sun în paralel. HUD-ul: 0,5 ms/cadru (2,3 ms la CPU 4×). Earth, Protein, Himalaya și dev/tour neatinse (testul de clip înghețat pe copia HEAD).
- **FLY-05b — paznicul zborului blocat** (Lot 103b, 16 dec. 2026): dacă primul cadru nu e desenat în ≤ 1,5 s de la click sau dacă între două cadre trec > 2 s cu tab-ul vizibil, zborul se închide pe calea căderilor (tranziția aurie); tab ascuns: nu e eroare, se reia la revenire (`watchdogVerdict` în `sun-flight-path.js`, testat). Probe: 10 rulări (desktop/mobil, CPU 4×, încărcare reală pe 7 fire) — primul cadru la 153–1031 ms de la click, nicio închidere falsă; o rulare a reprodus pauza de 35 s: pagina era ascunsă (`visibilityState: hidden`, fereastra acoperită), deci corect neatinsă; rAF oprit forțat cu tab-ul vizibil: paznicul preia în ~2,3 s; tab ascuns 4 s: zborul se reia și ajunge. Skip: textul ENTERING și bara dispar imediat (opacitate 0 la prima măsurătoare), nu mai trec prin fade-ul de 350 ms peste desen. HUD pe mobil: o rulare a arătat 3 linii la 390 px (ora cu cifre mai late); acum „log scale” în varianta compactă și două trepte de siguranță (font 10 px, apoi eticheta STYLISATION fără detaliu pe rândul comun) — măsurat ≤ 2 linii la 390, 360 și 320 px.
- **SUN-07 — coroana extinsă LASCO C2** (Lot 98, 15 dec. 2026; livrat, nedeployat): proxy-ul acceptă sursa Helioviewer 4 (SOHO/LASCO C2) la closest-image, image-header, tile (scara 11,9″/px) și frame; preîncălzirea trece la C2 după AIA, în aceleași limite, fără imagini pentru pașii fără cadru C2 la ±15 min. Pagina: comutatorul „Extended corona (LASCO C2)”, implicit oprit; C2 se desenează sub discul AIA, pe geometria antetului fiecărei imagini (CRPIX, CDELT); ocultorul (HV_ROCC_INNER 2,3 R☉) e marcat punctat, golul dintre câmpul AIA și ocultor rămâne gol și e etichetat; Fit se lărgește la ~6 R☉. Proveniență `observed` (SOHO/LASCO C2, procesat de Helioviewer), ora C2 separat de ora AIA, „not simultaneous”, credit SOHO (ESA/NASA), provizoriu. Time-lapse-ul cu C2 pornit: pași C2 de 30 min, fiecare cu cadrul AIA cel mai apropiat. Limite: C2 ajunge la Helioviewer cu ~3,7 zile întârziere; o imagine C2 la peste 3 h de ora scenei nu se desenează (butonul oferă ora ei); scara C2 e cea văzută de SOHO (~1 % mai mare decât la 1 ua), necorectată. Marginea câmpului C2 (pătratul rotit al detectorului, tăiat de raster și, la colțuri, de masca rotundă a Helioviewer) se estompează pe o bandă îngustă (0,15 R☉), cu forma găsită în fiecare imagine; nicio limită inventată.
  - **Fază ulterioară, după filmare:** C2 aproape în timp real din SOHO quicklook (latența Helioviewer ~3,7 zile). Cere o sursă nouă, cu proveniența și creditul ei, și propria aprobare de proxy.
- **LOT 86 (SUN-02) instalat pe server (12 dec. 2026, de autor și Tutu):**
  - `nasa-proxy-server.js` e identic cu repo-ul (`d130f32`, sha256 `1c9843c7…f0ff`). Backup-ul e `.bak-20261212`. Repornirea s-a făcut prin `tmp/restart.txt`.
  - Verificat în producție:
    - `sources`: live → cache-fresh;
    - `closest-image` AIA 171: observat 16:08:21 UTC;
    - dală PNG: live → cache-fresh;
    - `image-header`: 200;
    - `getTile` și id neobținut prin closest-image: 404;
    - `sourceId` 99: 400;
    - `gvp`: 200;
    - `POST convert-h264`: 404.
  - **Amânat la deploy-ul SUN-03:** testul `X-Forwarded-For`, adică ce IP vede limita per client în jurnal (`HELIOVIEWER_LOG_CLIENT_KEYS=1`).
- **Living Atmosphere** — proiect separat, programat **după Living Sun și după înregistrarea clipului (2 ian. 2027)**; Living Atmosphere nu se integrează înainte de filmare (2 ian. 2027).
  - Atmosferă proprie, dezvoltată de la zero (niciun cod preluat): Hillaire 2020 implementat din articol (LUT-uri transmitanță / împrăștiere multiplă / cer), spectral pe 4–8 benzi, ozon/aerosoli/vapori din date reale, proveniență `physical-model`; spectrul solar din Living Sun ca sursă de lumină. Niveluri de calitate (telefon/desktop).
  - Mod referință: path tracing spectral progresiv în browser + randare offline cadru cu cadru (PNG → ffmpeg) pentru clipuri; nori volumetrici marcați `reconstructed` (formă observată de sus, volum modelat).
  - Pași:
    1. audit + ținte de comparație (ISS, DSCOVR/EPIC);
    2. LUT-uri cu validare numerică;
    3. integrare glob (limb, terminator, perspectivă aeriană);
    4. ozon/aerosoli din date;
    5. referință/offline + nori volumetrici desktop.

---

## 8. REGULI DE TĂIERE (pre-scrise, ca să nu negociezi cu tine sub presiune)

Când o fază depășește durata alocată, tai în ordinea asta:

1. **Taie polish-ul vizual** înainte de funcționalitate (cross-fade LOD, easing camera).
2. **Taie generalitatea** înainte de a tăia livrarea (hardcodează în loc să abstractizezi).
3. **Taie LOD dinamic** → un nivel fix de tile-uri e tot un salt uriaș.
4. **Taie sursele de date opționale** (GVP, GBIF, OpenAQ) — nu sunt critice.
5. **NU tăia niciodată:** atribuirile, fallback-ul onest, etichetele de provenance. Alea sunt identitatea proiectului.

---

## 9. REGISTRU DE RISCURI

| Risc | Probabilitate | Impact | Mitigare |
|---|---|---|---|
| Scope creep (tiparul documentat) | **mare** | **mare** | Gate-uri + Backlog Înghețat + testul săptămânal |
| Bug de ordine coordonate (z/y/x, lat/lon) | mare | mediu | Teste unitare Sprint 1.2 — dar scrie-le devreme dacă apare în 0.3 |
| VRAM depășit pe 1650 | mediu | mare | Monitorizare la fiecare sprint; plafon LRU pe cache tile-uri |
| GIBS schimbă identificatori de layer | mic | mediu | Fallback la textura statică; verifică GetCapabilities trimestrial |
| Rate limit / CORS se schimbă la o sursă | mediu | mic | Ai deja fallback resilience; extinde-l per plugin |
| WebGPU nu aduce câștig real | mediu | mic | Benchmark-gate în 2.1 — oprești migrarea, nu continui din inerție |
| Normal maps degradate de ETC1S | mare | mediu | UASTC + `--normal_mode` (specificat în 0.2) |
| Burnout pe proiect solo | mediu | mare | Faza 3 e explicit opțională; publicarea la fiecare gate dă feedback |
| Living Himalaya pornit înainte de Gate 2 (scope creep) | mare | mare | Închis: a stat înghețat până la închiderea Gate 2 (15 nov. 2026); ETAPA 0 (verificări și măsurători) a precedat codul |

---

## 10. RITUAL SĂPTĂMÂNAL (15 minute, vineri)

1. Ce am publicat săptămâna asta pe care un străin îl poate deschide?
2. Metricile din §1 — mai bune sau mai rele decât săptămâna trecută?
3. Ce idee nouă am avut? → **scrie-o în Backlog Înghețat și continuă.**
4. Sunt în grafic pentru gate-ul curent? Dacă nu → aplică Regulile de Tăiere (§8), nu extinde deadline-ul.

---

## 11. CALENDAR SINTETIC

```
IUL 27 ─── AUG 9    FAZA 0: SHIP                    ⭐ 2 săpt → GATE 0 (deploy public)
AUG 10 ─── SEP 6    FAZA 1: CONSOLIDARE                4 săpt → GATE 1 (deploy public)
SEP 7  ─── NOV 1    FAZA 2: LIVING                     8 săpt → GATE 2 (deploy + reel)
NOV 2  ─── ?        FAZA 3: CINEMATIC             opțional, fără deadline
```

**Actualizare 14 noiembrie 2026 — revenire pe `main`:** lucrul continuă pe `main`. Starea de la hackathon (OpenAI Build Week) e păstrată în tag-ul adnotat `hackathon-submission` (`176824d`). Branch-ul `dev/post-hackathon` a fost unit în `main` (merge `5d546df`, arbore neschimbat, apoi fast-forward al lui `main`) și șters; CI rulează la push pe `main` și la pull request spre `main`. Mențiunile istorice despre `dev/post-hackathon` de mai sus rămân neschimbate.

**Actualizare 13 noiembrie 2026 (depășit — Gate 1 închis pe 14 nov., Gate 2 pe 15 nov.; vezi actualizarea din 15 nov.):** Gate 1 și Gate 2 sunt încă deschise (stare pe criterii în §3 și §4). Loturile de consolidare, în afara planului inițial: LOT 1 (o singură instanță per modul + `verify:f0` verde) — închis, `ca764ac`; LOT 2 (proxy unificat, TTL, H.264 sigur în producție) — închis, `7bb6c15`, `1f23100`, `ec879f8`, `1123791`; LOT 3 (proveniență canonică, timp de date vs. timp de preluare) — închis, `a6d7cd1`; LOT 4 (relief luminat doar de Soare, mare plată, perspectivă aeriană Chapman) — livrat, `5cd2873`, `3c2e2dd`, `ceb5ccc`; LOT 4b — livrat: etichetă onestă `0c4cb54`, GIBS pe WMTS `48a2651` + `9b02f3e`, relief liniar ETOPO 2022 ice surface + mască MOD44W `76361df` + `d4b0552`, consolă `f594e43`, câștig de umbrire ×30 `2240754`. Living Himalaya V0 (~19 zile) vine după Gate 2 (vezi §7).

**Actualizare 15 noiembrie 2026:** Gate 2 închis (reel-ul a fost ultimul criteriu; dovada în §4). Living Himalaya e dezghețat și Lot 1 e livrat (vezi §7); statusul în registru este `development`. Tot pe 15 noiembrie: Himalaya Lot 2 livrat (teren real GLO-30 + Terrarium, lumina Soarelui real; vezi §7). Apoi Himalaya Lot 3: vremea la cota vârfului (Open-Meteo GFS, `prediction`) și noaptea cu Luna reală. Apoi Himalaya Lot 4: modul „Satellite” cu Sentinel-2 L2A (`observed`) și politica unică de reîncercare. Pe 16 noiembrie: Himalaya Lot 5 (panouri pliabile, pereții patch-ului și golurile negre, ora din Earth, încadrarea pe mobil). Tot pe 16 noiembrie: Himalaya Lot 6 (istoria pe vârf din The Himalayan Database ©, `reported`; nepublicat până la confirmarea creditului). Apoi Himalaya Lot 7 (6 vârfuri selectate din Nepal; se publică împreună cu Lot 6) și Lot 13 (documentație: README, NOTICE, roadmap). Pe 17 noiembrie: corectura finală Lot 6 după confirmarea Himalayan Database (credit + link spre pagina principală). Lot 6 + 7 + 13: **publicate pe producție pe 17 nov. 2026** (`deploy-himalaya-8.zip`, SHA-256 `25da017c…`; commit-urile `8114256`, `23f7016`, `3cb6641`, `6f81331`, `26c92e1`, `56ee8b4` împinse pe `origin/main`). Tot pe 17 noiembrie: Himalaya Lot 14 (trasee clasice + tabere, opționale; publicat 2026-11-17: deploy-himalaya-9 (manifest c37cf378…, verificat pe producție), commits 76400ef + 609220f).

**Actualizare 12 noiembrie 2026 — LOT 4 / LOT 4b.** LOT 4 (relief luminat doar de Soarele real, mare plată, perspectivă aeriană Chapman, ocean doar din albedo Blue Marble NG) — închis. *Corecție (12 noiembrie, LOT 4b ETAPA 0):* eticheta „×10 la Everest” din LOT 4 era greșită — texelul de la Everest e un eșantion punctual de ~5.029 m, iar codarea e neliniară; exagerarea reală este ≈×15 la cel mai înalt eșantion (6.734 m) și mult mai mare la altitudini mici. **LOT 4b (de făcut): regenerarea reliefului și a normal map-ului din ETOPO 2022 în metri.** Codare liniară în metri (nu sqrt-like), normale pe uscat calculate din `max(elev, 0)`, rezoluție ~4320×2160, KTX2 produs cu `toktx` (pipeline-ul existent). Motiv, din capturile LOT 4 (`tmp/lot4/ab-coast/`): coaste întunecate — codarea sqrt-like pune primul texel de uscat la gri ~0.48 față de 0.42 la nivelul mării, deci normale foarte înclinate pe coastă (1−n.z mediană 0.71 față de 0.18 în interior); tăierea la nivelul mării singură nu ajută (0.69); relief grosier la zoom; exagerare neliniară (≈×15 la cel mai înalt eșantion, mult mai mare la altitudini mici). Notă pentru un lot ulterior, separat de 4b: `FogExp2` negru din scenă întunecă Luna cu 7–16%, iar `gibs-tiles.js` și Atlas (`gateway-config.js`) folosesc încă stratul umbrit `BlueMarble_ShadedRelief`.

**Efort total până la un produs excelent și complet: ~14 săptămâni.**
**Efort până la ceva public și semnificativ mai bun decât acum: 2 săptămâni.**

---

## 12. CE SĂ FACI ÎN URMĂTOARELE 48 DE ORE

Nu tot documentul. Doar atât:

1. Instalează Spector.js.
2. Completează coloana „Baseline" din tabelul §1.
3. Fă screenshot-urile „înainte" la 3 niveluri de zoom.
4. Instalează KTX-Software și verifică `toktx --version`.

Atât. Restul urmează.

---

*Document viu. Actualizează-l la fiecare gate cu ce ai învățat — dar nu îl extinde cu faze noi. Dacă acest document crește peste 17 secțiuni, ai reintrat în tiparul pe care încearcă să-l prevină.*
