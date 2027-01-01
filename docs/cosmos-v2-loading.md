# Living Cosmos v2: loading (COS-V2-15)

Local only: not linked, not deployed, the data in `tmp/`. Measured from the network of a real browser (Edge 159, GTX 1650, 1920 x 1080; phone: 390 x 844 at 2x, emulated on the same computer),
`tools/cosmos-v2/run-loading.mjs`. "Before" is COS-V2-14 as committed.

## What the start reads

| | Before | Now |
|---|---|---|
| first picture of the sky | 54.38 MB | 1.45 MB |
| opening view complete, desktop | 64.76 MB | 9.99 MB |
| opening view complete, phone | 63.48 MB | 9.84 MB |
| second visit | 10.4 MB (phone 9.3) | no data (69 answers "not changed", 14 kB of headers) |

| File (desktop; the phone reads the same) | Before, MB | Now, MB | Asked for | Holds the first picture | Needed in the opening view |
|---|---|---|---|---|---|
| faint sky map | 22.02 (`faint.bin`) | 1.35 (`sky-100`) | after the first picture | before: yes; now: no | yes |
| bright points | 14.24 (`bright.bin`) | 2.54 (`points`) | after the first picture | before: yes; now: no | yes |
| small map and the 20,000 brightest points | - | 0.50 (`sky-first`) | with the page | yes | yes, until the finished map is there |
| dust grid | 14.16 (f16) | 1.30 (u8sqrt, compressed) | after the stars | before: yes; now: no | yes on WebGPU; never read on WebGL2 |
| stars | 10.4 (packs, ranges) | 3.31 (33 small files) | after the first picture | no | yes |
| summed light (`flux-light`) | 2.84 | 0 (2.46 with 200 or 300 pc on) | with another depth | before: yes | no |
| three.js | 0.83 | 0.71 (v1's build is no longer read) | with the page | yes | yes |
| lists and code | 0.3 | 0.3 | with the page, the lists after it | partly | yes |

## Times

Five starts each, empty cache, median (all runs in `tmp/cos-v2-15/run-*/times-*.json`), ms from the request of the page:

| | 50 Mbps, 40 ms: first picture / complete | 20 Mbps, 60 ms: first picture / complete |
|---|---|---|
| desktop, before | 14,827 / 16,014 | 28,995 / 31,518 |
| desktop, now | 1,596 / 5,471 | 1,983 / 7,813 |
| phone, before | 14,781 / 15,838 | 28,925 / 31,153 |
| phone, now | 1,549 / 5,466 | 2,045 / 7,490 |

The five first pictures at 50 Mbps: desktop 1,537 to 1,679, phone 1,518 to 1,597. The second visit at 50 Mbps: 1.0 to 1.1 s and 3.9 to 4.0 s.

The network is slowed by the browser itself. A browser profile on a hard disk held some starts up for seconds, before and now alike; the profile of the tests is on the SSD.

## The steps of the start

1. `sky-first`: a HEALPix map of level 7 with the light of the whole sky, and the 20,000 brightest points. The light of the points that come later is in the map: its light plus that of the points is
   that of the whole sky to 1.5e-11. `app/start-data.js` asks for it before three.js has come; every module is asked for from the head of the page.
2. The finished map of the depth that is on (level 8), the other points and the stars of the first view. They take over together in 0.9 s; both pictures hold the same light at every share.
3. The dust grid. Until it is there the dust is the one of the Sun's line; the change takes 0.9 s. WebGL2 stays at the Sun's line and never asks for the grid.
4. The opening flight starts when the stars of its first quarter are there; the rest comes while it flies. Under 6 Mbps as the start itself measured it (it reads low: small files, the wait included), or after 5 s without them, the view it would end at is shown and there is no flight.

Light on the screen from one step to the next, the camera still: at most 0.64 % between two frames on the desktop, 2 % from the first picture to the last, the same colour within 0.001. On the phone one step of 2.5 % is the distance labels finding another place; the sky does not change there.

## The same picture

The complete opening view against COS-V2-14 with its light repaired (next paragraph): light -0.002 %, mean difference of a channel 0.14, largest 7, of 255. Every value of ten star panels is identical.
`tmp/cos-v2-15/sheet-opening-view.png`: before, after, difference x 10.

**A defect of COS-V2-14, found here.** One line of its `main.js` had ended up inside a comment, so at the start the stars drawn one by one were not taken out of the background: 5.5 % too much light in the
opening view until the depth was changed. Repaired. The table above compares with the committed version; the picture with the repaired one.

## The formats

`tools/cosmos-v2/pack-loading.mjs` writes `tmp/cos-v2-15/data/`; `--report` measures the losses (`tmp/cos-v2-15/encodings.json`).

**Sky map**: the finished map per set of depths, log of the light and two colour differences, delta along the nested order, bytes split by weight, gzip. The largest and the median error of a cell, all cells
(the faintest tenth is the same to the second digit):

| Step (light / colour) | MB | red, median / max | green | blue |
|---|---|---|---|---|
| 0.0005 / 0.001 | 1.94 | 0.019 / 0.07 % | 0.013 / 0.04 % | 0.024 / 0.09 % |
| **0.002 / 0.004** | 1.35 | 0.076 / 0.26 % | 0.050 / 0.17 % | 0.096 / 0.34 % |
| 0.005 / 0.01 | 1.01 | max of the channels 0.87 % | | |
| 0.02 / 0.02 | 0.69 | max of the channels 2.2 % | | |

The totals of the chosen one stay within 2e-6. **Points**: sorted by brightness; direction within 20 arcsec, G within 0.0003 mag, the exact colour. The remaining points are one compressed file (2.54 MB), not parts: raw
parts would be 3.8 MB.

**Dust grid**: |difference in A_G| from the map, on the 6,352,073 lines of `docs/cosmos-dust-validation.md`, mag:

| Encoding | median | 90 % | 99 % | largest | behind clouds, median / 90 % | MB sent, plain / gzip |
|---|---|---|---|---|---|---|
| f16 | 0.00203 | 0.02004 | 0.10555 | 1.0978 | 0.03519 / 0.26226 | 14.16 / 11.84 |
| u8log | 0.00203 | 0.02005 | 0.10556 | 1.1032 | 0.03520 / 0.26233 | 7.08 / 3.89 |
| **u8sqrt** | 0.00208 | 0.02006 | 0.10558 | 1.0973 | 0.03522 / 0.26232 | 7.08 / 1.30 |

**Stars within 100 pc**: the opening read 943,186 records; 312,504 are inside 100 pc, the others are never drawn there. One file per cube holds those, byte for byte as in the packs.

**Unpacking** (gzip, `DecompressionStream`, in the browser): the first picture 10 to 12 ms, the finished map 25 ms, the points 24 to 119 ms, a file of stars 14 to 190 ms with several at a time (waiting included). It exists from Chrome and Edge 80, Firefox 113 and Safari 16.4 ([caniuse](https://caniuse.com/mdn-api_decompressionstream_decompressionstream_gzip)); an older
browser is told so.

## The second visit

Every file has the hash of its content in its name; `files.json`, asked for again at each visit, says which is which. A file that is gone or has another length: the list is read again, once; then the error is
said. A visit never mixes two lists (`app/data-files.js`).

**Parts asked for with Range are not kept reliably.** Edge used parts that lie apart in a file again (5.7 kB of 1.76 MB asked anew). Sixteen parts that follow each other in one file were sent again to 70 % or more,
also when cut at 1,024 or 4,096 bytes. So all the opening needs is in files read whole. The depths beyond 100 pc and the measured values of a star still use Range and may be sent again.

## A file in parts (COS-V2-24)

An entry of `files.json` may have `parts: [{ file, bytes }]`: the page asks the part that holds the bytes, or two when they lie across a cut. Only the public package uses it: `star-raw.bin` (397 MB) goes out in three, cut between records, so that no archive passes 200 MB.

## What the server must send (at the launch)

The rules to add, ready to paste: `tools/cosmos-v2/launch-server-rules.txt`.


| Path | Headers |
|---|---|
| names with a hash (`*.<16 hex>.bin`, `*.<16 hex>.gz.bin`) | `Cache-Control: public, max-age=31536000, immutable`; `Content-Type: application/octet-stream`; an ETag |
| `files.json`, `.html`, `.js`, `.json` | `Cache-Control: no-cache` and an ETag (304 when unchanged) |
| `*.<hash>.bin` | `Accept-Ranges: bytes`, 206 with `Content-Range` |

- `*.gz.bin` must go out as they are: no `Content-Encoding`, or the browser unpacks them itself (the page accepts that too), and no second compression.
- `.bin` must not be compressed on the way: a range of a compressed answer is another range.
- New files first, `files.json` last; the old files stay for at least a day, for pages already open.
- Seen on the public server now: HTML and JS compressed with brotli, `Accept-Ranges: bytes`, 206, `Cache-Control: no-cache`.

`tools/cosmos-v2/launch-server.mjs` answers like this, for the measurements.

## When something is missing

The large message appears only when no sky could be drawn. Otherwise a short one says what is missing and why; its button or Esc closes it. Whether the server sends parts of files is asked once, at the start, with
16 bytes. A 200 instead of a 206 is stopped before its body, said once, and no other part is asked for.

Exception to the shared request runtime: `engine/range-fetch.js` calls `fetch` itself, because the runtime reads the body before it can see the status. It has its own timeout, abort, one retry, and obeys the runtime control.

## Fewer stars while the camera moves

`engine/star-budget.js createMovingBudget`: at 300 pc on WebGPU the moving frames have their own number of stars, found from their time; the others go into the summed light over a fraction of a second, and come
back at rest. Five runs, the whole sphere turning, one frame at a time until the GPU is done (`run-checks.mjs --part moving`):

| Run | median ms | p95 ms | stars one by one, moving (still: 1,500,000) | light against the still number |
|---|---|---|---|---|
| 1 | 11.9 | 14.1 | 1,014,000 | +0.016 % |
| 2 | 11.8 | 14.0 | 963,000 | +0.018 % |
| 3 | 12.0 | 14.0 | 1,061,000 | +0.015 % |
| 4 | 11.9 | 13.7 | 655,000 | +0.024 % |
| 5 | 12.1 | 14.2 | 917,000 | +0.018 % |

Stars that came or went at once: 0 in every run. At rest all 1,500,000 are back.

## Flights

A hundred flights with a fixed seed (star, back, lookback, tiers), 38 of them interrupted at a moment of chance, 11 while they waited for data: none stayed blocked, and a drag moved the camera after each. An error in a hook
used to leave the flight active without a clock. That is possible by the code and shown by a forced error; it was not seen to be the cause of the blocked flight that was reported.

## Tools

`run-loading.mjs --version <before | fixed | now> --part <inventory | times | second | film | steps | stalls | image>`, `run-checks.mjs --part <flights | moving | errors | marks | webgl2 | panels>`. An empty cache is a
name of this computer never used before (`<name>.localhost`): the browser's own "clear the cache" command hung now and then.
