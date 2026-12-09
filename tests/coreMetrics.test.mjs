import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const src = fs.readFileSync(
  path.join(root, 'src/components/HikingDashboard/CoreMetrics.tsx'),
  'utf8'
);

test('核心指标不展示无数据源的累计下降卡', () => {
  assert.ok(!src.includes('累计下降'), 'the empty 累计下降 card must stay removed');
  assert.ok(!src.includes('无下降字段'), 'no explanatory copy for the removed metric');
  assert.ok(!src.includes('elevation_loss'), 'no elevation_loss mention remains');
});

test('核心指标剩余四项与 4 列网格对齐', () => {
  for (const label of ['累计徒步里程', '累计徒步时长', '累计爬升', '最高到达海拔']) {
    assert.ok(src.includes(`label: '${label}'`), `missing ${label}`);
  }
  assert.equal((src.match(/label: '/g) || []).length, 4);
  const css = fs.readFileSync(
    path.join(root, 'src/components/HikingDashboard/style.module.css'),
    'utf8'
  );
  assert.match(css, /grid-template-columns: repeat\(4, minmax\(0, 1fr\)\)/);
});
