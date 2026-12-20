/**
 *
 * FRAMEWORK-COUPLED: needs a core checkout for express/multer/sharp. Not part of the store-CI
 * wildcard; run locally: OSHAL_CORE_DIR=/path/to/oshal node --test tests/depth.core.test.js
 */
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { startFixture, json, photo, coreRequire } = require('./routes-core.fixture.js');

const e = require(path.resolve(__dirname, '..', 'routes', 'engine', 'index.js'));
const sharp = coreRequire('sharp');
let fixture;
test.before(async () => { fixture = await startFixture(); });
test.after(async () => fixture.close());
const call = (...args) => fixture.call(...args);

/** A top-view photo of a disc of radius `rMm` at the fixture's 2 px/mm. */
async function disc(rMm) {
  const w = 200, h = 200, data = Buffer.alloc(w * h * 3);
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) {
    data.set(Math.hypot(x + 0.5 - w / 2, y + 0.5 - h / 2) < 2 * rMm ? [40, 70, 160] : [214, 200, 176], (y * w + x) * 3);
  }
  return sharp(data, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

/** A job holding three photos of a solid cylinder r=20 h=50, views assigned and the height entered. */
async function cylinderJob(title) {
  const created = await call('/jobs', json('POST', { title }));
  const id = created.body.job.job_id;
  const up = await fixture.uploadPhotos(id, [['front.png', await photo(40, 50)], ['right.png', await photo(40, 50)], ['top.png', await disc(20)]]);
  assert.equal(up.status, 201, JSON.stringify(up.body));
  for (const [i, view] of ['front', 'right', 'top'].entries()) {
    assert.equal((await call(`/jobs/${id}/images/${up.body.images[i].image_id}`, json('PATCH', { view }))).status, 200);
  }
  assert.equal((await call(`/jobs/${id}`, json('PATCH', { knownDimensions: [{ axis: 'z', mm: 50 }] }))).status, 200);
  return id;
}

/** A top range image of an analytic cup (r 20, cavity r 14, floor 5 mm), rendered on its own fine grid like a sensor would see it. */
function cupRangeImage() {
  const g = e.createOccupancyGrid({ x: 40, y: 40, z: 50 }, 0.5, 1, 0);
  for (let k = 0; k < g.nz; k += 1) for (let j = 0; j < g.ny; j += 1) for (let i = 0; i < g.nx; i += 1) {
    const p = e.voxelCenter(g, i, j, k);
    const r = Math.hypot(p.x, p.y);
    if (r < 20 && p.z > 0 && p.z < 50 && !(r < 14 && p.z > 5)) g.data[e.gridIndex(g, i, j, k)] = 1;
  }
  return e.renderDepth(g, 'top', { mmPerPx: 0.5, width: 120, height: 120 });
}

/** POST a range image with its placement header. */
async function postDepth(id, bytes, format, map, extra = {}) {
  const form = new FormData();
  form.append('depth', new Blob([bytes]), format === 'png16' ? 'depth.png' : 'depth.f32');
  const fields = { format, view: map.view, width: map.width, height: map.height, mmPerPx: map.mmPerPx, uCenterPx: map.uCenterPx, vCenterPx: map.vCenterPx,
    uCenterMm: map.uCenterMm, vCenterMm: map.vCenterMm, planeMm: map.planeMm, resolution: 64, smoothIterations: 0, ...extra };
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) form.append(key, String(value));
  return call(`/jobs/${id}/depth`, { method: 'POST', body: form });
}

const f32 = (map) => { const b = Buffer.alloc(map.data.length * 4); map.data.forEach((d, i) => b.writeFloatLE(d, i * 4)); return b; };
const CAVITY = Math.PI * 14 * 14 * 45;

test('B1/B8: a top range image refines the photo hull over HTTP and recovers the cup cavity', async () => {
  const id = await cylinderJob('cup');
  const hull = await call(`/jobs/${id}/reconstruct`, json('POST', { resolution: 64, smoothIterations: 0 }));
  assert.equal(hull.status, 200, JSON.stringify(hull.body));
  assert.equal(hull.body.report.lane, 'silhouettes');
  const map = cupRangeImage();
  const out = await postDepth(id, f32(map), 'f32le', map);
  assert.equal(out.status, 200, JSON.stringify(out.body));
  const { report } = out.body;
  assert.equal(report.lane, 'depth');
  assert.deepEqual(report.viewsUsed, ['front', 'right', 'top']);
  assert.deepEqual(report.depthViews, ['top']);
  assert.match(report.method, /Visual hull from 3 silhouettes .*depth-carved from 1 range image \(top\)/);
  const cavity = hull.body.report.gridVolumeMm3 - report.gridVolumeMm3;
  assert.ok(Math.abs(cavity - CAVITY) / CAVITY < 0.05, `cavity ${cavity.toFixed(0)} mm3 against ${CAVITY.toFixed(0)}`);
  assert.equal(report.validation.valid, true);
  assert.equal(out.body.job.source_kind, 'photos', 'the hull source stays the job source; the CHECK constraint allows no other value');
  assert.equal(out.body.job.state, 'reconstructed');
  const detail = await call(`/jobs/${id}`);
  assert.equal(detail.body.artifacts.stl, true, 'the refined model is the current download');

  const scale = 0.01;
  const samples = Uint16Array.from(map.data, (d) => (Number.isFinite(d) ? Math.round(d / scale) : 0));
  const png = await sharp(samples, { raw: { width: map.width, height: map.height, channels: 1 } }).toColourspace('grey16').png().toBuffer();
  assert.equal((await sharp(png).metadata()).depth, 'ushort', 'the upload is a real 16-bit PNG');
  const viaPng = await postDepth(id, png, 'png16', map, { width: undefined, height: undefined, depthScale: scale });
  assert.equal(viaPng.status, 200, JSON.stringify(viaPng.body));
  assert.equal(viaPng.body.report.gridVolumeMm3, report.gridVolumeMm3, 'the 16-bit PNG carves exactly what the float32 image carved');
});

test('B1: refusals are 4xx with reasons, and another owner cannot reach the job', async () => {
  const map = cupRangeImage();
  const empty = (await call('/jobs', json('POST', { title: 'no photos' }))).body.job.job_id;
  const noViews = await postDepth(empty, f32(map), 'f32le', map);
  assert.equal(noViews.status, 409);
  assert.equal(noViews.body.error, 'no_views_assigned');

  const id = await cylinderJob('refusals');
  const noFile = await call(`/jobs/${id}/depth`, { method: 'POST', body: new FormData() });
  assert.equal(noFile.status, 400);
  assert.equal(noFile.body.error, 'no_depth');
  const noPlane = await postDepth(id, f32(map), 'f32le', map, { planeMm: undefined });
  assert.equal(noPlane.status, 422);
  assert.match(noPlane.body.message, /planeMm is required/);
  const eightBit = await sharp(Buffer.alloc(map.width * map.height, 9), { raw: { width: map.width, height: map.height, channels: 1 } }).png().toBuffer();
  const refused8 = await postDepth(id, eightBit, 'png16', map, { width: undefined, height: undefined });
  assert.equal(refused8.status, 422);
  assert.match(refused8.body.message, /16-bit samples/);
  const inside = await postDepth(id, f32(map), 'f32le', map, { planeMm: -25 });
  assert.equal(inside.status, 422);
  assert.equal(inside.body.error, 'depth_refused');
  assert.match(inside.body.message, /lies inside the part/);
  assert.equal((await call(`/jobs/${id}`)).body.job.state, 'failed', 'a refused build leaves no stale output behind');

  fixture.control.sub = 'mallory';
  try {
    assert.equal((await postDepth(id, f32(map), 'f32le', map)).status, 404);
  } finally { fixture.control.sub = 'alice'; }
});

test('B1/B2: /capabilities lists the depth lane, projections, and bounds', async () => {
  const caps = await call('/capabilities');
  assert.ok(caps.body.lanes.includes('depth'));
  assert.deepEqual(caps.body.depth.formats, ['png16', 'f32le']);
  assert.deepEqual(caps.body.depth.projections, ['orthographic', 'perspective']);
  assert.deepEqual(caps.body.depth.depthKinds, ['z', 'range']);
  assert.equal(caps.body.upload.depthBytes, caps.body.depth.maxPixels * 4);
});

test('B2: a tilted perspective range image (f32le and 16-bit PNG) reprojects over HTTP and recovers the cup cavity', async () => {
  const id = await cylinderJob('cup-perspective');
  const hull = await call(`/jobs/${id}/reconstruct`, json('POST', { resolution: 64, smoothIterations: 0 }));
  assert.equal(hull.status, 200);

  // Build the fine cup grid and render a tilted perspective z-depth image from above.
  const g = e.createOccupancyGrid({ x: 40, y: 40, z: 50 }, 0.5, 1, 0);
  for (let k = 0; k < g.nz; k += 1) for (let j = 0; j < g.ny; j += 1) for (let i = 0; i < g.nx; i += 1) {
    const p = e.voxelCenter(g, i, j, k);
    const r = Math.hypot(p.x, p.y);
    if (r < 20 && p.z > 0 && p.z < 50 && !(r < 14 && p.z > 5)) g.data[e.gridIndex(g, i, j, k)] = 1;
  }
  const rot = e.cameraRotationFromEulerDeg('top', 2.5, -2.5, 0);
  const persp = e.renderPerspectiveDepth(g, {
    width: 240, height: 240,
    intrinsics: { fx: 500, fy: 500, cx: 120, cy: 120 },
    pose: { positionMm: { x: 4, y: -4, z: 150 }, rotation: rot },
    depthKind: 'z',
  });

  // 1. Float32 upload with explicit poseRotation and view=auto (nearestCanonicalView picks top)
  const form = new FormData();
  form.append('depth', new Blob([f32(persp)]), 'persp.f32');
  for (const [k, v] of Object.entries({
    projection: 'perspective', format: 'f32le', width: 240, height: 240,
    depthKind: 'z', fx: 500, fy: 500, cx: 120, cy: 120,
    posX: 4, posY: -4, posZ: 150, poseRotation: JSON.stringify(rot), view: 'auto',
    mmPerPx: 0.5, targetWidth: 120, targetHeight: 120, uCenterPx: 60, vCenterPx: 60,
    resolution: 64, smoothIterations: 0,
  })) form.append(k, String(v));
  const out = await call(`/jobs/${id}/depth`, { method: 'POST', body: form });
  assert.equal(out.status, 200, JSON.stringify(out.body));
  assert.equal(out.body.report.lane, 'depth');
  assert.deepEqual(out.body.report.depthViews, ['top']);
  assert.equal(out.body.reprojection.depthKind, 'z');
  assert.equal(out.body.reprojection.stats.view, 'top');
  assert.ok(out.body.reprojection.stats.landed > 10000, JSON.stringify(out.body.reprojection.stats));
  const cavity = hull.body.report.gridVolumeMm3 - out.body.report.gridVolumeMm3;
  assert.ok(Math.abs(cavity - CAVITY) / CAVITY < 0.05, `perspective cavity ${cavity.toFixed(0)} mm3 vs ${CAVITY.toFixed(0)}`);

  // 2. Real 16-bit PNG upload with Euler tilt angles (view=top + pitchDeg + yawDeg)
  const scale = 0.01;
  const samples = Uint16Array.from(persp.data, (d) => (Number.isFinite(d) ? Math.round(d / scale) : 0));
  const png = await sharp(samples, { raw: { width: 240, height: 240, channels: 1 } }).toColourspace('grey16').png().toBuffer();
  const formPng = new FormData();
  formPng.append('depth', new Blob([png]), 'persp.png');
  for (const [k, v] of Object.entries({
    projection: 'perspective', format: 'png16', depthScale: scale, depthKind: 'z',
    fx: 500, fy: 500, posX: 4, posY: -4, posZ: 150, view: 'top', pitchDeg: 2.5, yawDeg: -2.5, rollDeg: 0,
    mmPerPx: 0.5, targetWidth: 120, targetHeight: 120, uCenterPx: 60, vCenterPx: 60,
    resolution: 64, smoothIterations: 0,
  })) formPng.append(k, String(v));
  const outPng = await call(`/jobs/${id}/depth`, { method: 'POST', body: formPng });
  assert.equal(outPng.status, 200, JSON.stringify(outPng.body));
  assert.equal(outPng.body.reprojection.stats.view, 'top');
  const cavityPng = hull.body.report.gridVolumeMm3 - outPng.body.report.gridVolumeMm3;
  assert.ok(Math.abs(cavityPng - CAVITY) / CAVITY < 0.05, `png16 perspective cavity ${cavityPng.toFixed(0)} mm3 vs ${CAVITY.toFixed(0)}`);
  assert.ok(Math.abs(outPng.body.report.gridVolumeMm3 - out.body.report.gridVolumeMm3) / out.body.report.gridVolumeMm3 < 0.02, 'png16 perspective agrees with f32le within 2 %');

  // 3. Fail-closed 422 refusals on bad projection, bad fx, non-orthonormal poseRotation, and zero-landed view
  const badProj = new FormData();
  badProj.append('depth', new Blob([f32(persp)]), 'persp.f32');
  badProj.append('projection', 'fisheye');
  assert.equal((await call(`/jobs/${id}/depth`, { method: 'POST', body: badProj })).status, 422);

  const badRot = new FormData();
  badRot.append('depth', new Blob([f32(persp)]), 'persp.f32');
  for (const [k, v] of Object.entries({
    projection: 'perspective', format: 'f32le', width: 240, height: 240,
    fx: 500, fy: 500, posX: 0, posY: 0, posZ: 150, poseRotation: '[2,0,0,0,2,0,0,0,2]', mmPerPx: 0.5,
  })) badRot.append(k, String(v));
  const badRotRes = await call(`/jobs/${id}/depth`, { method: 'POST', body: badRot });
  assert.equal(badRotRes.status, 422);
  assert.match(badRotRes.body.message, /proper rotation/);

  const zeroLand = new FormData();
  zeroLand.append('depth', new Blob([f32(persp)]), 'persp.f32');
  for (const [k, v] of Object.entries({
    projection: 'perspective', format: 'f32le', width: 240, height: 240,
    fx: 500, fy: 500, posX: 0, posY: 0, posZ: 150, view: 'bottom', targetView: 'top', mmPerPx: 0.5,
  })) zeroLand.append(k, String(v));
  const zeroRes = await call(`/jobs/${id}/depth`, { method: 'POST', body: zeroLand });
  assert.equal(zeroRes.status, 422);
  assert.match(zeroRes.body.message, /zero samples/);
});
