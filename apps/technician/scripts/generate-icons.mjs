/**
 * Renders packages/brand/src/icon.svg to the PNG sizes the PWA manifest and iOS need.
 * Run after changing the brand icon: `npm run icons -w @fsm/technician`.
 */
import { copyFile, mkdir, readFile } from 'node:fs/promises';
import process from 'node:process';
import { fileURLToPath, URL } from 'node:url';
import sharp from 'sharp';

const source = fileURLToPath(new URL('../../../packages/brand/src/icon.svg', import.meta.url));
const outDir = fileURLToPath(new URL('../public/', import.meta.url));

const svg = await readFile(source);
// The icon's own background colour doubles as the bleed colour for maskable / iOS icons.
const background = /<rect[^>]*\sfill="(#[0-9a-fA-F]{3,8})"/.exec(svg.toString('utf8'))?.[1];
if (!background) {
  process.stderr.write('icon.svg needs a background <rect fill="#rrggbb"> to derive icons from\n');
  process.exit(1);
}

/** The icon as drawn, rounded corners and all. */
const plain = (size) => sharp(svg, { density: 512 }).resize(size, size).png();

/** Full-bleed square with the mark scaled into the safe zone, for masks that crop the edges. */
async function fullBleed(size, scale) {
  const inner = Math.round(size * scale);
  const mark = await sharp(svg, { density: 512 }).resize(inner, inner).png().toBuffer();
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: mark, gravity: 'centre' }])
    .png();
}

await mkdir(outDir, { recursive: true });
await plain(192).toFile(`${outDir}icon-192.png`);
await plain(512).toFile(`${outDir}icon-512.png`);
await (await fullBleed(512, 0.8)).toFile(`${outDir}icon-maskable-512.png`);
await (await fullBleed(180, 0.9)).toFile(`${outDir}apple-touch-icon.png`);
await copyFile(source, `${outDir}favicon.svg`);

process.stdout.write(`Icons written to ${outDir}\n`);
