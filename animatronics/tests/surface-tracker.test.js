'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const Tracker = require(path.join(__dirname, '..', 'tools', 'animatronics-tracker.js'));

function makeRgbaFrame(width, height, drawFn) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) { data[i * 4] = 12; data[i * 4 + 1] = 14; data[i * 4 + 2] = 20; data[i * 4 + 3] = 255; }
  if (drawFn) drawFn(data, width, height);
  return { data, width, height };
}

function paintFaceDisc(data, width, height, cx, cy, radius) {
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (Math.hypot(x - cx, y - cy) <= radius) {
        const idx = (y * width + x) * 4;
        data[idx] = 220; data[idx + 1] = 158; data[idx + 2] = 122; data[idx + 3] = 255;
      }
    }
  }
}

test('detectTargetInFrame returns found:false on blank frame and locates warm face target accurately', () => {
  assert.equal(Tracker.detectTargetInFrame(makeRgbaFrame(80, 60)).found, false);
  const rightFrame = makeRgbaFrame(80, 60, (d, w, h) => paintFaceDisc(d, w, h, 64, 24, 12));
  const hit = Tracker.detectTargetInFrame(rightFrame);
  assert.equal(hit.found, true);
  assert.equal(hit.kind, 'face');
  assert.ok(Math.abs(hit.nx - 0.8) < 0.04, `expected nx~0.8, got ${hit.nx}`);
  assert.ok(Math.abs(hit.ny - 0.4) < 0.05, `expected ny~0.4, got ${hit.ny}`);

  const bearing = Tracker.bearingFromFrameTarget({ nx: hit.nx, ny: hit.ny, mirror: false });
  assert.ok(bearing.azDeg > 15 && bearing.elDeg > 2, `expected positive az/el, got ${JSON.stringify(bearing)}`);
});

test('createTrackerGate prevents servo chatter from small jitter or rapid bursts', () => {
  const gate = Tracker.createTrackerGate({ deadbandDeg: 3, minIntervalMs: 250 });
  assert.equal(gate.next({ azDeg: 10, elDeg: 0 }, 0).emit, true);
  assert.equal(gate.next({ azDeg: 22, elDeg: 0 }, 100).reason, 'rate_limited');
  assert.equal(gate.next({ azDeg: 11.2, elDeg: 0.8 }, 300).reason, 'deadband');
  assert.equal(gate.next({ azDeg: 22, elDeg: 0 }, 300).emit, true);
});

test('animatronics-tracker.js defines only AnimatronicsTracker on load with zero side effects', () => {
  const self = {};
  const src = fs.readFileSync(path.join(__dirname, '..', 'tools', 'animatronics-tracker.js'), 'utf8');
  new Function('self', 'navigator', src)(self, { mediaDevices: { getUserMedia: () => { throw new Error('must not open camera on load'); } } });
  assert.deepEqual(Object.keys(self), ['AnimatronicsTracker']);
});
