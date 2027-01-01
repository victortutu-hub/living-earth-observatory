# Lansarea Living Cosmos, pas cu pas (COS-V2-24, COS-V2-25, COS-V2-26)

| | Stare |
| --- | --- |
| **Etapa 1:** pagina, la `https://luminomorphism.ro/living-cosmos.html`, fără legătură spre ea și ascunsă de motoarele de căutare | **făcută pe 1 ianuarie 2027** (179 de fișiere, 0 diferențe) |
| **Actualizarea paginii:** „How far” și „Skip” | **făcută pe 1 ianuarie 2027** (7 fișiere) |
| **Etapa 2:** intrarea de pe prima pagină | **făcută pe 1 ianuarie 2027** (11 fișiere); toate cele 18 fișiere ale celor două arhive verificate prin SHA-256 |
| **Etapa 3:** așezarea primei pagini pe ecrane joase | **de urcat**, când hotărăști tu |

Arhivele sunt pe disc, în `releases/cosmos-v2-launch/`. Comenzile se dau în folderul proiectului.

| Arhivă | De urcat | Dezarhivată | Ce are |
| --- | --- | --- | --- |
| `1-data-first-view.zip` | 42,9 MB | 45,2 MB | prima imagine, 100 pc la pornire, constelații, diagrama, cerul, numele |
| `2-data-stars-all-depths.zip` | 70,7 MB | 79,5 MB | stelele de 100, 200 și 300 pc |
| `3-data-values-a.zip` | 92,8 MB | 132,5 MB | valorile măsurate ale stelelor, partea 1 |
| `4-data-values-b.zip` | 92,6 MB | 132,5 MB | partea 2 |
| `5-data-values-c.zip` | 92,7 MB | 132,5 MB | partea 3 |
| `6-data-gaia-numbers.zip` | 105,4 MB | 144,4 MB | numerele Gaia |
| `7-page.zip` | 1,2 MB | 4,7 MB | pagina, codul, listele `files.json`, licențele; **ultima** |
| `7-page-update.zip` | 70 KB | 208 KB | actualizarea paginii: 7 fișiere |
| `7-page-update-BACK.zip` | 67 KB | 199 KB | întoarcerea ei: aceleași 7 fișiere, ca în `7-page.zip` |
| `8-entrance.zip` | 69 KB | 245 KB | intrarea de pe prima pagină: 11 fișiere, după actualizare |
| `8-entrance-BACK.zip` | 56 KB | 210 KB | întoarcerea ei: cele 7 fișiere care erau pe site |
| `9-front-page.zip` | 40 KB | 175 KB | așezarea primei pagini: 8 fișiere |
| `9-front-page-BACK.zip` | 40 KB | 175 KB | întoarcerea ei: aceleași 8 fișiere, citite de pe site pe 1 ianuarie 2027 |

Lângă fiecare e `<nume>.zip.sha256`. Verificare pe disc, în Git Bash: `cd releases/cosmos-v2-launch && sha256sum -c *.sha256`.

## Etapa 1 (făcută pe 1 ianuarie 2027)

Pașii rămân aici pentru o refacere. Fiecare pachet de după ea schimbă câteva fișiere ale celui dinainte, iar `launch-check` le arată atunci ca diferite: se folosește numai etapa cea mai nouă de pe site.

1. **Verifică site-ul (nu scrie nimic):** `node tools/cosmos-v2/launch-check.mjs --before --stage 1`. Trebuie să se termine cu `PASS: nothing on the site would change`. Dacă scrie `STOP`, nu urca nimic.
2. **Regulile serverului.** cPanel → File Manager → `public_html` → Settings → „Show Hidden Files”. Descarcă întâi o copie a fișierului `.htaccess`. Apoi Edit și lipește **la sfârșit** blocul din `tools/cosmos-v2/launch-server-rules.txt`, de la `# BEGIN` la `# END`. Nu șterge nimic.
   Deschide prima pagină a site-ului: dacă apare eroarea 500, șterge doar blocul lipit și salvează.
3. **Arhivele 1, 2, 3, 4, 5, 6, pe rând.** Pentru fiecare:
   1. Upload în `public_html`.
   2. Click dreapta → Extract, în `/public_html`.
   3. Delete pe arhivă, cu bifa „Skip the trash and permanently delete the files”.
   4. Verifică spațiul liber în cPanel (Statistics → Disk Usage). Sub 300 MB liberi: oprește-te.
   5. `node tools/cosmos-v2/launch-check.mjs --stage 1 --archive 1-data`, cu numărul arhivei (`2-data`, `3-data`...). Trebuie `PASS`.
4. **Arhiva 7, la sfârșit**, la fel. Până aici pagina nu există, deci nimeni nu o vede pe jumătate.
5. **Verifică tot:** `node tools/cosmos-v2/launch-check.mjs --stage 1`. Trebuie `179 files checked, 0 with something wrong`.
6. Deschide `https://luminomorphism.ro/living-cosmos.html` pe calculator și pe telefon.

**Înapoi din etapa 1:** șterge `living-cosmos.html`. Datele din `assets/cosmos-v2/` pot rămâne sau se șterg, ca să eliberezi 667 MB. Nimic altceva de pe site nu le folosește. Nu șterge `src/core/` și nici `lib/`: le folosesc și celelalte pagini.

## Etapa 3: așezarea primei pagini

De urcat. Nu schimbă datele și nici pagina Living Cosmos.

1. `node tools/cosmos-v2/launch-check.mjs --before --stage 3`. Trebuie `PASS: only the files named above would change, and the way back has them`. La `STOP`, nu urca.
2. Urcă `9-front-page.zip` în `public_html`, Extract, apoi șterge arhiva definitiv.
3. `node tools/cosmos-v2/launch-check.mjs --stage 3`. Trebuie `8 files checked, 0 with something wrong` și `PASS`.
4. Deschide prima pagină pe laptop și pe telefon: „Living Cosmos · Step back” are loc sub nume, iar niciun portal nu stă peste un nume. Apasă-l, apoi „← Orbital Atlas”.

Ce se schimbă: `index.html`, `styles/main.css`, `gateway-dom.js`, `portal-layout.js`, `shaders/portal-shaders.js` din `src/gateway/`, `entry.css`, `place-button.js`, `portal-entry.js` din `src/cosmos-v2/entry/`. Niciun fișier nou. Ce se vede: `docs/cosmos-v2-entry.md`, „The button on low screens”.

**Înapoi din etapa 3:** urcă `9-front-page-BACK.zip` în `public_html` și Extract. Verificare: `--before --stage 3` dă din nou `PASS`, cu cele 8 fișiere la `replaced`.

## Actualizarea paginii (făcută pe 1 ianuarie 2027)

Datele nu se schimbă și nu se reîncarcă.

1. `node tools/cosmos-v2/launch-check.mjs --before --stage update`. Trebuie `PASS: only the files named above would change, and the way back has them`. La `STOP`, nu urca.
2. Urcă `7-page-update.zip` în `public_html`, Extract, apoi șterge arhiva definitiv.
3. `node tools/cosmos-v2/launch-check.mjs --stage update`. Trebuie `PASS`.
4. Deschide `https://luminomorphism.ro/living-cosmos.html`, apasă „How far” și alege 978. După descărcare, butonul trebuie să arate „978 light-years”.

Ce se schimbă: `main.js`, `tier-sheet.js`, `tier-strip.js` din `src/cosmos-v2/app/`, `levels.js`, `session.js` din `src/cosmos-v2/engine/`, `entry-path.js`, `page-entry.js` din `src/cosmos-v2/entry/`. Niciunul nu este și în `8-entrance.zip`.

**Înapoi din actualizare:** urcă `7-page-update-BACK.zip` în `public_html` și Extract. Verificare: `node tools/cosmos-v2/launch-check.mjs --stage 1` trebuie să dea din nou `179 files checked, 0 with something wrong`. Întâi se dau înapoi etapele de după ea, de la ultima: 3 (dacă e pe site), apoi 2.

## Etapa 2 (făcută pe 1 ianuarie 2027)

Pașii rămân aici pentru o refacere.

1. `node tools/cosmos-v2/launch-check.mjs --before --stage 2`. Trebuie `PASS: only the files named above would change, and the way back has them`. La `STOP`, nu urca: site-ul are alte fișiere decât cele știute sau actualizarea nu e încă acolo (`NOT THERE YET`).
2. Urcă `8-entrance.zip` în `public_html`, Extract, apoi șterge arhiva definitiv.
3. `node tools/cosmos-v2/launch-check.mjs --stage 2`. Trebuie `PASS`.
4. Pe prima pagină: „Living Cosmos · Step back”, apoi „← Orbital Atlas”. Uită-te și la Earth, Himalaya, Protein și Sun. Dacă Sun scrie „delayed” sau „unavailable”, așteaptă: sursa a răspuns târziu sau a refuzat prea multe cereri (429), iar pagina încearcă singură din nou.
5. Ramura `launch-cosmos` este unită în `main` din 1 ianuarie 2027 (COS-V2-26): un deploy făcut din `main` păstrează intrarea și pagina v2. `tools/build-deploy.mjs` refuză o arhivă cu pagina v1 sau cu o primă pagină fără intrare.

Ce se schimbă: `index.html`, `living-cosmos.html` (motoarele de căutare o pot lista), `src/config/observatory-registry.js`, `src/config/source-registry.js`, `src/gateway/portal-renderer.js`, `src/gateway/portal-assets.js`, `src/gateway/adapters/texture-adapter.js`. Fișiere noi: patru în `src/cosmos-v2/entry/`.

**Înapoi din etapa 2:** dacă etapa 3 e pe site, întâi se dă ea înapoi. Apoi urcă `8-entrance-BACK.zip` în `public_html` și Extract. Pune la loc exact cele șapte fișiere de mai sus. Cele patru noi pot rămâne: nu le mai cere nimeni. Pagina rămâne online, cu actualizarea ei. Verificare: `node tools/cosmos-v2/launch-check.mjs --before --stage 2` dă din nou `PASS`.

## Spațiul

Contul: 1,95 GB (aproximativ 1997 MiB), 575 ocupați la 1 ianuarie 2027. Etapa 1 adaugă 640 MiB, etapa 2 sub 0,1 MiB.

| | Liber |
| --- | --- |
| după etapa 1, cu cache-ul proxy-ului ca azi | ~780 MiB |
| după etapa 1 sau 2, cu cache-ul plin (900 MiB) | **~70 MiB**, dacă azi are tot cei 190 MiB măsurați la 17 decembrie 2026 |

**Sub 200 MiB liberi, deci limita cache-ului trebuie micșorată.** Nu e urgent la încărcare: cache-ul crește treptat. Uită-te în cPanel cât are azi folderul `proxy-cache`. Spațiul liber la cache plin este acea cifră minus aproximativ 118 MiB, deci trec de 200 numai dacă are deja peste 318.

Limitele de azi: 300 MB dale Helioviewer, 300 MB cadre, 100 MB FIRMS, 2 × 100 MB câmpuri (vânt, curenți). Propunerea: cele două limite Helioviewer la 150 MB fiecare, într-un lot separat (`nasa-proxy-server.js` nu e atins aici). Atunci rămân ~370 MiB. Cealaltă cale, 300 pc mai târziu, ar elibera ~397 MB, dar cere refacerea datelor: stelele sunt împărțite pe regiuni ale cerului, nu pe adâncimi.

Cât ține fiecare adâncime (**calculat** din numărul de stele și octeții fiecăreia; fișierele nu se pot separa):

| | Stele | Dezarhivat | Arhivat |
| --- | --- | --- | --- |
| partea comună (pagina, harta cerului, spectre, nume) | | 64 MB | 51 MB |
| până la 100 pc | 310.818 | 30 MB | 22 MB |
| 100–200 pc | 1.838.355 | 180 MB | 132 MB |
| 200–300 pc | 4.062.490 | 397 MB | 292 MB |
| **total (măsurat)** | 6.211.663 | **671,4 MB** | **498,2 MB** |

## Bine de știut

- `launch-check` citește întreg fiecare fișier mic și trei mostre de 64 kB din cele peste 2 MB, nu fișierul mare întreg.
- Datele au o singură adresă publică, `assets/cosmos-v2/`: `DATA_HOME` în `tools/cosmos-v2/data-home.mjs` și `PUBLISHED` în `src/cosmos-v2/app/config.js`. Un test cere să fie aceeași.
- În repository `living-cosmos.html` e pagina publică, v2, identică cu cea de pe site. Pagina v1 se numește `living-cosmos-v1.html`, rămâne pentru comparații locale și nu intră în nicio arhivă făcută de unelte.
- Arhiva de deploy nu conține datele mari din `assets/cosmos-v2/`: sunt deja pe server. Nu șterge și nu înlocui folderul `assets/` la un deploy.
- Ce ar schimba un deploy din `main`: `node tools/build-deploy.mjs --name <nume>`, apoi `node tools/compare-site.mjs --manifest exports/<nume>.manifest.txt` (citește numai).
- Atlasul arată Living Cosmos „In development”, ca Living Sun, până la proba pe un telefon real și măsurători.
- Un pachet nou: `node tools/cosmos-v2/launch-pack.mjs --stage <3–9> --name <nume> --since <commitul care e pe site>`. Ia fișierele schimbate de atunci, citește de pe site drumul înapoi și se oprește dacă site-ul are altceva. Arhivele existente nu se suprascriu.
- **`delivery-01` trebuie refăcută peste etapele 2 și 3** înainte de publicare. Ea și intrarea schimbă `portal-renderer.js`, `portal-assets.js`, `texture-adapter.js` și `tools/build-deploy.mjs`; urcată așa cum e, ar strica intrarea.
- Licențele: `NOTICE.md` și `assets/cosmos-v2/NOTICE.txt`. Datele Gaia și Hipparcos sunt numai pentru folosire necomercială.
