// The particles that draw a logo. They sit on a rounded relief of the logo's solid shape, evenly
// spread, each with the surface's direction and the logo's color at that point, so the shader can
// light them like one solid object. Around it goes a spiral galaxy, and behind both a sky of stars.
// A seeded generator makes every load look the same.
// Everything here is plain data, so the browser and Node build the same field.

/** Floats per `Particle` in simulate.wgsl. */
export const PARTICLE_FLOATS = 20;
/** Floats per `Sprite` in simulate.wgsl and particles.wgsl. */
export const SPRITE_FLOATS = 8;

const KIND_LOGO = 1;
const KIND_STAR = 2;
const KIND_GALAXY = 3;
const KIND_GAS = 4;
// Pixels below this coverage are left out, so soft glow layers behind a logo don't form.
const SOLID_ALPHA = 0.6;
const LOGO_PARTICLES = 100_000;
const STARS = 3200;
const GALAXY = 34_000;
// Large, faint puffs along the arms, which fill the gaps between their stars.
const GAS = 520;
// How tightly the arms wind, and the share of the galaxy's stars that sit in its round core.
const ARM_WINDING = 2.3;
const CORE_SHARE = 0.16;
// How far in from its edges the logo is rounded, as a share of its larger side.
const BEVEL = 0.052;
const SPARKLES = 0.006;
// Steps of the R2 sequence, which spreads points evenly without lining them up in a grid.
const STEP_X = 0.7548776662466927;
const STEP_Y = 0.5698402909980532;
// A slope has more surface than its outline shows, so each point on it gets up to this many
// particles. Otherwise the logo would come apart when it turns.
const STEEPEST = 8;

/** RGBA pixels of the logo, as from `ImageData` or a raw decode. */
export interface LogoPixels {
  readonly data: Uint8ClampedArray | Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface ParticleField {
  readonly count: number;
  /** The logo's own particles, which come first. The rest are the galaxy and the sky. */
  readonly logoCount: number;
  readonly particles: Float32Array<ArrayBuffer>;
  /** The logo's solid bounds, in pixels. */
  readonly center: readonly [number, number];
  readonly size: readonly [number, number];
}

/** Work that pauses at each yield and returns its result at the end. */
type Steps<T> = Generator<undefined, T, undefined>;

/** Mulberry32: a tiny seeded generator, stable across reloads and platforms. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    let t = (state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), 1 | t);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 0x100000000;
  };
}

/** Each 8-bit sRGB channel value in linear light, worked out once rather than per particle. */
const SRGB_TO_LINEAR = Array.from({ length: 256 }, (_, channel) => {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});

/**
 * Each solid pixel's distance to the nearest pixel outside the shape: the exact Euclidean
 * transform (Felzenszwalb and Huttenlocher), one pass down the columns and one along the rows.
 */
function* edgeDistance(solid: Uint8Array, width: number, height: number): Steps<Float32Array> {
  const far = 1e12;
  const longest = Math.max(width, height);
  const line = new Float64Array(longest);
  const sites = new Int32Array(longest);
  const bounds = new Float64Array(longest + 1);
  const squared = Float64Array.from(solid, (inside) => (inside ? far : 0));
  const pass = (start: number, step: number, length: number) => {
    for (let q = 0; q < length; q++) line[q] = squared[start + q * step]!;
    let k = 0;
    sites[0] = 0;
    bounds[0] = -far;
    bounds[1] = far;
    for (let q = 1; q < length; q++) {
      let meet: number;
      for (;;) {
        const p = sites[k]!;
        meet = (line[q]! + q * q - (line[p]! + p * p)) / (2 * (q - p));
        if (k === 0 || meet > bounds[k]!) break;
        k--;
      }
      if (meet > bounds[k]!) k++;
      sites[k] = q;
      bounds[k] = k === 0 ? -far : meet;
      bounds[k + 1] = far;
    }
    k = 0;
    for (let q = 0; q < length; q++) {
      while (bounds[k + 1]! < q) k++;
      const p = sites[k]!;
      squared[start + q * step] = (q - p) ** 2 + line[p]!;
    }
  };
  for (let x = 0; x < width; x++) {
    pass(x, width, height);
    if (x % 16 === 0) yield undefined;
  }
  for (let y = 0; y < height; y++) {
    pass(y * width, 1, width);
    if (y % 16 === 0) yield undefined;
  }
  return Float32Array.from(squared, Math.sqrt);
}

/** The height of the relief at each pixel: a quarter circle in from every edge, then flat. */
function* relief(solid: Uint8Array, width: number, height: number, bevel: number): Steps<Float32Array> {
  let heights = (yield* edgeDistance(solid, width, height)).map((distance) => {
    const t = Math.min(distance / bevel, 1);
    return bevel * Math.sqrt(1 - (1 - t) ** 2);
  });
  // Where bevels from two sides meet, soften the crease between them.
  for (let round = 0; round < 3; round++) {
    const next = heights.slice();
    for (let y = 1; y < height - 1; y++) {
      if (y % 32 === 0) yield undefined;
      for (let x = 1; x < width - 1; x++) {
        const i = y * width + x;
        if (!solid[i]) continue;
        let sum = 0;
        let count = 0;
        for (let row = i - width; row <= i + width; row += width) {
          for (let j = row - 1; j <= row + 1; j++) {
            if (!solid[j]) continue;
            sum += heights[j]!;
            count++;
          }
        }
        next[i] = sum / count;
      }
    }
    heights = next;
  }
  return heights;
}

/** Builds the particles for a logo. */
export function createParticleField(logo: LogoPixels): ParticleField {
  const steps = particleFieldSteps(logo);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}

/** The same work in short steps, so a page can handle input and paint between them. */
export function* particleFieldSteps(logo: LogoPixels): Steps<ParticleField> {
  const { data, width, height } = logo;
  const solid = new Uint8Array(width * height);
  const pixels: number[] = [];
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let i = 0; i < solid.length; i++) {
    if (data[i * 4 + 3]! / 255 < SOLID_ALPHA) continue;
    solid[i] = 1;
    pixels.push(i);
    const x = i % width;
    const y = Math.floor(i / width);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (pixels.length === 0) throw new TypeError("The logo has no solid pixels to draw");

  const spanX = maxX - minX + 1;
  const spanY = maxY - minY + 1;
  const heights = yield* relief(solid, width, height, BEVEL * Math.max(spanX, spanY));
  const heightAt = (x: number, y: number) => (x < 0 || y < 0 || x >= width || y >= height ? 0 : heights[y * width + x]!);

  // The height between pixels, so the surface has no steps.
  const smoothAt = (x: number, y: number) => {
    const left = Math.floor(x - 0.5);
    const top = Math.floor(y - 0.5);
    const across = x - 0.5 - left;
    const down = y - 0.5 - top;
    return (heightAt(left, top) * (1 - across) + heightAt(left + 1, top) * across) * (1 - down)
      + (heightAt(left, top + 1) * (1 - across) + heightAt(left + 1, top + 1) * across) * down;
  };

  const count = LOGO_PARTICLES + STARS + GALAXY + GAS;
  const particles = new Float32Array(count * PARTICLE_FLOATS);
  const setColor = (o: number, pixel: number) => {
    particles[o + 8] = SRGB_TO_LINEAR[data[pixel * 4]!]!;
    particles[o + 9] = SRGB_TO_LINEAR[data[pixel * 4 + 1]!]!;
    particles[o + 10] = SRGB_TO_LINEAR[data[pixel * 4 + 2]!]!;
  };

  const rand = random(0x55d0c5);
  for (let i = 0, n = 1; i < LOGO_PARTICLES; n++) {
    const x = minX + ((0.5 + n * STEP_X) % 1) * spanX;
    const y = minY + ((0.5 + n * STEP_Y) % 1) * spanY;
    const px = Math.floor(x);
    const py = Math.floor(y);
    const pixel = py * width + px;
    if (n % 1024 === 0) yield undefined;
    if (!solid[pixel]) continue;
    const slopeX = (smoothAt(x + 1, y) - smoothAt(x - 1, y)) / 2;
    const slopeY = (smoothAt(x, y + 1) - smoothAt(x, y - 1)) / 2;
    const steepness = Math.hypot(slopeX, slopeY, 1);
    // The outline is a wall, from the front's edge to the back's.
    const wall = !solid[pixel - 1] || !solid[pixel + 1] || !solid[pixel - width] || !solid[pixel + width];
    const copies = Math.min(STEEPEST, wall ? STEEPEST : Math.floor(steepness + rand()));
    for (let copy = 0; copy < copies && i < LOGO_PARTICLES; copy++, i++) {
      // Half lie on the back. The shader moves those over to whichever side is in view.
      const side = i % 2 === 0 ? 1 : -1;
      const sparkle = rand() < SPARKLES ? 1 : 0;
      const size = rand();
      // How far up the wall it sits: the first at the top, the rest spread below it.
      const up = wall && copy > 0 ? rand() : 1;
      const shiftX = copy > 0 && !wall ? rand() - 0.5 : 0;
      const shiftY = copy > 0 && !wall ? rand() - 0.5 : 0;
      const length = Math.hypot(slopeX, slopeY, up);

      const o = i * PARTICLE_FLOATS;
      particles[o] = x + shiftX;
      particles[o + 1] = y + shiftY;
      particles[o + 2] = smoothAt(x + shiftX, y + shiftY) * up * side;
      particles[o + 3] = KIND_LOGO;
      particles[o + 4] = rand();
      particles[o + 5] = sparkle ? 2.6 + size * 1.2 : 1.1 + size * 0.7;
      particles[o + 6] = rand() * Math.PI * 2;
      particles[o + 7] = sparkle;
      setColor(o, pixel);
      particles[o + 11] = 0.75 + rand() * 0.5;
      // Where it starts, scattered over the hero, in -1..1.
      particles[o + 12] = rand() * 2 - 1;
      particles[o + 13] = rand() * 2 - 1;
      // The surface's direction, y up.
      particles[o + 16] = -slopeX / length;
      particles[o + 17] = slopeY / length;
      particles[o + 18] = (up * side) / length;
    }
  }

  yield undefined;
  const next = random(0x2f6b1d);
  // Close enough to a normal distribution, between -1.5 and 1.5.
  const bell = () => next() + next() + next() - 1.5;
  const pick = () => pixels[Math.floor(next() * pixels.length)]!;
  // Mixes a particle's color toward white, as hot stars are.
  const whiten = (o: number, amount: number) => {
    for (let c = 8; c < 11; c++) particles[o + c] = particles[o + c]! + (1 - particles[o + c]!) * amount;
  };

  // The sky: many faint stars and few bright ones, at different depths.
  for (let i = 0; i < STARS; i++) {
    const o = (LOGO_PARTICLES + i) * PARTICLE_FLOATS;
    const magnitude = next() ** 7;
    particles[o + 2] = next();
    particles[o + 3] = KIND_STAR;
    particles[o + 4] = next();
    particles[o + 5] = 0.9 + magnitude * 2;
    particles[o + 6] = next() * Math.PI * 2;
    // The brightest few get the cross of light a telescope gives them.
    particles[o + 7] = magnitude > 0.975 ? 1 : 0;
    setColor(o, pick());
    whiten(o, 0.25 + next() * 0.65);
    particles[o + 11] = 0.16 + magnitude * 1.5;
    particles[o + 12] = next() * 2 - 1;
    particles[o + 13] = next() * 2 - 1;
  }

  // The galaxy: radius and angle on its disc, both measured from the logo's center, then the height
  // above the disc. Its two arms take the colors of the logo's two sides.
  for (let i = 0; i < GALAXY + GAS; i++) {
    if (i % 4096 === 0) yield undefined;
    const o = (LOGO_PARTICLES + STARS + i) * PARTICLE_FLOATS;
    const gas = i >= GALAXY;
    const core = !gas && next() < CORE_SHARE;
    const arm = next() < 0.5 ? 0 : 1;
    const radius = core ? Math.abs(bell()) * 0.12 : Math.min(1.25, 0.1 - Math.log(1 - next() * (gas ? 0.88 : 0.96)) * 0.33);
    // Most stars crowd an arm; the rest spread between them.
    const loose = !gas && next() < 0.24;
    const angle = core || loose
      ? next() * Math.PI * 2
      : arm * Math.PI + Math.log(radius / 0.1) * ARM_WINDING + bell() * (gas ? 0.36 : 0.44);
    const bright = next() ** 10;
    particles[o] = radius;
    particles[o + 1] = angle;
    particles[o + 2] = core ? bell() * 0.055 : bell() * (0.012 + radius * 0.012);
    particles[o + 3] = gas ? KIND_GAS : KIND_GALAXY;
    particles[o + 4] = next();
    particles[o + 5] = gas ? 0.11 + next() * 0.1 : 0.8 + bright * 1.8;
    particles[o + 6] = next() * Math.PI * 2;
    const from = [pick(), pick(), pick()].sort((left, right) => (left % width) - (right % width));
    setColor(o, from[arm * 2]!);
    if (!gas) whiten(o, Math.max(0.65 * Math.exp(-radius * 5), bright * 0.7));
    particles[o + 11] = gas ? Math.exp(-radius * 1.1) * 0.8 : (0.35 + next() * 0.6 + bright * 2) * Math.exp(-radius * 0.9);
  }

  return { count, logoCount: LOGO_PARTICLES, particles, center: [(minX + maxX + 1) / 2, (minY + maxY + 1) / 2], size: [spanX, spanY] };
}
