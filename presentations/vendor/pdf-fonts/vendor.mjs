/** CHANGE LOG
 * 1 | maintainer@emeraldcoastsystemsgroup.com | Reproduce and verify the pinned local fontkit artifact without runtime network or ambient node dependencies.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';

const metadata = JSON.parse(await readFile(new URL('./provenance.json', import.meta.url), 'utf8'));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const target = new URL('./fontkit.cjs', import.meta.url);

if (process.argv.includes('--refresh')) {
 const response = await fetch(metadata.upstreamPayloadUrl);
 assert.equal(response.ok, true, 'The exact pinned upstream artifact must be available.');
 const payload = Buffer.from(await response.arrayBuffer());
 assert.equal(digest(payload), metadata.upstreamPayloadSha256, 'Upstream bytes changed; explicit dependency review is required.');
 await writeFile(target, Buffer.concat([Buffer.from(metadata.banner), payload]));
} else assert.ok(process.argv.includes('--check'), 'Use --check (local only) or --refresh (verified vendoring).');

assert.equal(digest(await readFile(target)), metadata.bundledFileSha256, 'The generated local fontkit bundle changed.');
for (const file of metadata.fontFiles) {
 const bytes = await readFile(new URL('../../fonts/pdf/' + file.file, import.meta.url));
 assert.equal(bytes.length, file.bytes, file.file + ' byte count changed.');
 assert.equal(digest(bytes), file.sha256, file.file + ' bytes changed.');
}
process.stdout.write('Pinned fontkit bundle and covering font assets verified.\n');
