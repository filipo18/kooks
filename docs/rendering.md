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

## What changes with quality

The renderer starts at full resolution, capped at 1080p worth of pixels. Sustained late frames reduce scene resolution to 85%, then 70% per axis. The next step removes fine ripple detail and motion blur. The lowest setting draws at 60% per axis with simplified figures and surface foam in place of volumetric foam. Bloom is disabled there. Temporal reconstruction still runs at the output resolution. **Lighter picture** selects the lowest setting directly.

Reduced motion turns off velocity blur at any quality. The temporal filter keeps an unblurred history, reset on restarts, size changes and time discontinuities. The shutter integrates up to 5 ms of motion and rejects samples across depth changes.

## Limits of the lighting model

The photographed [HDR sky](../src/render/sky/LICENCE.md) supplies the environment lighting. The water uses a local planar reflection of the rider and board, distorted by the ripples. The curved wave's self-reflection uses the baked directions of the open sky and a colour estimate for the wall. The board and wetsuit reflect a prefiltered environment. These approximations can miss reflections beneath a curling lip. The shore is a distant part of the sky backdrop.
