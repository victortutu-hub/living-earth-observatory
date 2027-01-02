# Cache-ul proxy-ului: limite, curățare, urcare pe server (OPS-01)

Stare: **de urcat**. Se schimbă un singur fișier, `nasa-proxy-server.js`. Rutele, cheile, antetele și răspunsurile sunt aceleași.

## Limitele

| Ce | Înainte | Acum |
| --- | --- | --- |
| dale Helioviewer | 300 MB | **150 MB** |
| cadre Helioviewer (time-lapse) | 300 MB | **150 MB** |
| FIRMS pe zi | 100 MB | 100 MB |
| vânt, curenți | 2 × 100 MB | 2 × 60 MB (400 de zile ocupă cel mult 56 MB: nu se pierde nimic) |
| FIRMS live, EONET, GDACS | **fără limită** | 60 MB și 500 de fișiere, împreună |
| JSON-uri mici Helioviewer (closest, antete, imagini, pași) | 2000 + 5000 + 20.000 + 10.000 | 1000 + 2000 + 6000 + 3000 |

MB = 1024 × 1024 octeți. JSON-urile mici contează prin număr: un fișier de 100 de octeți ocupă 4 KiB pe disc, deci 37.000 ar fi ocupat 145 MiB.

## Spațiul minim, cu toate cache-urile pline

| | MiB |
| --- | --- |
| cele cinci limite de mai sus (150 + 150 + 100 + 120 + 60) | 580 |
| 12.000 de JSON-uri mici × 4 KiB | 47 |
| scris între două curățări: cel mult 4 dale și 4 cadre, la mărimea maximă de 2 MB | 16 |
| rotunjirea la blocuri de 4 KiB a 8000 de imagini | 16 |
| vulcani, SWPC, rapoarte | 5 |
| **cache plin** | **~664** |
| liber la 1 ianuarie 2027 (780) + cache-ul de atunci (190, măsurat la 17 decembrie 2026) | 970 |
| **rămân liberi** | **~306** |

Numai cu cele două limite Helioviewer micșorate ar fi rămas ~130 MiB, fără FIRMS live, care nu avea limită.

Presupunerea: cache-ul avea tot 190 MiB când erau 780 liberi. Se verifică în cPanel, în aceeași zi: **liber + mărimea folderului `proxy-cache` − 664**. Trebuie cel puțin 300. Nu sunt socotite un staging, backup-uri sau alte fișiere noi.

## Ce se șterge, în ce ordine, când

- **Ordinea:** cele mai vechi după data scrierii, nu după ultima folosire. Rămân cele mai noi, cât încap. Un fișier șters se cere din nou de la sursă când are nevoie cineva de el.
- **La scriere:** dale și cadre, la prima scriere după pornire și apoi la fiecare a cincea (înainte, a douăzecea); celelalte, la fiecare scriere.
- **La pornire (nou):** dalele, cadrele și sursele live. Înainte, un cache peste limită rămânea așa până la prima scriere. Tot atunci pleacă din folderele de dale și cadre fișierele `.tmp` mai vechi de o oră, rămase de la o scriere întreruptă.
- **Un fișier în curs de citire** nu se șterge: proxy-ul citește fișierul întreg dintr-o dată, iar curățarea nu poate rula la mijloc. Dacă rulează două procese, Linux lasă cititorul să termine.
- **O ștergere eșuată** se scrie în jurnal, celelalte continuă, iar fișierul se reîncearcă la curățarea următoare.

## Living Sun: încape o zi?

Da. Un cadru de 1024 px are, în medie, 40–137 KB după instrument (480 de cadre din cache-ul local; cel mai mare, 140 KB). Cadrele de 512 px nu au fost măsurate; aici sunt socotite la fel de mari, deci cifrele sunt acoperitoare.

| Time-lapse de 24 h, 48 de pași | Cel mult |
| --- | --- |
| un vizitator pe calculator, AIA 171 (48 de cadre de 1024 px) | 5 MB |
| preîncălzirea: AIA 171, AIA 304 și LASCO C2, la 1024 și 512 px | 26 MB |
| toate cele 7 instrumente, la 1024 și 512 px | 57 MB |

În 150 MB intră cel puțin ~1100 de cadre de mărimea maximă, ~1750 de mărimea medie. Ziua s-ar rupe numai dacă în 24 h s-ar scrie peste 150 MB de cadre mai noi (alte date, alte instrumente). Atunci pașii lipsă se cer din nou: durează mai mult, iar peste 60 de cereri pe minut spre Helioviewer pagina așteaptă, ca azi.

## Urcarea

Fișierele sunt în `releases/ops-01-proxy-cache/`. Comenzile se dau în Git Bash, în folderul proiectului.

1. **Verifică fișierul nou:** `(cd releases/ops-01-proxy-cache && sha256sum -c nasa-proxy-server.js.sha256)`. Trebuie `OK`.
2. **Descarcă varianta de pe server.** cPanel → File Manager → `/home/luminomorphism/nasa-proxy` → click pe `nasa-proxy-server.js` → Download. Pune-o în `releases/ops-01-proxy-cache/server-before/`. Nu deschide și nu descărca `.env`.
3. **Compar-o cu cea știută:** `sha256sum releases/ops-01-proxy-cache/server-before/nasa-proxy-server.js`

   | SHA-256 | Ce este |
   | --- | --- |
   | `63ec7831833b7cc8ceefc4bb6ebb290c845bf710093ca50df8bb19ebf6d5c2e1` | LOT 98 (`58ef356`), cea așteptată: continuă |
   | `3c8252eecbce58f909de54290be4f40d7f321a877cfa47a5a7018988073bc64b` | LOT 97 (`a14cfdf`): fără LASCO C2 |
   | `81b033b718dafb73c25571c4e31191ca4442e870e4456f62a9d85a6a5396dc99` | LOT 91 (`e08b72b`) |

   **Orice altceva decât primul rând: oprește-te.** Vezi ce diferă cu
   `git diff --no-index --ignore-cr-at-eol --stat releases/ops-01-proxy-cache/expected-on-server.js releases/ops-01-proxy-cache/server-before/nasa-proxy-server.js`.
   Dacă nu afișează nimic, diferă numai sfârșiturile de rând și poți continua.
4. **Notează** spațiul liber (Statistics → Disk Usage) și mărimea folderului `/home/luminomorphism/nasa-proxy/proxy-cache` (tot în Disk Usage; File Manager nu arată mărimea unui folder).
5. **Copia de pe server:** redenumește acolo `nasa-proxy-server.js` în `nasa-proxy-server.js.bak-AAAALLZZ`. Aceasta și fișierul din `server-before/` sunt întoarcerea. Proxy-ul care rulează nu e afectat, dar nu te opri între pașii 5 și 7.
6. **Urcă** `releases/ops-01-proxy-cache/nasa-proxy-server.js` în `/home/luminomorphism/nasa-proxy` (File Manager → Upload). Nu în `public_html`.
7. **Repornește:** cPanel → Setup Node.js App → aplicația `luminomorphism.ro/nasaproxy` → **Restart**. Nu schimba versiunea Node și nici variabilele; nu e nevoie de Run NPM Install.

## Verificarea de după

1. Descarcă din nou fișierul de pe server, în alt folder, și dă `sha256sum`. Trebuie:
   `0db315b92240667ae8e2ce7d7324628a6a06d23acf16ba4a8554de444a7df94f`
2. `curl -i "https://luminomorphism.ro/nasaproxy/nasa-proxy?source=gvp"` → `200`, cu `proxyStatus` `live` sau `cache-fresh`.
3. `curl -i "https://luminomorphism.ro/nasaproxy/helioviewer/sources"` → `200`.
4. `curl -i -X POST https://luminomorphism.ro/nasaproxy/convert-h264` → `404`.
5. Pe site: Living Earth cu GDACS, FIRMS și GVP; Living Sun cu imaginea și time-lapse-ul de 24 h.
6. În Disk Usage, după ce se actualizează: `helioviewer-tiles` și `helioviewer-frames`, din `proxy-cache`, au fiecare cel mult ~158 MB. Dacă erau deja sub 150, nu se schimbă nimic și e normal.
7. `stderr.log`: nicio eroare nouă. `cache cleanup: a file could not be deleted` nu oprește serverul, dar trimite-mi rândul.

## Înapoi

1. În `/home/luminomorphism/nasa-proxy`: șterge fișierul nou și redenumește `nasa-proxy-server.js.bak-AAAALLZZ` în `nasa-proxy-server.js`. Dacă lipsește, urcă-l pe cel din `server-before/`.
2. Setup Node.js App → **Restart**, apoi pașii 2–5 de mai sus.

Ce a șters curățarea nu se pune la loc: sunt copii, se cer din nou de la surse. Limitele vechi revin odată cu fișierul vechi.

Teste: `tests/ops-01-proxy-cache-limits.test.js`.
