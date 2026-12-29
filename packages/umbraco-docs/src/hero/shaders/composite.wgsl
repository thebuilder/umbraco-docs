// Combines the particles and their bloom into the transparent canvas. On dark the result is light,
// tone mapped and added over the page. On light it is the particles' own shaded colors, laid over white.
// Either way it steps back behind the hero text and dissolves into the page at the bottom.

import { linearToSrgb3 } from "@vgpu/wgsl-std/color";

struct Params {
  // The hero text's box, in uv.
  textMin: vec2f,
  textMax: vec2f,
  dark: f32,
  exposure: f32,
  bloom: f32,
  textDim: f32,
  // 1 fades out toward the bottom edge, into the page below; 0 keeps the full frame.
  fade: f32,
}

// Light mode dims a little less behind the text: dark text keeps its contrast over pale colors.
const LIGHT_TEXT_DIM = 0.8;
// How fast overlapping particles close into a solid surface on light.
const COVER = 6.0;

@group(0) @binding(0) var scene: texture_2d<f32>;
@group(0) @binding(1) var bloomNear: texture_2d<f32>;
@group(0) @binding(2) var bloomFar: texture_2d<f32>;
@group(0) @binding(3) var haze: texture_2d<f32>;
@group(0) @binding(4) var samp: sampler;
@group(0) @binding(5) var<uniform> params: Params;

fn boxMask(uv: vec2f, lo: vec2f, hi: vec2f, feather: f32) -> f32 {
  let inside = smoothstep(lo - feather, lo + feather, uv) * (1.0 - smoothstep(hi - feather, hi + feather, uv));
  return inside.x * inside.y;
}

@fragment fn fs_main(@location(0) uv: vec2f) -> @location(0) vec4f {
  let drawn = textureSampleLevel(scene, samp, uv, 0.0);
  let glow = textureSampleLevel(bloomNear, samp, uv, 0.0).rgb * 0.55 + textureSampleLevel(bloomFar, samp, uv, 0.0).rgb * 0.8;
  var light = (drawn.rgb + glow * params.bloom) * params.exposure;
  light += textureSampleLevel(haze, samp, uv, 0.0).rgb;
  // Overlapping hues add up toward lavender; push them back apart so the gradient stays vivid.
  let grey = dot(light, vec3f(0.2126, 0.7152, 0.0722));
  light = max(mix(vec3f(grey), light, 1.35), vec3f(0.0));

  let dim = params.textDim * mix(LIGHT_TEXT_DIM, 1.0, params.dark);
  let mask = (1.0 - dim * boxMask(uv, params.textMin, params.textMax, 0.1))
    * (1.0 - params.fade * smoothstep(0.72, 1.0, uv.y));

  // Dark: light over the page. A per-channel exponential keeps the brand hues saturated where a
  // filmic curve would wash them toward white.
  let shown = linearToSrgb3(1.0 - exp(-light));
  let lightAlpha = clamp(max(shown.r, max(shown.g, shown.b)), 0.0, 1.0);
  let onDark = vec4f(shown, lightAlpha);

  // Light: the average color of the particles here, as solid as they are dense. No bloom, which on
  // white would be a smudge.
  let surface = linearToSrgb3(clamp(drawn.rgb / max(drawn.a, 1e-4), vec3f(0.0), vec3f(1.0)));
  let cover = 1.0 - exp(-drawn.a * COVER);
  let onLight = vec4f(surface * cover, cover);

  return mix(onLight, onDark, params.dark) * mask;
}
