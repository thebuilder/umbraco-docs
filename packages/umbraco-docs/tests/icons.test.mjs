import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import sharp from "sharp";
import { generateIcons } from "../dist/icons/generator.js";

const TILE = [0x15, 0x15, 0x2e];
// A red square that fills its viewBox. The root's own size must not decide how large it is drawn.
const RED = `<?xml version="1.0"?>\n<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10" viewBox="0 0 8 8"><rect width="8" height="8" fill="#f00"/></svg>`;

async function site(favicon) {
  const publicDir = await mkdtemp(path.join(os.tmpdir(), "umbraco-docs-icons-"));
  await writeFile(path.join(publicDir, "favicon.svg"), favicon);
  return publicDir;
}

async function pixels(png) {
  const { data, info } = await sharp(png).raw().toBuffer({ resolveWithObject: true });
  const at = (x, y) => [...data.subarray((y * info.width + x) * info.channels, (y * info.width + x + 1) * info.channels)];
  return { ...info, at };
}

test("the home screen icon is an opaque 180px square with the mark in the middle", async () => {
  const publicDir = await site(RED);
  await generateIcons(publicDir);
  const icon = await pixels(await readFile(path.join(publicDir, "apple-touch-icon.png")));

  assert.deepEqual([icon.width, icon.height, icon.channels], [180, 180, 3]);
  assert.deepEqual(icon.at(0, 0), TILE);
  assert.deepEqual(icon.at(179, 179), TILE);
  // The mark takes 36/64 of the icon: from 39.4 to 140.6.
  for (const edge of [41, 138]) assert.deepEqual(icon.at(edge, edge), [255, 0, 0]);
  for (const outside of [37, 142]) assert.deepEqual(icon.at(outside, outside), TILE);
});

test("favicon.ico holds the mark on a rounded tile at 16, 32 and 48px", async () => {
  const publicDir = await site(RED);
  await generateIcons(publicDir);
  const ico = await readFile(path.join(publicDir, "favicon.ico"));

  assert.deepEqual([ico.readUInt16LE(0), ico.readUInt16LE(2), ico.readUInt16LE(4)], [0, 1, 3]);
  let end = 6 + 3 * 16;
  for (const [index, size] of [16, 32, 48].entries()) {
    const entry = 6 + index * 16;
    assert.deepEqual([ico[entry], ico[entry + 1]], [size, size]);
    const length = ico.readUInt32LE(entry + 8);
    const offset = ico.readUInt32LE(entry + 12);
    assert.equal(offset, end);
    end = offset + length;
    const image = await pixels(ico.subarray(offset, end));
    assert.deepEqual([image.width, image.height], [size, size]);
    assert.ok(image.at(0, 0)[3] < 32, "the corner is transparent");
    assert.deepEqual(image.at(size / 2, 0), [...TILE, 255]);
    assert.deepEqual(image.at(size / 2, size / 2), [255, 0, 0, 255]);
  }
  assert.equal(end, ico.length);
});

test("check mode fails on a changed favicon until the icons are drawn again", async () => {
  const publicDir = await site(RED);
  await assert.rejects(generateIcons(publicDir, { check: true }), /missing or stale: apple-touch-icon\.png/);
  await generateIcons(publicDir);
  await generateIcons(publicDir, { check: true });
  await writeFile(path.join(publicDir, "favicon.svg"), RED.replace("#f00", "#00f"));
  await assert.rejects(generateIcons(publicDir, { check: true }), /missing or stale/);
});

test("a favicon without a viewBox is refused, because it can't be scaled", async () => {
  await assert.rejects(generateIcons(await site(RED.replace(' viewBox="0 0 8 8"', ""))), /viewBox/);
});
