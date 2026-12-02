/**
 * CHANGE LOG
 * -----------------------------------------------------------------------------
 * SEQ | AUTHOR | DESCRIPTION
 * -----------------------------------------------------------------------------
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Independently verify a downloaded generated PNG and the protected Portrait and Create images.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const toolchain = process.env.STORE_CI_TOOLCHAIN ?? fileURLToPath(new URL('../../scripts/toolchain/', import.meta.url));
const sharp = createRequire(resolve(toolchain, 'package.json'))('sharp');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

function hasVisibleVariation(pixels) {
  let first;
  for (let offset = 0; offset < pixels.length; offset += 4) {
    if (pixels[offset + 3] === 0) continue;
    const current = pixels.readUInt32BE(offset);
    if (first === undefined) first = current;
    else if (current !== first) return true;
  }
  return false;
}

async function inspect(path) {
  const bytes = await readFile(path);
  const image = sharp(bytes, { limitInputPixels: 16_777_216, failOn: 'warning' });
  const { format, pages } = await image.metadata();
  assert.ok(format && (pages ?? 1) === 1, 'each file must contain one decodable image');
  const { data, info } = await image.toColourspace('srgb').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.equal(info.channels, 4);
  return { format, bytes: bytes.length, sha256: sha256(bytes), width: info.width, height: info.height,
    pixelSha256: sha256(data), variedPixels: hasVisibleVariation(data) };
}

const paths = process.argv.slice(2);
assert.equal(paths.length, 4, 'Pass the input, browser download, protected Portrait, and reopened Create layer.');
const images = [];
for (const path of paths) images.push(await inspect(path));
const [input, download, original, layer] = images;
assert.equal(download.format, 'png', 'the browser download must be the original Portrait PNG');
assert.deepEqual(download, original, 'the downloaded and protected Portrait copies must match');
assert.ok(original.variedPixels, 'the generated PNG must contain visible content');
assert.notEqual(original.pixelSha256, input.pixelSha256, 'the output must differ from the submitted image');
assert.deepEqual([layer.width, layer.height, layer.pixelSha256], [original.width, original.height, original.pixelSha256],
  'the saved Create layer must contain the exact decoded Portrait pixels at their original dimensions');

console.log(JSON.stringify({ case: 'portrait-studio:installed-generated-portrait-handoff', input, download, original, layer }));
