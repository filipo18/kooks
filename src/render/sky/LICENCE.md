# The photographs above the breaks

Poly Haven releases [its assets](https://polyhaven.com/license) under [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). Checked 29 December 2026. All photographs are the Pure Sky editions.

| Folder | Photograph | By |
|---|---|---|
| nursery | [Kloofendal 28d Misty](https://polyhaven.com/a/kloofendal_28d_misty_puresky) | Jenelle van Heerden, processed by Greg Zaal |
| point | [Table Mountain 2](https://polyhaven.com/a/table_mountain_2_puresky) | Greg Zaal, sky edited by Jarod Guest |
| Here (the original beach, rope practice and the Jetty) | [Kloofendal 48d Partly Cloudy](https://polyhaven.com/a/kloofendal_48d_partly_cloudy_puresky) | Greg Zaal, sky edited by Jarod Guest |
| shelf | [Kloofendal 43d Clear](https://polyhaven.com/a/kloofendal_43d_clear_puresky) | Greg Zaal |
| widow | [Kloofendal Overcast](https://polyhaven.com/a/kloofendal_overcast_puresky) | Greg Zaal |
| lofoten | [Belfast Sunset](https://polyhaven.com/a/belfast_sunset_puresky) | Dimitrios Savva, processed by Greg Zaal, sky edited by Jarod Guest |

Download the 4K Radiance HDR file outside the repository. Run `node scripts/makeSky.ts /path/to/photo.hdr nursery 0.91` from the repository root, substituting the folder name. The original beach uses the 8K HDR and `node scripts/makeSky.ts /path/to/photo.hdr`.

The script turns the photo to the sun at that break, softens the photographed sun, adds the coast drawn by [shore.ts](shore.ts), and packs each sky into a detail map and a small brightness map. The original beach and the Jetty share both files. Their coast and the timber jetty are drawn in [the sky shader](../shaders/sky.ts).

For Lofoten use `node scripts/makeSky.ts /path/to/belfast_sunset_puresky_4k.hdr lofoten 0.90`. The sky stays clear of land. [makeLofoten.ts](../../../scripts/makeLofoten.ts) generates the separate relief map, including the snow, beach, boulders and wooden cabins, from original code. Run `node scripts/makeLofoten.ts` to rebuild it. No photograph of the islands is included.

## Lofoten Islands at night

The moon, stars and aurora are drawn by [the night shaders](../shaders/aurora.ts) and [the dome](../shaders/sky.ts). No photographs, video frames or external sky textures are included for these lights.
