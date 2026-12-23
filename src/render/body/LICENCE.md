# The surfer's body

`surfer.bin` is made by `scripts/makeSurfer.ts` from MakeHuman's base mesh, shape targets, skeleton and weights
(https://github.com/makehumancommunity/makehuman, folder `makehuman/data`). MakeHuman releases these under
CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/): no rights reserved, no credit needed. The body is a mix of
MakeHuman's general shapes, not a real person. MakeHuman's program code has another licence, and none of it is used here.

Files needed to make it again, all in one folder:

- `3dobjs/base.obj`
- `rigs/default.mhskel` and `rigs/default_weights.mhw`
- `targets/macrodetails/`: `caucasian-male-young`, `universal-male-young-averagemuscle-averageweight`,
  `universal-male-young-maxmuscle-averageweight`, `universal-male-young-averagemuscle-minweight`,
  `universal-male-young-maxmuscle-minweight`
- `targets/macrodetails/proportions/`: `male-young-averagemuscle-averageweight-idealproportions`,
  `male-young-maxmuscle-averageweight-idealproportions`
- `targets/head/head-oval`, `targets/expression/units/caucasian/eye-left-slit` and `eye-right-slit`

The suit, the skin and everything on them are drawn in code, in `skin.ts` and `../shaders/suit.ts`.
