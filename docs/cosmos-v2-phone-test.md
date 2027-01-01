# Living Cosmos v2 on a real phone (COS-V2-23)

A test by hand, over USB, on an Android phone with Chrome. Nothing is published: the phone reads the page from the computer. About ten minutes.

## Connect

1. On the phone: Settings, About phone, press "Build number" seven times. Then Settings, Developer options, switch on "USB debugging".
2. On the computer: the local server must run. `node tools/dev-server.mjs` starts it on port 8768, if it is not running already.
3. Connect the phone by USB, unlock it, and accept "Allow USB debugging".
4. In Chrome on the computer open `chrome://inspect/#devices` (in Edge `edge://inspect/#devices`). The phone appears in the list. If it does not, Windows needs the USB driver of the phone's maker.
5. Press "Port forwarding", write port `8768` and address `localhost:8768`, tick "Enable port forwarding", press "Done". (With `adb` installed, `adb reverse tcp:8768 tcp:8768` does the same.)
6. In Chrome on the phone open `http://localhost:8768/living-cosmos.html?diag=1`. (COS-V2-26: the server on the computer must be `node tools/dev-server.mjs`, started after that lot.)

It must be `localhost`. At the computer's own address (192.168...) the browser gives no WebGPU, because that address is not secure.

## The corner (`?diag=1`)

| Line | What it means |
| --- | --- |
| WebGPU or WebGL2 | what draws the stars |
| the next line | the graphics card, as the browser names it |
| frames/s | the last second; 60 is smooth on most phones |
| longest frame | the last 10 s, and since the page finished starting |
| how far | the depth that is on |
| MB downloaded | everything so far. This server does not compress, so the start reads about 13 MB here; the public one would send about 10 |
| the last line | the screen |

It only shows these. Nothing is sent or kept. Without `?diag=1` its code is not even loaded.

## What to check

Note the corner's values at 1, 5 and 8. A screenshot is enough.

1. **Start.** The stars come, and the line "Drag to look around. Tap a star to see what we know about it." is whole.
2. **Turn.** Drag with one finger for 10 s. It follows without stops; the first sentence goes, the second stays.
3. **Tap a star.** Four corners and its panel. Under "Sharp: well measured. Soft: less sure." nothing is covered. Try ten bright stars: how many times was it the one you meant?
4. **The menus.** Watch, Explore, 326 ly, the search, "?" and Display: each opens, no word is cut, each is easy to press.
5. **Explore, Constellations, Orion**: fly to the side and back.
6. **Watch, Light as time**: to the end.
7. **How far, 652 light-years**: read the MB before pressing. Does the page stay smooth?
8. **Five minutes of use.** Does the phone get hot? Does the page start again by itself?
9. **Turn the phone on its side** and back: nothing covered or cut.
10. **WebGL2.** Open `?diag=1&backend=webgl2` and do 1 to 3 again.

## The entrance from the first page

On the computer run `node tools/cosmos-v2/build-entry-page.mjs`, then on the phone open `http://localhost:8768/cosmos-entry-probe.html`.

- "LIVING COSMOS / Step back" stands alone, away from the names and the round buttons.
- Press it: the names go first, then the gates get smaller. No dark disc stays behind them.
- "Skip" works; "← Orbital Atlas" comes back.

## To write down

Phone, Android and Chrome versions; WebGPU or WebGL2; frames/s standing and turning; the longest frame; MB; which numbers above did not go well.
