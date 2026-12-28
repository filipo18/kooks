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
- `targets/cheek`, `chin`, `eyes`, `head`, `mouth` and `expression/units` for
  the faces, including lid closure. The exact names and amounts are in
  `portrait` and `make` in the script.

The shoulders, hands and feet are shaped from the same mesh and joints in
`scripts/shape.ts`. The cloth panels, linings and hems are cut from that mesh
in `scripts/clothes.ts`. The drawstring, seams, surface textures, hair paths,
lashes, skin and eyes are drawn in code.

The same command writes `strands.rgba`. The eight pictures are original
procedural drawings made by `scripts/strands.ts`, shared by all four surfers.
They need no downloaded hair assets. The guides in each body and the beard
and stubble in `facialHair.ts` use the CC0 scalp and face surfaces above.
