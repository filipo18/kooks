# In-game renderer

Run `node scripts/profileFilm.ts` from the repository root with the GPU otherwise idle. It starts a local Vite server and runs Chromium at 1920 × 1080. The pass timings require WebGL2 and `EXT_disjoint_timer_query_webgl2`. Chromium on Linux uses ANGLE with Vulkan. The default game build never imports the profiling scripts.

## Cost on a GeForce GTX 1050 Ti

Each row shows milliseconds per pass, measured over 96 frames after 48 warmup frames. The total sums the medians before rounding. It excludes CPU work, loading and shader compilation. The average time between animation frames including display sync was 16.66–16.67 ms for all six runs. Results vary with driver and other applications using the GPU.

| Scene | Objects¹ | Water and sky | Contact shade | Volumetric foam | Spray | Temporal AA | Bloom | Finish² | Total |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Face, high | 0.34 | 4.30 | 0.10 | 0.57 | 0.03 | 1.17 | 0.26 | 0.59 | 7.37 |
| Face, low | 0.27 | 1.70 | 0.04 | — | 0.03 | 1.10 | — | 0.35 | 3.49 |
| Barrel, high | 0.34 | 5.84 | 0.14 | 3.56 | 0.03 | 1.16 | 0.26 | 0.56 | 11.88 |
| Barrel, low | 0.26 | 2.50 | 0.06 | — | 0.03 | 1.10 | — | 0.35 | 4.30 |
| Rope, high | 0.36 | 3.46 | 0.12 | — | 0.03 | 1.18 | 0.26 | 0.55 | 5.96 |
| Rope, low | 0.28 | 1.37 | 0.05 | — | 0.03 | 1.10 | — | 0.35 | 3.19 |

1. Includes sun shadows, rigid and skeletal motion vectors, and local reflections.
2. Includes sharpening, motion blur when enabled, exposure, tone mapping and conversion to display colour.

The barrel test places the rider inside the moving tube on wave 0 and checks coverage every frame. This measures a demanding camera view independently of player skill. The other two scenes use the simulation with neutral controls. These measurements cover a short sample on one desktop GPU. They give no frame-rate guarantee on phones, Macs or under sustained load.

### The five breaks at 1080p

These are GPU milliseconds on the same GTX 1050 Ti at high quality, with Maya on the Shortboard. Each cell is the median of three runs of the 48 warmup and 96 measured frames described above. A temporary version of the profiling scene loaded the season waves from `c6125f0`. It dressed the view for each break, waited for the sky, then ran `lightWave(waveSeed(place, 0))` with neutral controls and again with the barrel camera. The Nursery spills instead of forming a tube, so the second camera sees whitewater there.

| Break | Open face | Inside the break | Packed sky, kB |
|---|---:|---:|---:|
| Nursery | 6.90 | 9.77 | 133 |
| Point | 7.47 | 12.05 | 350 |
| Jetty | 7.33 | 11.76 | 315 |
| Shelf | 7.88 | 12.99 | 220 |
| Widow | 8.33 | 13.04 | 358 |

The sky sizes include the brightness maps. The Jetty shares the original beach photograph. A separate check on the 3.2 m Widow (wave 3), scaling the barrel camera offsets by wave height divided by 2 m, took 13.32 ms inside the tube.

Changing the sky every 14 frames while riding kept the renderer at 40 textures. The longest frame intervals in three runs were 33.4, 16.8 and 33.4 ms. Other rendering jobs can push both timings beyond budget. With other Chromium sessions drawing at once, one Point barrel run reached 18.46 ms and one sky change took 133 ms between frames.

### Lofoten Islands

The granite needs more detail than the usual 4096 pixels around the horizon. [makeLofoten.ts](../scripts/makeLofoten.ts) builds three height fields from [the ridges](../scripts/lofoten.ts), cuts gullies into their faces and projects the visible slopes into a band 24 degrees high. Slope, altitude and local hollows decide where snow settles. The beach, boulders and cabins come last. Four strips with gutters keep the texture under 4096 pixels on either axis while giving it 36 samples per degree.

The map holds the response of the surface to three sources of light. Red is for the low sun, green for the sky, blue for the moon. Each is stored as a square root and includes the reflectance of the ground. Alpha distinguishes open sky, distance, grass, painted timber and windows. Changing the colour or brightness of a source takes no new map. Moving the sun or moon needs a new run of the generator to update the shadows.

[lofoten.ts](../src/render/sky/lofoten.ts) combines those weights with the light and haze. The ride and the menu read the detailed band directly. Water and environment lighting read the same view baked into the usual panorama. The dome still follows only camera rotation and writes its usual motion vectors. As a result the cabins have no parallax. On leaving the bay the renderer releases the three textures it kept for the dome.

The day sky, brightness map and relief total 2,215,102 bytes. They load only on choosing this break. On the GTX 1050 Ti at 1080p and high quality, wave 0 at Lofoten took 7.60 ms on the face and 12.21 ms in the barrel. Razor Shelf took 7.93 and 13.05 ms in the same run. These are sums of median GPU times from the profiling script, using each break's own wave and the same warmup and sample count as above. The mean frame intervals at Lofoten were 16.67 and 17.36 ms respectively. Other Chromium jobs sharing the card caused much longer intervals in earlier runs.

### Lofoten Islands at night

The night sky is made in code. The moon lights the same wave tables and shadow map as the sun at other breaks, from 28° above the horizon at a bearing of 168°. The 4096 × 1024 panorama holds its halo, the stars and the distant shore. The moon itself is only six texels wide there, so the dome draws its half-degree disc at screen resolution. The stars stay fixed in the panorama as the camera moves.

Four overlapping sheets trace folds in bearing and elevation. A fifth makes a fainter curtain further off. The rays brighten and run along them, with a much slower change in the light of the whole sky. One draw adds the sheets into a 1792 × 288 half-float texture, or 1024 × 192 without fine ripples. The dome reads the fine rays and a soft glow from the smaller levels. Water reads the same texture at a level chosen by its roughness. The shore masks the lights. The wash on the menu beach reflects them too.

Day and night share the same 2,099,486 byte relief map, even in GPU memory when switching between them. The dome adds a little green to snow facing the lights. The panorama stores the visible fraction of sky in alpha so the water can mirror the moving light without showing it through the rock. Grazing reflections sample the strip of lit windows and spread it down the bay as the ripples turn. The night sky adds no image files. The night module loads on demand and is 2.69 kB compressed. Shared code in the main and Lofoten bundles adds another 3.21 kB compressed.

The prefiltered environment is made once per facing. The current strength of the lights tints spray and foam and drives a green side light on the surfer and board. The reflected colours in wet hair, beards and cloth follow the moon and the light reaching the surfer from that side. The day versions of these materials keep their original colours. Reduced motion advances the same clock at 22% speed. The simulation has no access to that clock. Leaving the break releases the moving texture and lights. Day shaders compile without the extra lookups.

At both Lofoten breaks the whitewater takes longer steps through the mist as the lip closes over the rider. The pass fell from 3.7 to 2.6 ms by day and from 3.6 to 2.5 ms by night at 1080p. On the open face the sampling stays the same.

At 1920 × 1080 on the GTX 1050 Ti, the median GPU times for the face and barrel were 7.98 and 12.97 ms at Razor Shelf, 7.63 and 11.09 ms at Lofoten by day and 8.28 and 11.64 ms at night. The curtain draw just before the water took 0.41 ms on the face and 0.40 ms in the barrel. These measurements used the profiling scene with one renderer, cycling through all three breaks three times on wave 0, with 48 warmup and 96 measured frames for each view. Both Lofoten breaks averaged 16.67 ms between frames in all three runs. The Shelf barrel ranged from 17.88 to 18.40 ms.

### Wave face and lip

Fine lines of air follow the water up the face. As the lip rolls over they run forward and down the sheet, breaking into strands at the edge. The camera sees through the gaps to the wave below. At Razor Shelf the refracted view of the reef stays fixed to the seabed as the wave passes. The whitewater takes longer steps through the mist inside the barrel at every break. Ropes of foam roll down the front and spread out over the flat as a thin net of bubbles. The dense part of the breaker hides spray behind it.

Across nine pairs of runs on the GTX 1050 Ti at 1080p, the median water and sky pass went from 4.38 to 4.51 ms on the face and from 5.88 to 5.71 ms in the barrel. At the lowest setting it went from 1.75 to 1.76 ms and from 2.56 to 2.36 ms. Other jobs shared the card and interrupted the separate whitewater pass, so these runs cannot establish the frame rate in isolation.

## What changes with quality

The ride starts at full resolution, capped at 1080p worth of pixels. Sustained late frames reduce scene resolution to 85%, then 70% per axis. The next step removes fine ripple detail and motion blur. The lowest setting draws at 60% per axis with simplified figures and surface foam in place of volumetric foam. Bloom is disabled there. Temporal reconstruction still runs at the output resolution. **Lighter picture** selects the lowest setting directly.

Reduced motion turns off velocity blur at any quality. The temporal filter keeps an unblurred history, reset on restarts, size changes and time discontinuities. The shutter integrates up to 5 ms of motion and rejects samples across depth changes.

## The surfers

The full body has six relative shapes for a blink, effort, surprise, a wince, a grin and raised eyelids. A blink can close the eyes without changing the mouth. Each file stores only the points that move. Bone weights take less space because the last weight is whatever is left of 255. The teeth come last in the full mesh. A grin or a gasp brings them down from behind the upper lip. With the mouth closed the draw stops before the teeth, so a gap smaller than a pixel cannot show a white speck.

The face reacts to the ride in `body/face.ts`. A push down the line can dip the nose as fast as a drop, so the eyes take more speed to widen during a pump. A smile follows a steady landing or an exit from the barrel. The picture uses the judge's limits but samples the board and cover once per frame, so the two can disagree right at a threshold. A fall cuts the smile short. Changing waves, restarting or putting on a different body clears the face's memory. On the beach the eyes lead a turn, the brows lift and the corners of the closed mouth move a little.

The menu draws the head again at twice the resolution in each direction and shares the shadow maps between views. At 1080p each pixel averages four samples. Dense displays can show those samples directly, up to 4K. Lighter picture skips the extra view. The menu uses a cooler light behind the shoulder and a higher sun than the ride.

The full body casts shadows and reflects with the same shapes. At riding distance the eyes and mouth move by a fraction of a pixel per frame, so the velocity pass follows the head bone. The lightest picture leaves out the face shapes. Teo's hems and calves use bones in both levels of detail, including for shadows, reflections and motion. The two hems swing relative to the board. The cut leaves room for the lining and the back of each hem rises when the knee folds.

On the GTX 1050 Ti at 1080p, the open face on wave 0 took 7.49 to 7.51 ms before these changes and 7.55 to 7.62 ms after, across the four surfers. Each run used the Shortboard, neutral controls, 48 warmup frames and 96 measured frames. These are sums of median GPU times per pass. The mean frame interval stayed at 16.67 ms. The renderer reported 50 textures after each surfer took a turn on the beach and then on the wave.

The skin bake adds colour variation, sun spots and creases to the 2048-pixel body maps. For the beach it also draws a 512-pixel square around the face into two 1024-pixel maps, one for colour and roughness and one for slopes. They take 10.7 MiB including mipmaps per loaded surfer. The ride skips both samples. A repeating pore tile supplies smaller variations in one sample and its mipmaps average out at riding distance. The fine hairline shares the brows and lashes mesh. The separate irises and corneas still draw only on the beach. Nearby triangles shade the nostrils, lips, ears and jaw in the resting mesh. This shade moves with the face but cannot follow a changing gap. Pores and short creases break up the reflection on the nose, forehead and upper cheeks. At riding distance the colour and the larger shadows survive, while individual pores disappear.

With the same wave 0 setup, the objects pass took 0.459 ms before the skin changes and 0.485 ms after (median of 16 runs each, four per surfer). The largest increase in any surfer's median was 0.029 ms for Sal. Other Chromium sessions were drawing at the same time, so whole-frame timings varied widely. In a separate pair of runs with the GPU otherwise idle, Maya took 7.58 ms for the whole picture in both builds. The mean frame interval after the changes was 16.67 ms.

Flat water streaks, seams and folds share the existing body maps. In full detail, spray from turns, falls and barrel cover leaves a moving sheen that drains away. Light from below takes on the colour of the water. The simple ride skips the moving layer. Maya’s and Sal’s locks follow the shape of the head from hairline to crown. The beard moves with the face on the same mesh as the lashes. Maya's ponytail gathers into nine locks that bend at different points and separate at the tips.

For the full figure, eleven tapered capsules on the skeleton estimate how much sky reaches the skin and clothing. The sun still casts a shadow from the mesh. The board and tail pad shade under the heels and toes. Folds and muscle relief share the existing maps and deepen with joint bends. The light from the wave is an estimate based on direction and cover. It cannot pick up the exact colour of nearby foam.

On the beach, short hairs follow the scalp triangles at the hairline. A second draw blends loose strands over the denser locks. The strands share a texture and draw in a fixed order, so overlapping curls can still look flat. On the wave, one draw keeps the larger clumps and the change in colour from root to tip.

## Spray and the board's track

A thin wash climbs the low rail and spills round the fins into the track. Each row of the spray sheet leaves the wet rail with the local current and a push from the turn. The sheet and the drops follow the same paths under gravity and air drag. The foam texture opens gaps between strands as they spread. Where the larger drops hit the moving face they leave a short ripple and flecks of foam. Sunlight through the wave and the share of open sky above the rider colour the spray.

The board smooths a strip of water between two narrow trails of bubbles. As the ripples return, loose bubbles fill some of the gaps. The marks move up the face with the water and fade over a few seconds. All of this runs in the renderer.

## Limits of the lighting model

The photographed [HDR sky](../src/render/sky/LICENCE.md) supplies the environment lighting. The water uses a local planar reflection of the rider and board, distorted by the ripples. The curved wave's self-reflection uses the baked directions of the open sky and a colour estimate for the wall. The board and wetsuit reflect a prefiltered environment. These approximations can miss reflections beneath a curling lip. The shore is a distant part of the sky backdrop.
