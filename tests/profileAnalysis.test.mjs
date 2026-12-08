import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  root: process.cwd(),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});
let pa;
try {
  pa = await server.ssrLoadModule('/src/vert/profileAnalysis.ts');
} finally {
  await server.close();
}

const { analyzeProfile, climbAt, gradeAt, elevationAt, SLOPE_THRESHOLD_PCT } = pa;

// Synthetic route: 0→1000 m climbing steadily (+10%), flat 1000→2000 m,
// 2000→3000 m descending (−10%). Sampled every 100 m.
const route = () => {
  const distance = [];
  const elevation = [];
  for (let m = 0; m <= 3000; m += 100) {
    distance.push(m);
    if (m <= 1000) elevation.push(100 + m * 0.1);
    else if (m <= 2000) elevation.push(200);
    else elevation.push(200 - (m - 2000) * 0.1);
  }
  return { distance, elevation };
};

test('analyzeProfile：最高/最低点定位正确', () => {
  const { distance, elevation } = route();
  const out = analyzeProfile(distance, elevation);
  assert.equal(out.extremes.summit.elevation, 200);
  assert.equal(out.extremes.summit.distance, 1000); // first sample at the top
  assert.equal(out.extremes.lowest.elevation, 100); // start (end is also 100)
  assert.equal(out.extremes.lowest.distance, 0);
});

test('analyzeProfile：爬升累计只加正增量', () => {
  const { distance, elevation } = route();
  const out = analyzeProfile(distance, elevation);
  assert.ok(Math.abs(out.climbM - 100) < 1e-6, `climb=${out.climbM}`);
});

test('analyzeProfile：上/平/下区段按 |坡度|≥3% 分类', () => {
  const { distance, elevation } = route();
  const out = analyzeProfile(distance, elevation);
  // Windowed grade (±250 m) blurs the two transition samples into their
  // neighbours, so each band is 1 km ± one window; assert the invariant.
  assert.ok(Math.abs(out.segments.upKm + out.segments.downKm + out.segments.flatKm - 3.0) < 1e-9);
  assert.ok(out.segments.upKm > 0.8 && out.segments.upKm < 1.3, `up=${out.segments.upKm}`);
  assert.ok(out.segments.flatKm > 0.7 && out.segments.flatKm < 1.2, `flat=${out.segments.flatKm}`);
  assert.ok(out.segments.downKm > 0.8 && out.segments.downKm < 1.3, `down=${out.segments.downKm}`);
  const sum = out.segments.upPct + out.segments.downPct + out.segments.flatPct;
  assert.ok(Math.abs(sum - 1) < 1e-9);
});

test('analyzeProfile：最陡持续坡度取绝对值最大', () => {
  const { distance, elevation } = route();
  const out = analyzeProfile(distance, elevation);
  assert.ok(Math.abs(Math.abs(out.maxGradePct) - 10) < 1.5, `max=${out.maxGradePct}`);
});

test('analyzeProfile：样本不足返回 null（不猜）', () => {
  assert.equal(analyzeProfile([0], [100]), null);
  assert.equal(analyzeProfile([], []), null);
});

test('climbAt / gradeAt / elevationAt：位置查询与端点钳制', () => {
  const { distance, elevation } = route();
  assert.equal(climbAt(distance, elevation, 500), 50);
  assert.equal(climbAt(distance, elevation, 3000), 100);
  assert.equal(climbAt(distance, elevation, -100), 0); // clamp before start
  assert.equal(elevationAt(distance, elevation, 1500), 200);
  assert.ok(Math.abs(gradeAt(distance, elevation, 500) - 10) < 1);
  assert.ok(gradeAt(distance, elevation, 1500) > -3 && gradeAt(distance, elevation, 1500) < 3);
  assert.ok(Math.abs(gradeAt(distance, elevation, 2500) + 10) < 1);
});

test('坡度阈值常量对 UI 文案可见（3%）', () => {
  assert.equal(SLOPE_THRESHOLD_PCT, 3);
});
