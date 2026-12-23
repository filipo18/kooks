# How real the water can look

23 December 2026. A study, not game code. The page is in [lab/look](../lab/look). The game has since taken the water over, with a photographed sky in place of the study's drawn one.

**The sky in the game** is [Kloofendal 48d Partly Cloudy (Pure Sky)](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) by Greg Zaal and Jarod Guest, from Poly Haven, under CC0. The files, the licence and how to make them again are in [src/render/sky](../src/render/sky/LICENCE.md).

**Short answer.** On the GTX 1050 Ti, 5 to 6.3 ms a frame at 1920 x 1080 buys a wave that passes for a photograph at a glance, with the sun behind the wave. With the sun behind you it looks like a very good game. The same water works on the game's own breaking wave. I could not test a Mac or Safari, so the 60 fps goal on the MacBook Air M4 is still open.

![The lab's own wave from in front of the break](look/own-wave-surfer.jpg)
![The game's wave from the beach](look/game-wave-beach.jpg)
![The game's wave from behind the rider](look/game-wave-behind-rider.jpg)
![Close to the game's whitewater](look/game-wave-whitewater.jpg)

The last three use `makeWave(0)`, with its table unchanged.

## See it yourself

Run `npx vite --port 4199 --strictPort` and open `http://localhost:4199/lab/look/index.html?wave=0`. Without `wave` you get the wave I drew. The buttons change the view, the speed and which parts are on.

- `view` is `surfer`, `barrel`, `beach`, `line`, `ride`, `broken` or `wide`.
- `sun` is the sun's height in degrees, 32 if left out. `turn` is where it stands: 222 is behind the wave, 40 is behind you.
- `node lab/look/shoot.ts <folder> ride "wave=0"` takes pictures. `node lab/look/measure.ts "view=ride&wave=0"` measures.

## What works, best first

1. **Sun behind the wave.** This matters more than any shader. The glow through the top of the wave, the lit spray and the shaded whitewater all come from it. Choose the game's sun for it.
2. **Knowing how much water the light has crossed.** The bake works this out once per wave from its real shape. Thin water glows green, thick water goes dark, and the tube sits in its own shadow.
3. **Old foam pulled up the face.** The foam pattern is tied to where the water came from, so the face stretches it. This is what makes the face look steep and moving.
4. **Whitewater with a body.** It is a lumpy cloud lit by the sun, with its own shadows. White on the sheet alone looked like paint.
5. **A sky with clouds to mirror.** Flat water is mostly mirror. With a plain blue sky it looked like plastic.
6. **A camera.** The film curve keeps bright foam and glitter from cutting off to flat white. Light spills a little from the brightest spots.

## What it costs

GTX 1050 Ti, 1920 x 1080, Chromium, timed by the card itself. Each figure is the middle of 100 frames. I ran each case twice, and the two runs differed by 0.07 ms at most.

| View | All | Water and sky | Whitewater, mist | Drops | Spill of light | Film curve, smooth edges |
|---|---|---|---|---|---|---|
| Own wave, surfer | 6.1 | 3.5 | 1.9 | 0.05 | 0.26 | 0.42 |
| Game wave, surfer | 5.7 | 3.8 | 1.2 | 0.06 | 0.27 | 0.42 |
| Game wave, behind the rider | 5.0 | 2.8 | 1.4 | 0.03 | 0.27 | 0.43 |
| Game wave, beach | 6.3 | 4.4 | 1.2 | 0.06 | 0.25 | 0.42 |
| Game wave, in the barrel | 4.4 | 2.8 | 0.8 | 0.03 | 0.27 | 0.43 |
| Game wave, facing the whitewater | 6.2 | 2.7 | 2.8 | 0.03 | 0.27 | 0.43 |

That leaves about 1.7 ms of the 8 ms in the worst of these views. The rider, board, wake and shadows are not in these numbers.

What each part of the water costs, found by turning it off in the "Game wave, surfer" view (5.7 ms):

| Turned off | Saves, ms | What you lose |
|---|---|---|
| All foam on the sheet | 1.1 | The wave looks like glass |
| Fine ripples | 0.55 | Sharp glitter, threads on the face |
| Mirrored sky and wave | 0.4 | Most of the realism on flat water |
| Fine foam | 0.1 | Bubbles close up |
| Glitter | 0.1 | The sun on the water |
| Glow | 0.1 | The green light in the wave |
| Whitewater, drops and spill together | 1.6 | Whitewater falls back to flat foam |

Two more numbers matter:

- MSAA 4x takes this view from 5.7 to 8.5 ms. The page smooths edges in a last pass instead, which is part of the 0.42 ms. The game asks for `antialias: true` today.
- At 1280 x 720 the same view costs 3.0 ms.

## On weaker computers

Drop things in this order.

1. Draw fewer pixels. 1280 x 720 saves 2.7 ms and loses no part of the picture, only sharpness.
2. Fine ripples and fine foam.
3. The whitewater cloud, mist and spill. Turning these off along with step 2 leaves 3.6 ms at 1080p. The sheet still carries flat foam.

Keep glow, glitter and mirrored sky to the end. They are cheap and they are the look.

## Moving it into the game

The shaders are in separate files with one job each, in [lab/look/shaders](../lab/look/shaders). They are WebGL2 GLSL for `ShaderMaterial`, so they need `WebGLRenderer`.

| File | Job | Goes to |
|---|---|---|
| `bake.ts` | Light, thickness, flow and foam map for one wave | `src/render`, called where `surfWave.ts` sees a new wave |
| `tiles.ts`, `shaders/tiles.ts` | Ripples, foam and noise, drawn once at the start | `src/render`, once per renderer |
| `shaders/sky.ts` | Sky drawn once, then looked up by everything | Replaces the game's sky |
| `shaders/sheet.ts` | Vertex part: table, chop, open sea | `surfWave.ts` |
| `shaders/ripples.ts`, `foam.ts`, `optics.ts`, `water.ts` | Pixel part. `water.ts` joins the others | `surfWave.ts`, in place of the standard material |
| `shaders/whitewater.ts`, `drops.ts` | The cloud and the spray | New files, drawn from `view.ts` |
| `shaders/camera.ts` | Spill, film curve, smooth edges | `view.ts`, as the last pass |

A good order is sky and camera, then the water sheet, then the whitewater. Each step is worth looking at in the game before the next.

Things that will bite:

- **The bake is slow.** It took 1.0 to 1.4 s for each of the game's tables in Node on this computer. Run it in a worker while the player paddles, or the game will freeze at each new wave. It depends on the sun, so the sun can't move during a wave.
- **The bake expects one fixed shape.** The wave can travel and the break can peel at any speed. If the table's shape starts to change during a ride, you have to bake several shapes and blend them.
- **Lip columns.** The shaders need the column at the lip's edge and the one on top. For the game's table they are `start.edge + 6` and `start.back`. The 6 is a fact about `breakShape.ts`, so export it from there.
- **The mesh.** `surfWave.ts` has a corner every 0.8 m along the wave. The lab has one every 0.1 m near the break, and wider steps out to the horizon. At 0.8 m the lip will look folded.
- **One water, not two.** The lab's sheet runs on to the horizon, so it has no join. In the game, `water.ts` draws the open sea. Use the lab's ripples, sky and colours there too, or the join will show.
- **The picture has to be drawn to a texture first.** The whitewater reads the depth of the scene, and the film curve comes last. Turn off `antialias` on the canvas when you do this, or you pay for it and get nothing.
- **The rider must be in the same light.** Use the lab's sun, sky colour and exposure (the `shared` values in `main.ts`) for the rider and board, and take tone mapping off the renderer. The lab draws no shadow of the rider on the water.
- **The drawn water is not quite the table.** `sheet.ts` adds chop, up to about 0.13 m on the flat and a third of that on the face, and lumps of up to 0.1 m along the crest. The physics doesn't know about them. Give the board the same movement, or fade it out near the board.
- **Waves the other way.** Seeds 2 (`side = -1`) and 3 look right too. When a wave breaks the other way, turn the sun with it (`?wave=2&turn=138`), so it still stands behind the wave.

## Macs

I tested none of this on a Mac. Playwright's WebKit would not start here because system libraries are missing, and its Firefox had no WebGL.

- The page asks for float textures only where it reads single points, and for half floats where it blends. That should suit Safari, but it is a guess until someone opens the page.
- Safari may not offer the card's timer. The page then shows no costs, so judge by the frame rate.
- Open `?wave=0&view=broken` and `?wave=0&view=beach` with the speed at 1x. Those are the two dearest views on the game's wave.

## What still looks fake

- **Lit from the front, the whitewater is flat.** It is close to one shade of white, with little shape. Keep the sun off the player's back.
- **The shoulder close up.** It is smooth green with soft blotches. Real water has finer lines there.
- **Foam on the lip close up.** It is patches with clean edges. Real foam is bubbles and threads at every size.
- **Holes in the whitewater.** Close to it, a few dark or turquoise patches of bare water show through. Torn clumps at the top show a dot pattern. Shorter steps through the cloud cost 1 ms more and helped only a little.
- **The splash.** Each jet changes height by noise. It is not water that was thrown and falls back.
- **Drops near the camera** are pale ovals. Real ones are clear and bend the light.
- **Inside the barrel** the wall lacks fine detail, and the lip's foam turns turquoise in the shade.
- **The wave never changes shape.** It slides and peels, but the lip doesn't wobble or break up differently from one second to the next.
- **The water doesn't answer the board.** There is no track, spray or shadow from a rider here.

I checked motion as six still frames 0.1 s apart from behind the rider. The foam slides back through the wave and doesn't pop. I have not watched it at full speed, so look for shimmer in the ripples and whitewater.

## Sources

I wrote all the code for this page and copied none. The ideas come from these:

- Malan, [Rendering Water in Horizon Forbidden West](https://advances.realtimerendering.com/s2022/SIGGRAPH2022-Advances-Water-Malan.pdf), 2022. Sweeps one cross-section along the wave and bakes its stretch for the foam. Warns against foam stored per corner and too few triangles.
- Ang and others, The Technical Art of Sea of Thieves, 2018, doi 10.1145/3214745.3214820. Glow by view angle, sun and wave top.
- Bruneton, Neyret and Holzschuch, [Real-time Realistic Ocean Lighting](https://hal.archives-ouvertes.fr/inria-00443630v3), 2010. Ripples too small to see become roughness, and roughness flattens the mirror.
- Pope and Fry, 1997, [how much light pure water absorbs](https://omlc.org/spectra/water/data/pope97.txt). My colours start there and are pushed towards green coastal water by eye.
- Whitlock 1982, Koepke 1984 and Frouin 1996 on how white foam is, through [NASA's ocean colour notes](https://oceancolor.gsfc.nasa.gov/data/reprocessing/r2009/whitecap).
- Henyey and Greenstein for how foam and mist scatter light forward. Narkowicz's fit of the ACES film curve, which mine is a variation on. Lottes' FXAA for the idea behind the edge smoothing.
