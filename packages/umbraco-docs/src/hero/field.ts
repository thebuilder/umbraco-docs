// The particles that draw a logo. They sit on a rounded relief of the logo's solid shape, evenly
// spread, each with the surface's direction and the logo's color at that point, so the shader can
// light them like one solid object. A seeded generator makes every load look the same, and gives
// every logo's particles the same count and character, so one logo can turn into another.
// Everything here is plain data, so the browser and Node build the same field.

/** Floats per `Particle` in simulate.wgsl. */
export const PARTICLE_FLOATS = 20;
/** Floats per `Sprite` in simulate.wgsl and particles.wgsl. */
export const SPRITE_FLOATS = 8;

const KIND_LOGO = 1;
const KIND_DUST = 2;
// Pixels below this coverage are left out, so soft glow layers behind a logo don't form.
const SOLID_ALPHA = 0.6;
const LOGO_PARTICLES = 90_000;
const DUST = 2200;
// How far in from its edges the logo is rounded, as a share of its larger side.
const BEVEL = 0.052;
// One in this many particles lies on the back, which shows past the edges as the logo turns.
const BACK_EVERY = 8;
const SPARKLES = 0.006;
// Steps of the R2 sequence, which spreads points evenly without lining them up in a grid.
const STEP_X = 0.7548776662466927;
const STEP_Y = 0.5698402909980532;

/** RGBA pixels of the logo, as from `ImageData` or a raw decode. */
export interface LogoPixels {
  readonly data: Uint8ClampedArray | Uint8Array;
  readonly width: number;
  readonly height: number;
}

export interface ParticleField {
  readonly count: number;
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

  const count = LOGO_PARTICLES + DUST;
  const particles = new Float32Array(count * PARTICLE_FLOATS);
  const setColor = (o: number, pixel: number) => {
    particles[o + 8] = SRGB_TO_LINEAR[data[pixel * 4]!]!;
    particles[o + 9] = SRGB_TO_LINEAR[data[pixel * 4 + 1]!]!;
    particles[o + 10] = SRGB_TO_LINEAR[data[pixel * 4 + 2]!]!;
  };

  // Draw from the generator only for particles that are kept, and always the same number of times,
  // so particle 500 of every logo has the same size, phase and start.
  const rand = random(0x55d0c5);
  for (let i = 0, n = 1; i < LOGO_PARTICLES; n++) {
    const x = minX + ((0.5 + n * STEP_X) % 1) * spanX;
    const y = minY + ((0.5 + n * STEP_Y) % 1) * spanY;
    const px = Math.floor(x);
    const py = Math.floor(y);
    const pixel = py * width + px;
    if (!solid[pixel]) continue;
    if (i % 1024 === 0) yield undefined;
    const slopeX = (heightAt(px + 1, py) - heightAt(px - 1, py)) / 2;
    const slopeY = (heightAt(px, py + 1) - heightAt(px, py - 1)) / 2;
    const length = Math.hypot(slopeX, slopeY, 1);
    const side = i % BACK_EVERY === BACK_EVERY - 1 ? -1 : 1;
    const seed = rand();
    const sparkle = rand() < SPARKLES ? 1 : 0;
    const size = rand();

    const o = i * PARTICLE_FLOATS;
    particles[o] = x;
    particles[o + 1] = y;
    particles[o + 2] = heights[pixel]! * side;
    particles[o + 3] = KIND_LOGO;
    particles[o + 4] = seed;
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
    particles[o + 18] = side / length;
    i++;
  }

  // Dust fills the rest of the hero at different depths, in the logo's own colors.
  const dust = random(0x2f6b1d);
  for (let i = LOGO_PARTICLES; i < count; i++) {
    const depth = dust();
    const o = i * PARTICLE_FLOATS;
    particles[o + 2] = depth;
    particles[o + 3] = KIND_DUST;
    particles[o + 4] = dust();
    particles[o + 5] = 0.7 + depth * 1.5;
    particles[o + 6] = dust() * Math.PI * 2;
    setColor(o, pixels[Math.floor(dust() * pixels.length)]!);
    particles[o + 11] = 0.2 + dust() * 0.7 * depth;
    particles[o + 12] = dust() * 2 - 1;
    particles[o + 13] = dust() * 2 - 1;
    particles[o + 18] = 1;
  }

  return { count, particles, center: [(minX + maxX + 1) / 2, (minY + maxY + 1) / 2], size: [spanX, spanY] };
}
