# The four surfers

The mesh, weights, joints and shape targets are MakeHuman data, released under
[CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The source is
[makehuman/data at a8bc2d5](https://github.com/makehumancommunity/makehuman/tree/a8bc2d54ff0ac92e78ff71431b1023eda42bf482/makehuman/data).
No MakeHuman program code is used. The faces are blends of general shapes.

Run `node scripts/makeSurfer.ts /path/to/makehuman/data` to make `maya.bin`,
`teo.bin`, `noa.bin` and `sal.bin`. Keep the original directory layout.

- `3dobjs/base.obj`, `rigs/default.mhskel` and `rigs/default_weights.mhw`
- `targets/macrodetails` and its `proportions` folder for the female young,
  male young and male old shapes, with average or maximum muscle and minimum
  or average weight
- `targets/asym`, `cheek`, `chin`, `eyebrows`, `eyes`, `head`, `mouth` and `nose` for the faces
- `targets/expression/units/african` and `targets/expression/units/caucasian`
  for the eyelids, brows, nose and mouth. The individual target files record
  their September 2020 CC0 release. The blends are in `portrait` and `make`.
  The teeth are drawn in code.

The shoulders, hands and feet are shaped from the same mesh and joints in
`scripts/shape.ts`. The cloth panels, linings and hems are cut from that mesh
in `scripts/clothes.ts`. The drawstring, seams, surface textures, hair paths,
brows, lashes and eyes are drawn in code.

The same command writes `strands.rgba`. The eight pictures are original
procedural drawings made by `scripts/strands.ts`, shared by all four surfers.
They need no downloaded hair assets. The guides in each body and the beard
and stubble in `facialHair.ts` use the CC0 scalp and face surfaces above.

## Skin pictures

The [MakeHuman system assets](https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html)
list these four skins as CC0. Each matching material file in the pack also
records the September 2020 CC0 release.

| Surfer | File under `skins/` |
| --- | --- |
| Maya | `young_caucasian_female/young_lightskinned_female_diffuse.png` |
| Teo | `young_caucasian_male2/young_lightskinned_male_diffuse2.png` |
| Noa | `young_african_female/young_darkskinned_female_diffuse.png` |
| Sal | `old_caucasian_male/old_lightskinned_male_diffuse.png` |

Save the [CC0 pack](https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip)
as `system.zip` beside the `targets` folder, outside the project. Its SHA-256 is
`b542127a8e25547c7c29c19f2d1d2adb9a664c80396ecd694095dbc8028a0107`.
The command above also makes each surfer's WebP. It needs `unzip` and
Playwright Chromium (`pnpm exec playwright install chromium`). The generator
reads the four files directly from the archive and paints a plain skin tone over
covered triangles before saving. Keep the WebP and body file together when changing a
garment boundary.

The game derives colour, fine relief and roughness from these pictures.
The pore tile is drawn in code.
