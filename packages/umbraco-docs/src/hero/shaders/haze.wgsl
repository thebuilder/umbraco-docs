// Faint gas along the band of stars, split by a darker lane. Like the stars, it leaves the logo clear.
// It is soft, so it is drawn at a quarter of the resolution. Only composite.wgsl's dark side shows it:
// on white it would look like a stain.

struct Haze {
  aspect: f32,
  intro: f32,
  // The haze's colors, from the logo's two sides.
  tintLeft: vec3f,
  tintRight: vec3f,
  pan: vec2f,
  // The logo's center and its larger half-size, in view units.
  markOffset: vec2f,
  markRadius: f32,
}

@group(0) @binding(0) var<uniform> params: Haze;

// The band of stars, as simulate.wgsl places it: its slope, its width as seen, and how far it follows the eye.
const BAND_SLOPE = 0.5;
const BAND_WIDTH = 0.62;
const BAND_FOLLOW = 0.26;
const HAZE = 0.2;

fn hash(cell: vec2f) -> f32 {
  let q = fract(vec3f(cell.xyx) * 0.1031);
  let r = q + dot(q, q.yzx + 33.33);
  return fract((r.x + r.y) * r.z);
}

fn noise(p: vec2f) -> f32 {
  let cell = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(cell), hash(cell + vec2f(1.0, 0.0)), u.x),
    mix(hash(cell + vec2f(0.0, 1.0)), hash(cell + vec2f(1.0, 1.0)), u.x),
    u.y,
  );
}

fn wisps(start: vec2f) -> f32 {
  var p = start;
  var sum = 0.0;
  var weight = 0.5;
  for (var i = 0; i < 5; i++) {
    sum += noise(p) * weight;
    p = vec2f(p.x * 1.6 - p.y * 1.2, p.x * 1.2 + p.y * 1.6) + 17.3;
    weight *= 0.5;
  }
  return sum;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let view = vec2f((uv.x * 2.0 - 1.0) * params.aspect, 1.0 - uv.y * 2.0);
  let clear = smoothstep(0.95, 2.1, length(view - params.markOffset) / params.markRadius);
  if (clear <= 0.0) {
    return vec4f(0.0);
  }
  let p = view - params.pan * BAND_FOLLOW;
  let c = cos(BAND_SLOPE);
  let s = sin(BAND_SLOPE);
  let band = vec2f(p.x * c + p.y * s, p.y * c - p.x * s);
  let warp = vec2f(wisps(band * 1.3 + 4.0), wisps(band * 1.3 + 31.0)) - 0.5;
  let across = band.y / BAND_WIDTH + warp.x * 0.9;
  let gas = smoothstep(0.3, 0.85, wisps(band * 2.2 + warp * 2.4 + 9.0)) * exp(-across * across * 1.6);
  let lane = 1.0 - 0.75 * smoothstep(0.42, 0.66, wisps(band * vec2f(1.6, 3.4) + warp * 1.8 + 50.0)) * exp(-across * across * 7.0);
  let tint = mix(params.tintLeft, params.tintRight, smoothstep(0.35, 0.65, wisps(band * 0.9 + warp + 70.0)));
  return vec4f(tint * gas * lane * clear * smoothstep(0.0, 0.8, params.intro) * HAZE, 1.0);
}
