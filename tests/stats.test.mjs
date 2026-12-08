import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'vite';

const server = await createServer({
  root: process.cwd(),
  server: { middlewareMode: true },
  appType: 'custom',
  logLevel: 'error',
});
let stats;
try {
  stats = await server.ssrLoadModule('/src/utils/hikingStats.ts');
} finally {
  await server.close();
}

const {
  buildDataset,
  computeTotals,
  climbOf,
  aliveRuns,
  seasonKeyOfRun,
  availableYears,
  daysInMonth,
  firstWeekdayOffset,
  filterByExplorerRange,
  explorerRangeLabel,
  explorerRangeHasFilter,
  parseExplorerRange,
  serializeExplorerRange,
} = stats;

const act = (over = {}) => ({
  run_id: 1,
  name: 'test hike',
  distance: 10000,
  moving_time: '4:00:00',
  type: 'hiking',
  subtype: 'hiking',
  start_date: '2024-05-01 08:00:00',
  start_date_local: '2024-05-01 08:00:00',
  average_speed: 2.5 / 3.6,
  streak: 1,
  ...over,
});

test('buildDataset 只收 hiking 类型，去重并丢弃无效行', () => {
  const ds = buildDataset([
    act({ run_id: 1, type: 'hiking' }),
    act({ run_id: 2, type: 'run' }),
    act({ run_id: 3, type: 'cycling' }),
    act({ run_id: 4 }),
    act({ run_id: 4 }),
    act({ run_id: 5, distance: 0 }),
    act({ run_id: 6, moving_time: '' }),
    act({ run_id: 7, start_date_local: 'bad' }),
  ]);
  assert.equal(ds.runs.length, 2);
  assert.equal(ds.dropped, 6);
});

test('climbOf：有海拔时接受合理爬升，拒绝超过 2.5×海拔的异常值', () => {
  assert.equal(climbOf(act({ climb_terrain: 800, altitude_max: 1000 })), 800);
  assert.equal(climbOf(act({ climb_terrain: 3000, altitude_max: 1000 })), null);
});

test('climbOf：无海拔时用距离上限（100 m/km）校验', () => {
  assert.equal(climbOf(act({ elevation_gain: 500, distance: 10000 })), 500);
  assert.equal(climbOf(act({ elevation_gain: 2000, distance: 10000 })), null);
});

test('climbOf：无爬升字段或非正数返回 null（缺失不等于 0）', () => {
  assert.equal(climbOf(act({})), null);
  assert.equal(climbOf(act({ elevation_gain: 0 })), null);
  assert.equal(climbOf(act({ elevation_gain: -10 })), null);
});

test('aliveRuns 只保留有可用海拔的记录', () => {
  const ds = buildDataset([
    act({ run_id: 1, altitude_max: 1200 }),
    act({ run_id: 2 }),
    act({ run_id: 3, altitude_max: 0 }),
  ]);
  const alive = aliveRuns(ds.runs);
  assert.equal(alive.length, 1);
  assert.equal(alive[0].run_id, 1);
});

test('computeTotals：无爬升数据时 climbM 为 null 而非 0', () => {
  const t = computeTotals(buildDataset([act({ run_id: 1 }), act({ run_id: 2 })]).runs);
  assert.equal(t.climbM, null);
  assert.equal(t.climbCount, 0);
});

test('computeTotals：爬升求和并取最高海拔', () => {
  const t = computeTotals(
    buildDataset([
      act({ run_id: 1, elevation_gain: 400, altitude_max: 900 }),
      act({ run_id: 2, elevation_gain: 600, altitude_max: 1200 }),
    ]).runs
  );
  assert.equal(t.climbM, 1000);
  assert.equal(t.climbCount, 2);
  assert.equal(t.altitudeMaxM, 1200);
  assert.equal(t.aliveCount, 2);
});

test('seasonKeyOfRun 按月份映射四季', () => {
  assert.equal(seasonKeyOfRun(act({ start_date_local: '2024-04-01 08:00:00' })), 'spring');
  assert.equal(seasonKeyOfRun(act({ start_date_local: '2024-07-01 08:00:00' })), 'summer');
  assert.equal(seasonKeyOfRun(act({ start_date_local: '2024-10-01 08:00:00' })), 'autumn');
  assert.equal(seasonKeyOfRun(act({ start_date_local: '2024-01-01 08:00:00' })), 'winter');
  assert.equal(seasonKeyOfRun(act({ start_date_local: '' })), '');
});

test('日历边界与年份升序', () => {
  assert.equal(daysInMonth(2024, 2), 29);
  assert.equal(firstWeekdayOffset(2024, 3), 4);
  const ds = buildDataset([
    act({ run_id: 1, start_date_local: '2025-01-01 08:00:00' }),
    act({ run_id: 2, start_date_local: '2024-01-01 08:00:00' }),
  ]);
  assert.deepEqual(availableYears(ds.runs), [2024, 2025]);
});

/* -------- Explorer range filters (Mountain Explorer, R5) -------- */

const explorerFixture = () =>
  buildDataset([
    act({ run_id: 1, distance: 25000, climb_terrain: 600, altitude_max: 1300 }),
    act({ run_id: 2, distance: 8000, climb_terrain: 200, altitude_max: 400 }),
    act({ run_id: 3, distance: 15000 }), // 无爬升、无海拔
    act({ run_id: 4, distance: 22000, elevation_gain: 1200 }),
  ]).runs;

test('explorer 距离档：≥20km 只留真实长距离', () => {
  const runs = explorerFixture();
  const out = filterByExplorerRange(runs, { distance: 'long' });
  assert.deepEqual(out.map((r) => r.run_id).sort(), [1, 4]);
});

test('explorer 距离档：10–20 是半开区间 [10,20)', () => {
  const out = filterByExplorerRange(explorerFixture(), { distance: 'mid' });
  assert.deepEqual(out.map((r) => r.run_id), [3]);
});

test('explorer 爬升档：缺失爬升不当 0，known/≥500 严格排除缺失', () => {
  const runs = explorerFixture();
  const known = filterByExplorerRange(runs, { climb: 'known' });
  assert.deepEqual(known.map((r) => r.run_id).sort(), [1, 2, 4]);
  const big = filterByExplorerRange(runs, { climb: '500' });
  assert.deepEqual(big.map((r) => r.run_id).sort(), [1, 4]);
});

test('explorer 海拔档：≥1000 只留真实高海拔', () => {
  const out = filterByExplorerRange(explorerFixture(), { altitude: '1000' });
  assert.deepEqual(out.map((r) => r.run_id), [1]);
});

test('explorer 多维 AND 组合；all/空状态原样返回', () => {
  const runs = explorerFixture();
  const both = filterByExplorerRange(runs, { distance: 'long', altitude: 'known' });
  assert.deepEqual(both.map((r) => r.run_id), [1]);
  assert.equal(filterByExplorerRange(runs, {}).length, runs.length);
  assert.equal(filterByExplorerRange(runs, null).length, runs.length);
  assert.equal(filterByExplorerRange(runs, { distance: 'all' }).length, runs.length);
});

test('explorer 筛选摘要与 URL 序列化往返', () => {
  const state = { distance: 'long', climb: '500' };
  assert.ok(explorerRangeHasFilter(state));
  assert.equal(explorerRangeLabel(state), '距离 ≥20 km · 爬升 ≥500 m');
  const raw = serializeExplorerRange(state);
  assert.equal(raw, 'distance:long,climb:500');
  assert.deepEqual(parseExplorerRange(raw), state);
  assert.equal(serializeExplorerRange({ distance: 'all' }), null);
  assert.deepEqual(parseExplorerRange(null), {});
  assert.deepEqual(parseExplorerRange('bogus:xx,distance:nope'), {});
});

test('explorer 非法 URL 片段被丢弃（防注入/防脏状态）', () => {
  assert.deepEqual(parseExplorerRange('distance:__proto__'), {});
  assert.equal(explorerRangeHasFilter({ climb: 'all' }), false);
});
