import assert from "node:assert/strict";
import test from "node:test";
import { createParticleField } from "../dist/hero/index.js";

const SIZE = 64;

/** A 64 pixel logo: a solid square from 16 to 48 over a faint glow, like the package logos. */
function logo() {
  const data = new Uint8ClampedArray(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const solid = x >= 16 && x < 48 && y >= 16 && y < 48;
      if (solid) data.set([255, 0, 0, 255], i);
      else data.set([0, 0, 255, 107], i);
    }
  }
  return { data, width: SIZE, height: SIZE };
}

/** Particles on the logo, leaving out the galaxy and the sky. */
function logoParticles(field) {
  const result = [];
  for (let o = 0; o < field.particles.length; o += 20) {
    const [x, y, height, kind, , , , , red, , blue, , , , , , nx, ny, nz] = field.particles.subarray(o, o + 20);
    if (kind === 1) result.push({ x, y, height, red, blue, normal: [nx, ny, nz] });
  }
  return result;
}

test("particles form the solid shape in its colors and skip soft glow", () => {
  const field = createParticleField(logo());
  const particles = logoParticles(field);
  assert.ok(particles.length >= 6000);
  for (const { x, y, red, blue } of particles) {
    assert.ok(x >= 16 && x <= 48 && y >= 16 && y <= 48, `particle at ${x}, ${y} is off the solid square`);
    assert.deepEqual([red, blue], [1, 0]);
  }
  assert.deepEqual(field.center, [32, 32]);
  assert.deepEqual(field.size, [32, 32]);
});

test("particles spread evenly over the flat part of the shape", () => {
  const flat = logoParticles(createParticleField(logo())).filter(({ x, y }) => x >= 24 && x < 40 && y >= 24 && y < 40);
  // 64 equal tiles: random placement would miss this by up to 20 percent.
  const tiles = new Array(64).fill(0);
  for (const { x, y } of flat) tiles[Math.floor((y - 24) / 2) * 8 + Math.floor((x - 24) / 2)]++;
  const even = flat.length / 64;
  for (const count of tiles) assert.ok(Math.abs(count / even - 1) < 0.04, `a tile holds ${count}, not about ${even}`);
});

test("the outline is a closed wall from front to back, so the logo stays whole when it turns", () => {
  const wall = logoParticles(createParticleField(logo())).filter(({ x, y }) => x < 17 && y > 28 && y < 36);
  const top = Math.max(...wall.map(({ height }) => height));
  assert.ok(top > 0);
  // Ten equal bands from the back's edge to the front's, none of them empty or nearly so.
  const bands = new Array(10).fill(0);
  for (const { height } of wall) bands[Math.min(9, Math.floor(((height + top) / (2 * top)) * 10))]++;
  for (const count of bands) assert.ok(count > wall.length / 40, `a band holds ${count} of ${wall.length}`);
});

test("the shape is rounded: flat in the middle, falling away toward its edges", () => {
  const front = logoParticles(createParticleField(logo())).filter(({ normal }) => normal[2] > 0);
  const near = (x, y) => front.find((p) => Math.abs(p.x - x) < 0.5 && Math.abs(p.y - y) < 0.5);
  const middle = near(32, 32);
  assert.ok(middle.normal[2] > 0.999, "the middle faces the reader");
  const left = near(16.5, 32);
  const right = near(47.5, 32);
  const top = near(32, 16.5);
  assert.ok(left.normal[0] < -0.3 && right.normal[0] > 0.3, "the sides face outward");
  // The logo's y runs down, the surface's direction up.
  assert.ok(top.normal[1] > 0.3, "the top faces up");
  assert.ok(left.height < middle.height && top.height < middle.height);
});

test("particle fields are the same on every build", () => {
  const again = createParticleField(logo()).particles;
  assert.ok(createParticleField(logo()).particles.every((value, i) => value === again[i]));
});

test("a logo without solid pixels is rejected", () => {
  assert.throws(() => createParticleField({ data: new Uint8ClampedArray(SIZE * SIZE * 4), width: SIZE, height: SIZE }), /no solid pixels/);
});
