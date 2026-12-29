// One thread per particle: places it on the logo, in the galaxy around it or in the sky, runs the
// intro swirl, turns and lights the logo like a solid object, then applies the parallax, the pointer
// and the shock wave of a tap, and writes the sprite particles.wgsl draws.
//
// View space is y up from -1 to 1 and x from -aspect to aspect. Logo positions are pixels of the
// rasterized logo, y down; field.ts builds them.

struct Particle {
  // Kind (w) 1 is the logo: position on it and height above its plane. 2 is a star: z is its depth.
  // 3 and 4 are the galaxy's stars and gas: radius, angle and height on its disc.
  a: vec4f,
  // seed, size (px; a share of the galaxy, for gas), phase, sparkle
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
  // 1 draws a cross of light, -1 a star in front of the logo.
  look: f32,
}

struct Params {
  // The logo's solid center, in logo pixels.
  markCenter: vec2f,
  // Where that center sits, in view units.
  markOffset: vec2f,
  pointer: vec2f,
  // How far the logo turns, in radians.
  tilt: vec2f,
  // How far the galaxy's disc leans with the logo, in radians.
  lean: vec2f,
  // Where the eye has moved to. The logo's plane holds still, so nearer stars slides against it
  // and farther stars drifts with it.
  pan: vec2f,
  aspect: f32,
  // View units per logo pixel.
  markScale: f32,
  // The galaxy's radius in view units, and how far it has turned, in radians.
  galaxyRadius: f32,
  galaxyTurn: f32,
  // Where a tap landed, how many seconds ago, and how strong it was.
  pulse: vec4f,
  time: f32,
  dt: f32,
  intro: f32,
  dark: f32,
  pointerActive: f32,
  pixelRatio: f32,
  // The view's height, in screen pixels.
  viewHeight: f32,
  count: u32,
  // The share of the logo's particles drawn, less than 1 when the logo is small on screen.
  keep: f32,
  // Brightens the particles of a logo so large that they spread thin.
  gain: f32,
}

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> motion: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> sprites: array<Sprite>;

const CAMERA = 2.6;
// How much thicker the logo is than its relief, so it holds up when it turns on its side.
const THICKNESS = 1.5;
// How far the galaxy's disc leans away from the reader and to the side, in radians.
const DISC_LEAN = 1.17;
const DISC_ROLL = 0.38;
// How far the stars reaches in front of and behind the logo's plane.
const SKY_DEPTH = 1.6;
// How far each layer of stars reaches past the edges of the view, so the parallax never brings an
// edge into view.
const SKY_MARGIN = 0.25;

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
  let kind = particle.a.w;
  let isLogo = kind < 1.5;
  let isStar = kind > 1.5 && kind < 2.5;
  let isGas = kind > 3.5;
  // A small logo draws only some of its particles, picked evenly by index, so its surface keeps
  // its grain instead of packing into a flat glow. So does the galaxy, which is sized after it. The
  // sky fills the screen, so its stars all stay.
  if (!isStar && !isGas && fract(f32(index) * 0.618034) >= params.keep) {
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

  var size = particle.b.y * params.pixelRatio;

  if (isStar) {
    // Stars drift slowly through the hero and wrap around, nearer ones faster. Each layer is
    // spread to fill the view at its own depth, so near and far stars are as dense on screen.
    let depth = particle.a.z;
    let z = (depth - 0.5) * SKY_DEPTH;
    let spread = (CAMERA - z) / CAMERA;
    let rise = fract((particle.d.y + 1.0) * 0.5 + t * (0.001 + depth * 0.004)) * 2.0 - 1.0;
    p = vec3f(particle.d.x * (params.aspect + SKY_MARGIN) * spread, rise * (1.0 + SKY_MARGIN) * spread, z);
    // Fades out and back in past the top and bottom of the view, where the stars wrap around.
    alpha = smoothstep(1.0, 0.92, abs(rise)) * smoothstep(0.0, 0.6, params.intro);
    color = particle.c.rgb;
    // Stars twinkle, each at its own pace.
    gain = mix(1.0, 0.72 + 0.28 * sin(t * (0.7 + seed * 1.6) + phase), params.dark);
  } else if (!isLogo) {
    // The galaxy winds out from the logo in the intro, then turns as one.
    let grown = smootherstep((params.intro - particle.a.x * 0.3) / 0.7);
    let radius = particle.a.x * mix(0.35, 1.0, grown) * params.galaxyRadius;
    let around = particle.a.y - params.galaxyTurn - (1.0 - grown) * 2.6;
    let disc = vec3f(cos(around) * radius, particle.a.z * params.galaxyRadius, sin(around) * radius);
    // The reader sees the disc from above, and it leans a little with the logo.
    let lean = DISC_LEAN + params.lean.y;
    let tipped = vec3f(disc.x, disc.z * cos(lean) + disc.y * sin(lean), disc.z * -sin(lean) + disc.y * cos(lean));
    let rolled = rotate(tipped.xy, DISC_ROLL + params.lean.x);
    pivot = vec3f(params.markOffset, 0.0);
    // Near stars pass in front of the logo, but none comes close to the eye.
    p = vec3f(rolled, -tipped.z * 0.7);
    // Its edge thins out into the sky. On light, where stars are ink, it stays faint.
    alpha = grown * (1.0 - smoothstep(0.75, 1.25, particle.a.x)) * mix(0.5, 1.0, params.dark);
    color = particle.c.rgb;
    // Pale stars in front of the logo would read as holes in it on light.
    alpha *= mix(1.0 - step(0.0, p.z), 1.0, params.dark);
    if (isGas) {
      size = particle.b.y * params.galaxyRadius * params.viewHeight * 0.5;
      alpha = grown * (1.0 - smoothstep(0.75, 1.25, particle.a.x)) * mix(0.007, 0.043, params.dark);
    }
  } else {
    // A little life even at rest.
    let drift = vec2f(sin(t * 0.63 + phase), cos(t * 0.49 + phase * 1.7)) * 0.2;
    var settled = vec3f(toView(particle.a.xy + drift, params.markCenter, params.markScale), particle.a.z * params.markScale * THICKNESS);
    pivot = vec3f(params.markOffset, 0.0);
    var normal = turn(normalize(particle.e.xyz * vec3f(THICKNESS, THICKNESS, 1.0) + vec3f(0.0, 0.0, 1e-3)));
    var solid = turn(settled - pivot);
    // The logo's back mirrors its front. A particle that turns away moves over to the other side, so
    // the side in view always has them all, however far the logo has turned.
    if (dot(normal, vec3f(-solid.xy, CAMERA - solid.z)) < 0.0) {
      let mirror = vec3f(1.0, 1.0, -1.0);
      normal = turn(normalize(particle.e.xyz * vec3f(THICKNESS, THICKNESS, -1.0)));
      solid = turn((settled - pivot) * mirror);
    }

    // Intro: every particle starts somewhere in the sky and swirls onto the logo, staggered.
    let pull = smootherstep((params.intro - seed * 0.38) / 0.56);
    let sky = vec3f(particle.d.x * params.aspect * 1.1, particle.d.y * 1.1, (seed - 0.5) * 1.6);
    let orbit = vec3f(rotate(sky.xy, (1.0 - pull) * (1.1 + seed * 1.4)), sky.z);
    p = mix(orbit - pivot, solid, pull);
    alpha = mix(0.6, 1.0, pull) * smoothstep(0.0, 0.1, params.intro + seed * 0.05);

    // Light the settled logo like a solid: a lamp up to the left that drifts slowly and comes to
    // the pointer, a highlight, and an edge that catches the light on dark and falls into shade
    // on light. A particle in the air has no surface, so it shows its plain color.
    let eye = normalize(vec3f(-p.xy, CAMERA - p.z));
    let resting = vec2f(-0.55 + 0.35 * sin(t * 0.35), 0.75);
    let lamp = normalize(vec3f(mix(resting, (params.pointer - params.markOffset - p.xy) * 1.4, params.pointerActive * 0.75), 0.75));
    let facing = dot(normal, eye);
    let diffuse = max(dot(normal, lamp), 0.0);
    let highlight = pow(max(dot(normal, normalize(lamp + eye)), 0.0), 38.0);
    let edge = pow(1.0 - clamp(facing, 0.0, 1.0), 2.6);
    let shade = mix(0.72 + 0.42 * diffuse - 0.25 * edge, 0.2 + 0.95 * diffuse + 0.75 * edge, params.dark);
    let surface = 1.0 - clamp((1.0 - pull) * 1.4, 0.0, 1.0);
    color = particle.c.rgb * mix(1.0, shade, surface);
    color += (color * 1.2 + vec3f(0.16)) * highlight * mix(0.7, 1.6, params.dark) * surface;
    // What faces away is behind the logo.
    // Slopes hold more particles, so each counts for less seen from the
    // side, and the surface is equally bright from every angle.
    alpha *= mix(0.5, smoothstep(-0.05, 0.12, facing) * mix(0.3, 1.0, clamp(facing, 0.0, 1.0)), surface);
    gain = mix(1.0, params.gain, params.dark);
  }

  // Project from the moved eye, keeping the logo's plane in place: a particle shifts by the pan
  // times how much nearer or farther than that plane it is. Only the logo and the galaxy turn;
  // the sky stays upright, so it never swings like a plane.
  let perspective = CAMERA / max(CAMERA - p.z, 0.2);
  let screen = (p.xy - params.pan) * perspective + params.pan + pivot.xy;

  // The pointer pushes particles aside with a slight swirl; a spring brings them home.
  let state = motion[index];
  let away = screen + state.xy - params.pointer;
  let distance = length(away);
  let reach = exp(-distance * distance / 0.02) * params.pointerActive;
  let direction = away / max(distance, 1e-4);
  var push = (direction + vec2f(-direction.y, direction.x) * 0.45) * reach * select(5.1, 2.6, isLogo);
  // A tap sends a ring outward that throws every particle it passes, each a little differently.
  let outward = screen - params.pulse.xy;
  let reached = length(outward);
  let ring = exp(-pow((reached - params.pulse.z * 1.9) / 0.1, 2.0)) * exp(-params.pulse.z * 1.7) * params.pulse.w;
  let thrown = outward / max(reached, 1e-3) + vec2f(sin(phase * 5.0), cos(phase * 7.0)) * 0.8;
  push += thrown * ring * (14.0 + 26.0 * seed) * select(1.0, 0.0, isGas);
  let dt = params.dt;
  var velocity = state.zw + (push - state.xy * 15.0) * dt;
  velocity *= exp(-dt * 4.2);
  let offset = state.xy + velocity * dt;
  motion[index] = vec4f(offset, velocity);
  let glow = min(length(velocity) * 0.8, 1.2) * params.dark;

  // Sparkles are points of light, so they only twinkle and stand out on dark. On light, where a
  // bright, pulsing one reads as a flickering blot, they match the rest.
  let lightSparkle = sparkle * (1.0 - params.dark);
  let twinkle = mix(1.0, 0.55 + 0.45 * sin(t * 2.3 + phase * 3.0), sparkle * params.dark * select(0.0, 1.0, isLogo));
  let brightness = mix(1.0, particle.c.w, params.dark) * twinkle * (1.0 + glow) * gain;
  // On dark, the brightest particles burn toward white.
  let hot = clamp((sparkle * 0.3 + glow * 0.08) * params.dark, 0.0, 0.5);

  let ndc = (screen + offset) / vec2f(params.aspect, 1.0);
  size *= perspective * mix(1.0, 0.55, lightSparkle);
  // The cross of light is wider than the star itself.
  // The core stays behind the logo, so it doesn't cover its middle.
  let inFront = kind > 2.5 && !isGas && p.z > 0.0 && particle.a.x > 0.25;
  let spike = select(0.0, sparkle * params.dark, isStar);
  size *= 1.0 + spike * 9.0;
  sprites[index] = Sprite(ndc, size, alpha, mix(color, vec3f(1.0), hot) * brightness, select(spike, -1.0, inFront));
}
