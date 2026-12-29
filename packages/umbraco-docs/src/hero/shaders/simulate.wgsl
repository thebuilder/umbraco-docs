// One thread per particle: places it on the logo, runs the intro swirl and the change from one logo
// to the next, turns and lights the logo like a solid object, then applies the parallax and the
// pointer spring and writes the sprite particles.wgsl draws.
//
// View space is y up from -1 to 1 and x from -aspect to aspect. Logo positions are pixels of the
// rasterized logo, y down; field.ts builds them.

struct Particle {
  // position on the logo, height above its plane (depth, for dust), kind (1 logo, 2 dust)
  a: vec4f,
  // seed, size in px, phase, sparkle
  b: vec4f,
  // linear color, brightness
  c: vec4f,
  // scattered start (-1..1)
  d: vec4f,
  // the surface's direction, y up
  e: vec4f,
}

struct Sprite {
  ndc: vec2f,
  size: f32,
  alpha: f32,
  emission: vec3f,
  pad: f32,
}

struct Params {
  // The logo's solid center, in logo pixels, and the next logo's.
  markCenter: vec2f,
  nextCenter: vec2f,
  // Where that center sits, in view units.
  markOffset: vec2f,
  pointer: vec2f,
  // How far the logo turns, in radians.
  tilt: vec2f,
  // Where the eye has moved to. The logo's plane holds still, so nearer dust slides against it
  // and farther dust drifts with it.
  pan: vec2f,
  aspect: f32,
  // View units per logo pixel, and the next logo's.
  markScale: f32,
  nextScale: f32,
  // 0 shows the logo, 1 the next one, and anything between is on its way.
  morph: f32,
  time: f32,
  dt: f32,
  intro: f32,
  dark: f32,
  pointerActive: f32,
  pixelRatio: f32,
  count: u32,
  // The share of the logo's particles drawn, less than 1 when the logo is small on screen.
  keep: f32,
  // Brightens the particles of a logo so large that they spread thin.
  gain: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read> nextParticles: array<Particle>;
@group(0) @binding(3) var<storage, read_write> motion: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> sprites: array<Sprite>;

const CAMERA = 2.6;
// How far the dust reaches in front of and behind the logo's plane.
const DUST_DEPTH = 1.6;
// How far each layer of dust reaches past the edges of the view, so the parallax never brings an
// edge into view.
const DUST_MARGIN = 0.25;

fn toView(point: vec2f, center: vec2f, scale: f32) -> vec2f {
  return (point - center) * vec2f(1.0, -1.0) * scale + params.markOffset;
}

fn rotate(v: vec2f, angle: f32) -> vec2f {
  let c = cos(angle);
  let s = sin(angle);
  return vec2f(v.x * c - v.y * s, v.x * s + v.y * c);
}

fn turn(v: vec3f) -> vec3f {
  let cy = cos(params.tilt.x);
  let sy = sin(params.tilt.x);
  let turned = vec3f(v.x * cy + v.z * sy, v.y, -v.x * sy + v.z * cy);
  let cx = cos(params.tilt.y);
  let sx = sin(params.tilt.y);
  return vec3f(turned.x, turned.y * cx - turned.z * sx, turned.y * sx + turned.z * cx);
}

fn smootherstep(x: f32) -> f32 {
  let t = clamp(x, 0.0, 1.0);
  return t * t * t * (t * (t * 6.0 - 15.0) + 10.0);
}

@compute @workgroup_size(64)
fn cs_main(@builtin(global_invocation_id) gid: vec3u) {
  let index = gid.x;
  if (index >= params.count) {
    return;
  }
  let particle = particles[index];
  let next = nextParticles[index];
  let isDust = particle.a.w > 1.5;
  // A small logo draws only some of its particles, picked evenly by index, so its surface keeps
  // its grain instead of packing into a flat glow. The dust fills the screen, so it all stays.
  if (!isDust && fract(f32(index) * 0.618034) >= params.keep) {
    sprites[index] = Sprite(vec2f(0.0), 0.0, 0.0, vec3f(0.0), 0.0);
    return;
  }
  let seed = particle.b.x;
  let phase = particle.b.z;
  let sparkle = particle.b.w;
  let t = params.time;

  var p: vec3f;
  var color: vec3f;
  var pivot = vec3f(0.0);
  var alpha = 1.0;
  var gain = 1.0;

  if (isDust) {
    // Dust rises slowly through the hero and wraps around, nearer motes faster. Each layer is
    // spread to fill the view at its own depth, so near and far dust are as dense on screen.
    let depth = particle.a.z;
    let z = (depth - 0.5) * DUST_DEPTH;
    let spread = (CAMERA - z) / CAMERA;
    let rise = fract((particle.d.y + 1.0) * 0.5 + t * (0.004 + depth * 0.01)) * 2.0 - 1.0;
    let sway = sin(t * 0.21 + phase) * 0.025;
    p = vec3f(
      (particle.d.x * (params.aspect + DUST_MARGIN) + sway) * spread,
      rise * (1.0 + DUST_MARGIN) * spread,
      z,
    );
    // Fades out and back in past the top and bottom of the view, where the motes wrap around.
    alpha = smoothstep(1.0, 0.92, abs(rise)) * smoothstep(0.0, 0.6, params.intro);
    color = mix(particle.c.rgb, next.c.rgb, smoothstep(0.0, 1.0, params.morph));
  } else {
    // A little life even at rest.
    let drift = vec2f(sin(t * 0.63 + phase), cos(t * 0.49 + phase * 1.7)) * 0.2;
    let here = vec3f(toView(particle.a.xy + drift, params.markCenter, params.markScale), particle.a.z * params.markScale);
    let there = vec3f(toView(next.a.xy + drift, params.nextCenter, params.nextScale), next.a.z * params.nextScale);
    // From one logo to the next, the change sweeps across from left to right, and each particle
    // takes a loose, curling path through the air between them.
    let across = clamp((here.x - params.markOffset.x) * 0.28 + 0.5, 0.0, 1.0);
    let moved = smootherstep(params.morph * 1.7 - across * 0.45 - seed * 0.25);
    let adrift = moved * (1.0 - moved) * 4.0;
    var settled = mix(here, there, moved);
    let curl = vec2f(sin(settled.y * 3.1 + phase * 0.3 + t * 0.5), cos(settled.x * 2.7 + phase * 0.3 - t * 0.4));
    settled += vec3f(curl * 0.16, (seed - 0.4) * 0.9) * adrift;

    // Intro: every particle starts somewhere in the sky and swirls onto the logo, staggered.
    let pull = smootherstep((params.intro - seed * 0.38) / 0.56);
    let sky = vec3f(particle.d.x * params.aspect * 1.1, particle.d.y * 1.1, (seed - 0.5) * 1.6);
    let orbit = vec3f(rotate(sky.xy, (1.0 - pull) * (1.1 + seed * 1.4)), sky.z);
    pivot = vec3f(params.markOffset, 0.0);
    p = turn(mix(orbit, settled, pull) - pivot);
    alpha = mix(0.6, 1.0, pull) * smoothstep(0.0, 0.1, params.intro + seed * 0.05);

    // Light the settled logo like a solid: a lamp up to the left that drifts slowly and comes to
    // the pointer, a highlight, and an edge that catches the light on dark and falls into shade
    // on light. A particle in the air has no surface, so it shows its plain color.
    let normal = turn(normalize(mix(particle.e.xyz, next.e.xyz, moved) + vec3f(0.0, 0.0, 1e-3)));
    let eye = normalize(vec3f(-p.xy, CAMERA - p.z));
    let resting = vec2f(-0.55 + 0.35 * sin(t * 0.35), 0.75);
    let lamp = normalize(vec3f(mix(resting, (params.pointer - params.markOffset - p.xy) * 1.4, params.pointerActive * 0.75), 0.75));
    let facing = dot(normal, eye);
    let diffuse = max(dot(normal, lamp), 0.0);
    let highlight = pow(max(dot(normal, normalize(lamp + eye)), 0.0), 38.0);
    let edge = pow(1.0 - clamp(facing, 0.0, 1.0), 2.6);
    let shade = mix(0.72 + 0.42 * diffuse - 0.25 * edge, 0.2 + 0.95 * diffuse + 0.75 * edge, params.dark);
    let surface = 1.0 - clamp(max(adrift, 1.0 - pull) * 1.4, 0.0, 1.0);
    color = mix(particle.c.rgb, next.c.rgb, moved);
    color *= mix(1.0, shade, surface);
    color += (color * 1.2 + vec3f(0.16)) * highlight * mix(0.7, 1.6, params.dark) * surface;
    // What faces away is behind the logo.
    alpha *= mix(0.5, smoothstep(-0.05, 0.12, facing), surface);
    gain = mix(1.0, params.gain, params.dark);
  }

  // Project from the moved eye, keeping the logo's plane in place: a particle shifts by the pan
  // times how much nearer or farther than that plane it is. Only the logo turns; the dust stays
  // upright, so it never swings like a plane.
  let perspective = CAMERA / max(CAMERA - p.z, 0.2);
  let screen = (p.xy - params.pan) * perspective + params.pan + pivot.xy;

  // The pointer pushes particles aside with a slight swirl; a spring brings them home.
  let state = motion[index];
  let away = screen + state.xy - params.pointer;
  let distance = length(away);
  let reach = exp(-distance * distance / 0.02) * params.pointerActive;
  let direction = away / max(distance, 1e-4);
  let push = (direction + vec2f(-direction.y, direction.x) * 0.45) * reach * select(2.2, 5.1, isDust);
  let dt = params.dt;
  var velocity = state.zw + (push - state.xy * 15.0) * dt;
  velocity *= exp(-dt * 4.2);
  let offset = state.xy + velocity * dt;
  motion[index] = vec4f(offset, velocity);
  let glow = min(length(velocity) * 0.8, 1.2) * params.dark;

  // Sparkles are points of light, so they only twinkle and stand out on dark. On light, where a
  // bright, pulsing one reads as a flickering blot, they match the rest.
  let lightSparkle = sparkle * (1.0 - params.dark);
  let twinkle = mix(1.0, 0.55 + 0.45 * sin(t * 2.3 + phase * 3.0), sparkle * params.dark);
  let brightness = mix(1.0, particle.c.w, params.dark) * twinkle * (1.0 + glow) * gain;
  // On dark, the brightest particles burn toward white.
  let hot = clamp((sparkle * 0.3 + glow * 0.08) * params.dark, 0.0, 0.5);

  let ndc = (screen + offset) / vec2f(params.aspect, 1.0);
  let size = particle.b.y * params.pixelRatio * perspective * mix(1.0, 0.55, lightSparkle);
  sprites[index] = Sprite(ndc, size, alpha, mix(color, vec3f(1.0), hot) * brightness, 0.0);
}
