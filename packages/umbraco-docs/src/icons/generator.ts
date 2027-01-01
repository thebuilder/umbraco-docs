import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";

/** The dark tile behind the mark, the lighter end of the gradient on the package icons. */
const TILE = "#15152e";
const ICO_SIZES = [16, 32, 48];

/** The favicon on a tile, where `mark` and `radius` are in 64ths of the icon's size. */
async function renderTile(favicon: string, size: number, { mark, radius }: { mark: number; radius: number }): Promise<Buffer> {
  const offset = (64 - mark) / 2;
  const nested = favicon.replace(/<svg\b[^>]*>/, (tag) =>
    tag
      .replace(/\s(?:x|y|width|height)=("[^"]*"|'[^']*')/g, "")
      .replace("<svg", `<svg x="${offset}" y="${offset}" width="${mark}" height="${mark}"`));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64"><rect width="64" height="64" rx="${radius}" fill="${TILE}"/>${nested}</svg>`;
  const image = sharp(Buffer.from(svg));
  return (radius === 0 ? image.removeAlpha() : image).png({ compressionLevel: 9, adaptiveFiltering: false, palette: false }).toBuffer();
}

/** An .ico file: a 6-byte header, a 16-byte entry for each image, then the PNGs. */
function packIco(images: { size: number; png: Buffer }[]): Buffer {
  const header = Buffer.alloc(6 + 16 * images.length);
  header.writeUInt16LE(1, 2); // type: icon
  header.writeUInt16LE(images.length, 4);
  let offset = header.length;
  images.forEach(({ size, png }, index) => {
    const entry = 6 + 16 * index;
    header.writeUInt8(size, entry); // width
    header.writeUInt8(size, entry + 1); // height
    header.writeUInt16LE(1, entry + 4); // colour planes
    header.writeUInt16LE(32, entry + 6); // bits per pixel
    header.writeUInt32LE(png.length, entry + 8);
    header.writeUInt32LE(offset, entry + 12);
    offset += png.length;
  });
  return Buffer.concat([header, ...images.map(({ png }) => png)]);
}

/**
 * Draws `apple-touch-icon.png` and `favicon.ico` from the `favicon.svg` in the same folder, and
 * returns their names. In check mode it writes nothing and fails when one is missing or stale.
 */
export async function generateIcons(publicDir: string, options: { check?: boolean } = {}): Promise<string[]> {
  const source = await readFile(path.join(publicDir, "favicon.svg"), "utf8");
  // An XML declaration or doctype can't be nested in another SVG.
  const favicon = source.slice(Math.max(source.search(/<svg\b/), 0));
  if (!/^<svg\b[^>]*\sviewBox=/.test(favicon)) throw new TypeError("favicon.svg must be an SVG with a viewBox");

  const icons = {
    // iOS rounds the corners itself and shows transparency as black, so this one is square and opaque.
    "apple-touch-icon.png": await renderTile(favicon, 180, { mark: 36, radius: 0 }),
    "favicon.ico": packIco(await Promise.all(ICO_SIZES.map(async (size) => ({
      size,
      png: await renderTile(favicon, size, { mark: 54, radius: 12 }),
    })))),
  };

  for (const [name, expected] of Object.entries(icons)) {
    const output = path.join(publicDir, name);
    if (!options.check) {
      await writeFile(output, expected);
      continue;
    }
    const actual = await readFile(output).catch(() => undefined);
    if (!actual?.equals(expected)) throw new Error(`Icon is missing or stale: ${name}`);
  }
  return Object.keys(icons);
}
