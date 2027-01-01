# Living Cosmos v2: the opening, the star as a prism, the sheets of the depths (COS-V2-13)

Local only: not linked, not deployed, the data in `tmp/`. The mockups are in `docs/design/cosmos-v2/`; their values are samples, never copied.

## The opening

Decided on 27 December 2026, before the mockup `Main.dc.html`: 158 pc from the Sun on the side away from the centre, looking at the Sun and the
galactic centre behind it (`src/cosmos-v2/app/opening.js`), the 100 pc tier on, the physical light. The field of view is 45 degrees, wider on a
phone held upright (56.7 at 390 x 844), so that the bulge (10 degrees each way in longitude, 7 in latitude) stays whole and uncovered. The lots before used 30.

- `?star=<name, HIP n or Gaia DR4 number>` goes first, then `?view=<longitude looked at>,<degrees above the plane>,<pc from the Sun>`, then the opening. A
  link that cannot be read opens as usual and is noted.
- Since COS-V2-14 the first opening of a session is a flight of 6 s that ends in this view (`docs/cosmos-v2-motion.md`); `?opening=0` leaves it out.
- "See it from outside" is in the menu "Explore" (until COS-V2-23 "The whole sphere"); "Back to the Sun" is there only away from the opening, and ends at exactly its numbers.
- The first picture is the light of the whole sky with no star taken out, at the exposure of the finished one; then the stars, all at once.
  Measured on this desktop, files from the same computer: the page alone (dark, its title and "Loading") until about 4.0 s, the sky at 3.7 to 4.2 s, complete
  at 5.2 to 5.7 s. After the first picture the mean light of the screen stays within 3 %. A just started Edge adds up to 9 s of its own.
- 68 MB are read before the image is complete (36 MB background, 14 MB dust grid, the rest stars and code): too much for a public page; to be cut before a launch.

## The panel

`star-bands.js` turns the data into six bands and says how sure each is; `star-panel.js` only draws them. Measured: filled. Computed: a fine line. Predicted:
diffuse. A name: an outline. No data: dashed, with the reason. The values come from the catalogue as published (`star-raw`, one record per star read by a range of bytes),
not from the rounded level set.

- **Spectra.** Gaia DR4 publishes mean BP/RP spectra (data link `MEAN_SPECTRUM_XP`) as coefficients. `calibrate-spectra.py` turns them into flux
  (W m^-2 nm^-1, 336 to 1020 nm) with GaiaXPy 3.0.0, the library of the Gaia consortium. Asked for since COS-V2-14: all 2,439 stars with planets or a name
  (the limit is 2,500), planets first; 2,434 have one. The panel reads only the chosen star's spectrum, by a range of bytes. Sirius and Vega, which Gaia lacks, have the spectrum measured by Hubble (STIS) from
  CALSPEC, STScI (Bohlin, Hubeny & Rauch 2020, AJ 160, 21), named in the panel. Alpha Centauri A and B and the other bright stars without Gaia are not in CALSPEC: none. The archive answers slowly: `fetch-spectra.mjs` continues where it stopped, and a star not downloaded yet says so.
- **Colours.** CIE 1931 colour matching functions (fit of Wyman, Sloan & Shirley 2013). Outside 380 to 780 nm no colour is invented: neutral, labelled. The whole measured curve has a neutral fill
  under the colour, so 700 to 780 nm no longer looks like a gap; its note: "measured, barely visible to the eye".
- **Temperature.** From the colour, corrected for dust when BP-RP is measured (B-V of Hipparcos is not, and the panel says so). Gaia's own estimate is labelled, and unreliable below 4,000 K (COS-V2-08a). For stars brighter than G 4 the colour is B-V, and where no colour tells the temperature the panel says "temperature uncertain" (COS-V2-17, [the rule](cosmos-v2-colour.md)).
- **Distance.** Since COS-V2-18 the [statistical distance](cosmos-v2-distances.md) for the stars from Gaia, with its inputs in "How was this computed?". A star of [doubtful distance](cosmos-v2-doubtful-distances.md) is found by its Gaia number only and gets no distance; an uncertain colour is said, and gives no sure temperature.
- **An uncertain distance is said in words** (COS-V2-21), under the name and in the band of the distance: "Its distance is uncertain: it may be off by about N % either way. A star like this is drawn soft." The limit is the one of the drawing, 5 %. A star without an error, or with only its near end known, says that.
- **Planets.** NASA Exoplanet Archive, as read by v1. Its composite table may hold a radius or a mass it calculated: said under the raw data.
- **Since COS-V2-16:** "How was this computed?" at each derived value, and the interval of the nearest approach is called what it is, 90 % (it said 68 %): `docs/cosmos-v2-constellations.md`.

## The signs (COS-V2-21)

The legend no longer stands on the screen: all of it is in "Help", "How to read the stars".

**Two things are said once (COS-V2-23).** At the start: "Drag to look around. Click a star to see what we know about it." ("Tap" for a finger). The first sentence goes when the view was turned, all of it when a first star is opened or at its cross. "Sharp: well measured. Soft: less sure.", with the two signs, comes beside the panel of the first star opened, and not beside the second. Only that they were seen is kept (`localStorage`, `living-cosmos:hint-done` and `living-cosmos:signs-seen`); where nothing can be kept they come again. Neither comes over a link to be filmed.

## Choosing a star (COS-V2-23, the finger in COS-V2-24)

The star under the mouse has four corners and its name before the press. Which star is meant (`engine/aim.js`): of those within 12 px of the mouse, or 22 px of a finger (a circle of 44), the near one wins, a bright one or one with a name a little sooner. Before, the brightest within 8 px won, wherever it stood.

Measured with 30 presses near stars with names, up to 6 px beside the star for a mouse and 16 px for a finger (`run-clearer.mjs --part hits`; the same 30 stars and offsets each time, from 826 and 594 named stars on the screen):

| | the star meant | another star | nothing |
| --- | --- | --- | --- |
| mouse, before | 24 | 6 | 0 |
| mouse, now | 28 | 2 | 0 |
| finger, before | 6 | 15 | 9 |
| finger, COS-V2-23 | 12 | 18 | 0 |

**A finger (COS-V2-24).** Around 600 stars with names are on a phone screen at once, so a fingertip nearly always covers several. Measured again on 1 January 2027 before the change: 9 right, 20 another star, 1 nothing.
Now a wrong star is not opened; the page asks:

- one star under the finger, or one at least 2.5 mag (10 times) brighter than all the others and at most 10 px from the middle of the touch: it opens;
- otherwise three names beside the finger (`app/finger-choice.js`), rows of 48 px, each star with the four corners and its number. Order: near, bright, with a name. "More stars here" shows the next ones, nine at most. A touch outside, Esc or a move of the camera closes the list;
- a star without a name: the end of its Gaia number, or its HIP number, and the distance.

The same 30 presses (`run-clearer.mjs --part hits --way finger`), Edge emulating a phone:

| screen, error of the finger | opened directly | among the first three names | after "More stars here" | wrong star | nothing |
| --- | --- | --- | --- | --- | --- |
| 390 x 844, even up to 16 px | 2 | 23 | 5 | 0 | 0 |
| 360 x 640, even up to 16 px | 1 | 19 | 9 | 1 | 0 |
| 390 x 844, normal, 6 px | 2 | 27 | 1 | 0 | 0 |

The target was 27 of 30 opened directly or in the list. It is met with the normal error (29), and with "More stars here" in every case (30, 29, 30); with the even error the first three names alone give 25 and 20.
About 12,000 computed presses say why: three names cannot pass about 84 % with that error, six reach 97 %. Not measured with a real finger. The mouse is as before (28, 2, 0).

A finger still opens another star more often than the one meant: on a small screen many stars stand closer to each other than a fingertip is wide. The search finds a star for sure. On a phone a tap in the upper part of the screen used to open the panel and close it at once; that is corrected.

**A ring means one thing: a measurement is missing.** Until COS-V2-21 the stops and the years of "Light as time" and the stars of a figure on the diagram had one too; they have four corners now, as the chosen star has. Where stars are close the corners are smaller, or one frame holds them.

A panel and a menu are never open together. On a phone the bottom bar is hidden while a panel or a sheet is open.

## The sheets

`tools/cosmos-v2/build-tier-facts.mjs` computes every figure from the data of the tiers and writes `src/cosmos-v2/data/tier-facts.json`, with its date; the test computes them again.
The limit in absolute magnitude is ours: the faintest magnitude where the outer fifth of the tier still has half the density of stars found within 25 pc. The times were measured on
a desktop (GTX 1650, 1920 x 1080), not on a phone; at 300 pc the app had already gone down to 300,000 stars drawn one by one.

The first line of each depth is in light-years since COS-V2-23; the figures of the sheets keep parsecs.

## Tools

`run-prism.mjs --part <opening | first | panels | sheets | background | phone | keys | tiertimes | paneltimes | links>`: captures in `tmp/cos-v2-13/`, numbers in `tmp/cos-v2-13/run/`.
