// Draws sprites from simulate.wgsl as soft round points. Additive blending stacks them into
// an HDR scene, so dense parts of the mark glow brighter than their particles alone.

struct Sprite {
  ndc: vec2f,
  size: f32,
  alpha: f32,
  emission: vec3f,
  // 1 draws a cross of light, -1 a star in front of the logo.
  look: f32,
}

struct View {
  resolution: vec2f,
  // Which particles to draw: from this one on, and every how many.
  first: u32,
  step: u32,
  // 1 draws only what is in front of the logo, 0 only the rest.
  front: f32,
  // Scales the points. The logo's cover uses fewer, larger ones.
  scale: f32,
}

@group(0) @binding(0) var<storage, read> sprites: array<Sprite>;
@group(0) @binding(1) var<uniform> view: View;

struct VertexOut {
  @builtin(position) position: vec4f,
  @location(0) local: vec2f,
  @location(1) emission: vec3f,
  @location(2) alpha: f32,
  @location(3) coverage: f32,
  @location(4) spike: f32,
}

@vertex fn vs_main(@builtin(vertex_index) vertex: u32, @builtin(instance_index) instance: u32) -> VertexOut {
  var corners = array<vec2f, 6>(
    vec2f(-1.0, -1.0), vec2f(1.0, -1.0), vec2f(-1.0, 1.0),
    vec2f(-1.0, 1.0), vec2f(1.0, -1.0), vec2f(1.0, 1.0),
  );
  let corner = corners[vertex];
  let sprite = sprites[view.first + instance * view.step];
  var out: VertexOut;
  out.local = corner;
  out.emission = sprite.emission;
  out.alpha = sprite.alpha;
  out.spike = max(sprite.look, 0.0);
  if (sprite.alpha <= 0.0 || (sprite.look < 0.0) != (view.front > 0.5)) {
    out.position = vec4f(2.0, 2.0, 0.0, 1.0);
    return out;
  }
  // Points under 5 px keep a 5 px quad and dim instead. A narrower falloff, sampled at pixel
  // centers, swings in brightness as the point drifts across the grid, which flickers, most of
  // all as ink in light mode.
  let quad = max(sprite.size * view.scale, 5.0);
  out.coverage = (sprite.size * sprite.size * view.scale * view.scale) / (quad * quad);
  out.position = vec4f(sprite.ndc + corner * quad / view.resolution, 0.0, 1.0);
  return out;
}

@fragment fn fs_main(in: VertexOut) -> @location(0) vec4f {
  let r = length(in.local);
  let edge = 1.0 - smoothstep(0.85, 1.0, r);
  let round = exp(-r * r * 4.5);
  // A bright star: a small core and four thin rays.
  let far = abs(in.local);
  let rays = exp(-far.x * 26.0 - far.y * 4.5) + exp(-far.y * 26.0 - far.x * 4.5);
  let star = exp(-r * r * 90.0) + rays * 0.45;
  let falloff = mix(round, star, in.spike) * edge;
  let weight = falloff * in.alpha * in.coverage;
  if (weight <= 0.0) {
    discard;
  }
  return vec4f(in.emission * weight, weight);
}
