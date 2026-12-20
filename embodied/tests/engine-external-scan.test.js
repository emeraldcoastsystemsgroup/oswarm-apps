'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { E } = require('./helpers');

/** Build a dense table top at z=0.80 m with a 10 cm mug bump resting on top. */
function tableAndMugPoints() {
  const pts = [];
  for (let x = 1.62; x <= 2.38; x += 0.04) {
    for (let y = 1.62; y <= 2.18; y += 0.04) {
      const onMug = Math.hypot(x - 2.0, y - 1.9) <= 0.075;
      pts.push({ point: [x, y, onMug ? 0.90 : 0.80], normal: [0, 0, 1] });
    }
  }
  return pts;
}

function buildAsciiPly(points) {
  const header = [
    'ply',
    'format ascii 1.0',
    'comment synthetic room table scan',
    `element vertex ${points.length}`,
    'property float x',
    'property float y',
    'property float z',
    'property float nx',
    'property float ny',
    'property float nz',
    'end_header',
  ];
  const body = points.map((p) => `${p.point[0].toFixed(4)} ${p.point[1].toFixed(4)} ${p.point[2].toFixed(4)} ${p.normal[0]} ${p.normal[1]} ${p.normal[2]}`);
  return [...header, ...body].join('\n');
}

test('B5: parseExternalSweep integrates world-frame hits and misses into VoxelMap and discovers surface + object', () => {
  const sim = new E.WorldSim();
  assert.equal(sim.world.surfaces.length, 0, 'fresh map starts empty');

  const hits = tableAndMugPoints();
  const sweep = E.parseExternalSweep({
    origin: [2.0, 1.9, 1.8],
    hits,
    misses: [[0.5, 0.5, 1.8]],
  }, sim.world.map.bounds);

  sim.ingestExternalSweep(sweep, 'external-sweep');
  assert.ok(sim.world.stats().occupied > 50, 'occupied voxels populated');
  const table = sim.world.surfaces.find((s) => Math.abs(s.z - 0.80) <= 0.05);
  assert.ok(table, `table at 0.80 m discovered from external sweep: ${JSON.stringify(sim.world.surfaces)}`);
  assert.ok(sim.world.objects.some((o) => o.surfaceId === table.id), 'mug object discovered on external table');

  // Fail-closed refusals name the exact offending field
  assert.throws(() => E.parseExternalSweep({ origin: [99, 0, 1], hits: [[1, 1, 0.5]] }, sim.world.map.bounds), (e) => e instanceof E.ExternalScanError && e.field === 'origin');
  assert.throws(() => E.parseExternalSweep({ origin: [2, 2, 1.5], hits: [] }, sim.world.map.bounds), (e) => e instanceof E.ExternalScanError && e.field === 'hits');
});

test('B5: parseExternalDepthImage back-projects calibrated pinhole depth pixels through cameraToWorld into VoxelMap', () => {
  const sim = new E.WorldSim();
  const width = 20;
  const height = 16;
  // Camera at (2.0, 1.9, 1.8) looking straight down (pitch = -pi/2) at a flat table 1.0 m below (z = 0.80 m).
  const depthM = new Array(width * height).fill(1.0);
  const sweep = E.parseExternalDepthImage({
    camera: { position: [2.0, 1.9, 1.8], yaw: 0, pitch: -Math.PI / 2 },
    width,
    height,
    hfovDeg: 60,
    maxRangeM: 5,
    depthM,
  }, sim.world.map.bounds);

  assert.equal(sweep.hits.length, width * height);
  sim.ingestExternalSweep(sweep, 'depth-image');
  const table = sim.world.surfaces.find((s) => Math.abs(s.z - 0.80) <= 0.06);
  assert.ok(table, `depth image back-projection discovered horizontal plane near 0.80 m: ${JSON.stringify(sim.world.surfaces)}`);

  // Wrong depth array length refused cleanly
  assert.throws(() => E.parseExternalDepthImage({
    camera: { position: [2, 2, 1.5], yaw: 0, pitch: -1 },
    width: 10, height: 10, depthM: [1, 2, 3],
  }, sim.world.map.bounds), (e) => e instanceof E.ExternalScanError && e.field === 'depthM');
});

test('B5: parsePlyPointCloud seeds VoxelMap from an ASCII .ply capture and refuses binary/malformed headers', () => {
  const sim = new E.WorldSim();
  const plyText = buildAsciiPly(tableAndMugPoints());
  const sweep = E.parsePlyPointCloud(plyText, sim.world.map.bounds);
  sim.ingestExternalSweep(sweep, 'external .ply seed');

  const table = sim.world.surfaces.find((s) => Math.abs(s.z - 0.80) <= 0.05);
  assert.ok(table, 'ASCII .ply seeded table surface discovered');
  assert.ok(sim.world.objects.some((o) => o.surfaceId === table.id), 'ASCII .ply seeded mug discovered');

  // Binary .ply and malformed text refused fail-closed
  assert.throws(() => E.parsePlyPointCloud('ply\nformat binary_little_endian 1.0\nelement vertex 1\nproperty float x\nproperty float y\nproperty float z\nend_header\n', sim.world.map.bounds), /only ASCII \.ply is supported/);
  assert.throws(() => E.parsePlyPointCloud('not a ply file', sim.world.map.bounds), /missing "ply" magic line/);
});
