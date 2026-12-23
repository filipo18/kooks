/** Foam lying on the water: how much of each spot it covers, its relief, and how milky the bubbles make the water under it. */
export const FOAM = /* glsl */ `
uniform sampler2D foamTile;
uniform float oldFoam;
struct Foam { float cover; float thick; float milk; vec2 slope; };
Foam foamAt(vec2 water, float amount, float steep, float ahead, float s, float up) {
  // Never the same tile twice at the same size and angle, so its repeat stays hidden.
  mat2 turn = mat2(0.829, 0.559, -0.559, 0.829);
  vec2 a = water / 4.3;
  vec2 b = turn * water / 11.7;
  vec4 near = texture(foamTile, a);
  vec4 wide = texture(foamTile, b + 0.37);
  float patches = texture(foamTile, water / 61.0).a * 0.6 + wide.a * 0.4;
  // Left over from the waves before: rafts and trails on the flat, thinned out where the face stretches them.
  float raft = smoothstep(0.44, 0.62, patches);
  float left = oldFoam * raft * mix(1.0, 0.62, steep) * (1.0 - 0.85 * smoothstep(-0.2, -3.0, ahead) * smoothstep(-7.0, 0.0, s));
  float much = max(amount, left);
  float net = near.r * 0.62 + wide.r * 0.38;
  float edge = mix(0.86, 0.16, pow(much, 0.7));
  float body = smoothstep(edge, edge + 0.16, net + 0.10 * (near.g - 0.5));
  // Old foam is full of small holes. Fresh foam is not.
  float holes = smoothstep(0.30, 0.62, near.g + 0.55 * much);
  Foam f;
  f.cover = body * mix(holes, 1.0, sat(much * 1.4 - 0.5)) * smoothstep(0.02, 0.10, much);
  f.thick = sat(body * (0.25 + 0.9 * much));
  f.milk = sat(much * 1.15) * (0.35 + 0.65 * smoothstep(edge - 0.32, edge + 0.1, net));
  // Relief from how the froth rises and falls between neighbouring pixels of the tile.
  vec2 step = vec2(0.006, 0.0);
  float here = near.b + 0.5 * net;
  float dz = texture(foamTile, a + step.xy).b + 0.5 * texture(foamTile, a + step.xy).r - near.b - 0.5 * near.r;
  float dx = texture(foamTile, a + step.yx).b + 0.5 * texture(foamTile, a + step.yx).r - near.b - 0.5 * near.r;
  f.slope = vec2(dz, dx) * 1.7 * f.thick;
  return f;
}
/** Froth is a heap of tiny mirrors: white, lit by sun and sky, and lit through a little from behind. */
vec3 foamLight(vec3 n, vec3 toEye, vec3 sunHere, float open, float thick) {
  float wrap = sat((dot(n, sun) + 0.25) / 1.25);
  float behind = 0.18 * sat(dot(-toEye, sun)) * (1.0 - 0.6 * thick);
  return 0.82 / PI * (sunHere * (wrap + behind) + skylight(n) * open);
}
`;
