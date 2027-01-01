# Lansarea Living Cosmos, pas cu pas (COS-V2-24, COS-V2-25)

| | Stare |
| --- | --- |
| **Etapa 1:** pagina, la `https://luminomorphism.ro/living-cosmos.html`, fără legătură spre ea și ascunsă de motoarele de căutare | **făcută pe 1 ianuarie 2027** (179 de fișiere, 0 diferențe) |
| **Actualizarea paginii:** „How far” și „Skip” | de urcat, **prima** |
| **Etapa 2:** intrarea de pe prima pagină | de urcat, **după actualizare** |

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

Lângă fiecare e `<nume>.zip.sha256`. Verificare pe disc, în Git Bash: `cd releases/cosmos-v2-launch && sha256sum -c *.sha256`.

## Etapa 1 (făcută pe 1 ianuarie 2027)

Pașii rămân aici pentru o refacere. După actualizare, `--stage 1` arată ca diferite fișierele schimbate de ea: atunci se folosește `--stage update`.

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

## Actualizarea paginii

Datele nu se schimbă și nu se reîncarcă.

1. `node tools/cosmos-v2/launch-check.mjs --before --stage update`. Trebuie `PASS: only the files named above would change, and the way back has them`. La `STOP`, nu urca.
2. Urcă `7-page-update.zip` în `public_html`, Extract, apoi șterge arhiva definitiv.
3. `node tools/cosmos-v2/launch-check.mjs --stage update`. Trebuie `PASS`.
4. Deschide `https://luminomorphism.ro/living-cosmos.html`, apasă „How far” și alege 978. După descărcare, butonul trebuie să arate „978 light-years”.

Ce se schimbă: `main.js`, `tier-sheet.js`, `tier-strip.js` din `src/cosmos-v2/app/`, `levels.js`, `session.js` din `src/cosmos-v2/engine/`, `entry-path.js`, `page-entry.js` din `src/cosmos-v2/entry/`. Niciunul nu este și în `8-entrance.zip`.

**Înapoi din actualizare:** urcă `7-page-update-BACK.zip` în `public_html` și Extract. Verificare: `node tools/cosmos-v2/launch-check.mjs --stage 1` trebuie să dea din nou `179 files checked, 0 with something wrong`. Dacă etapa 2 e deja pe site, întâi se dă înapoi etapa 2.

## Etapa 2

Numai după actualizarea paginii.

1. `node tools/cosmos-v2/launch-check.mjs --before --stage 2`. Trebuie `PASS: only the files named above would change, and the way back has them`. La `STOP`, nu urca: site-ul are alte fișiere decât cele știute sau actualizarea nu e încă acolo (`NOT THERE YET`).
2. Urcă `8-entrance.zip` în `public_html`, Extract, apoi șterge arhiva definitiv.
3. `node tools/cosmos-v2/launch-check.mjs --stage 2`. Trebuie `PASS`.
4. Pe prima pagină: „Living Cosmos · Step back”, apoi „← Orbital Atlas”. Uită-te și la Earth, Himalaya, Protein și Sun. Dacă Sun scrie „delayed” sau „unavailable”, așteaptă: sursa a răspuns târziu sau a refuzat prea multe cereri (429), iar pagina încearcă singură din nou.
5. După ce ești mulțumit, ramura `launch-cosmos` trebuie unită în `main`. **Altfel, următorul deploy făcut din `main` scoate intrarea de pe site.**

Ce se schimbă: `index.html`, `living-cosmos.html` (motoarele de căutare o pot lista), `src/config/observatory-registry.js`, `src/config/source-registry.js`, `src/gateway/portal-renderer.js`, `src/gateway/portal-assets.js`, `src/gateway/adapters/texture-adapter.js`. Fișiere noi: patru în `src/cosmos-v2/entry/`.

**Înapoi din etapa 2:** urcă `8-entrance-BACK.zip` în `public_html` și Extract. Pune la loc exact cele șapte fișiere de mai sus. Cele patru noi pot rămâne: nu le mai cere nimeni. Pagina rămâne online, cu actualizarea ei. Verificare: `node tools/cosmos-v2/launch-check.mjs --before --stage 2` dă din nou `PASS`.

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
- Datele au o singură adresă publică, `assets/cosmos-v2/`: `DATA_HOME` în `tools/cosmos-v2/launch-files.mjs`, scris de pachet în `config.js`. Ca să o schimbi, modifici acel loc și refaci arhivele.
- În repository `living-cosmos.html` e încă pagina v1. Ea nu e în nicio arhivă; v2 primește numele acesta numai în pachet.
- Atlasul arată Living Cosmos „In development”, ca Living Sun, până la proba pe un telefon real și măsurători.
- Arhivele se refac cu `node tools/cosmos-v2/launch-pack.mjs --stage update` pe `main`, apoi `--stage 2` pe `launch-cosmos` (`--stage 1` a făcut arhivele 1–7, aflate acum pe site: nu se refac, din ele se ia drumul înapoi al actualizării). Cele existente nu se suprascriu.
- **`delivery-01` se publică după etapa 2**, refăcută peste ea. Amândouă schimbă `portal-renderer.js`, `portal-assets.js`, `texture-adapter.js` și `tools/build-deploy.mjs`; urcată acum, așa cum e, ar strica intrarea.
- Licențele: `NOTICE.md` și `assets/cosmos-v2/NOTICE.txt`. Datele Gaia și Hipparcos sunt numai pentru folosire necomercială.
