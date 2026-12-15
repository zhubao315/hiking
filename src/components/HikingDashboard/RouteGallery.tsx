import { useEffect, useMemo, useState } from 'react';
import { locationForRun, pathForRun } from '@/utils/utils';
import { ensureTracks, subscribeTracks } from '@/utils/tracks';
import { sceneHashOf } from '@/vert/scenes';
import {
  computeGeo,
  EXPLORER_RANGE_DIMENSIONS,
  filterByExplorerRange,
  formatDistanceKm,
  formatNumber,
  type RunRecord,
} from '@/utils/hikingStats';
import styles from './style.module.css';

/**
 * Route Gallery — every trail as a miniature of its own geometry.
 *
 * Thumbnails are drawn from the same polylines the big map uses (via
 * `pathForRun`, which pulls the year's track shard only when the bundle has
 * no encoded line), downsampled to a sparkline. Nothing is estimated: a run
 * without geometry shows an honest placeholder, and the 3D badge only lights
 * up for runs with a baked scene.
 */

interface RouteGalleryProps {
  runs: readonly RunRecord[];
  onSelectRun: (_runId: number) => void;
}

const VB_W = 100;
const VB_H = 64;
const MAX_THUMBS = 4800; // guard: sparkline math stays cheap
const PAGE = 24;

/** Downsampled [lng,lat] → SVG path inside the viewBox, y flipped. */
const sparkPath = (coords: Array<[number, number]>): string | null => {
  if (coords.length < 2) return null;
  let minLng = Infinity;
  let maxLng = -Infinity;
  let minLat = Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of coords) {
    if (lng < minLng) minLng = lng;
    if (lng > maxLng) maxLng = lng;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  const spanLng = maxLng - minLng || 1e-6;
  const spanLat = maxLat - minLat || 1e-6;
  // keep the aspect roughly honest inside the box
  const scale = Math.min(VB_W / spanLng, VB_H / spanLat);
  const offX = (VB_W - spanLng * scale) / 2;
  const offY = (VB_H - spanLat * scale) / 2;
  const step = Math.max(1, Math.ceil(coords.length / 90));
  const pts: string[] = [];
  for (let i = 0; i < coords.length; i += step) {
    const [lng, lat] = coords[i];
    const x = offX + (lng - minLng) * scale;
    const y = VB_H - (offY + (lat - minLat) * scale);
    pts.push(`${i ? 'L' : 'M'}${x.toFixed(1)},${y.toFixed(1)}`);
  }
  const [lastLng, lastLat] = coords[coords.length - 1];
  pts.push(
    `L${(offX + (lastLng - minLng) * scale).toFixed(1)},${(
      VB_H - (offY + (lastLat - minLat) * scale)
    ).toFixed(1)}`
  );
  return pts.join(' ');
};

const DISTANCE_OPTIONS = EXPLORER_RANGE_DIMENSIONS[0].options;
const CLIMB_OPTIONS = EXPLORER_RANGE_DIMENSIONS[1].options;
const SCENE_OPTIONS = [
  { key: 'all', label: '全部' },
  { key: 'yes', label: '有 3D 场景' },
  { key: 'no', label: '无 3D 场景' },
] as const;

const RouteGallery = ({ runs, onSelectRun }: RouteGalleryProps) => {
  const [year, setYear] = useState('all');
  const [province, setProvince] = useState('all');
  const [distanceKey, setDistanceKey] = useState('all');
  const [climbKey, setClimbKey] = useState('all');
  const [sceneKey, setSceneKey] = useState<string>('all');
  const [visible, setVisible] = useState(PAGE);

  const years = useMemo(
    () => [...new Set(runs.map((run) => run.year))].sort((a, b) => b - a),
    [runs]
  );
  const geo = useMemo(() => computeGeo(runs), [runs]);

  const filtered = useMemo(() => {
    let out: RunRecord[] = runs.slice(0, MAX_THUMBS);
    if (year !== 'all') out = out.filter((run) => String(run.year) === year);
    if (province !== 'all')
      out = out.filter((run) => locationForRun(run).province === province);
    out = filterByExplorerRange(out, { distance: distanceKey, climb: climbKey });
    if (sceneKey !== 'all') {
      out = out.filter(
        (run) => (sceneHashOf(run.run_id) !== undefined) === (sceneKey === 'yes')
      );
    }
    return out;
  }, [runs, year, province, distanceKey, climbKey, sceneKey]);

  const shown = filtered.slice(0, visible);

  // Thumbnails read the per-year track shards, which arrive asynchronously:
  // ask for the years on screen and redraw when a batch lands.
  const [, setTracksTick] = useState(0);
  useEffect(() => subscribeTracks(() => setTracksTick((t) => t + 1)), []);
  useEffect(() => {
    if (shown.length) void ensureTracks(shown);
  }, [shown]);

  const selectStyle =
    'rounded border border-[var(--terrain-border)] bg-transparent px-2 py-1 text-xs';

  return (
    <div className="card p-4 lg:p-6" id="route-gallery">
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-2">
        <h3 className="text-sm font-bold">路线图库</h3>
        <span className="text-xs opacity-60">
          {formatNumber(filtered.length)} 条路线 · 缩略图来自原始轨迹，缺失不补画
        </span>
      </div>

      <div
        className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-2"
        role="group"
        aria-label="路线图库筛选"
      >
        <select
          className={selectStyle}
          value={year}
          aria-label="年份"
          onChange={(e) => {
            setYear(e.target.value);
            setVisible(PAGE);
          }}
        >
          <option value="all">全部年份</option>
          {years.map((y) => (
            <option key={y} value={String(y)}>
              {y}
            </option>
          ))}
        </select>
        <select
          className={selectStyle}
          value={province}
          aria-label="省份"
          onChange={(e) => {
            setProvince(e.target.value);
            setVisible(PAGE);
          }}
        >
          <option value="all">全部省份</option>
          {geo.provinces.map((row) => (
            <option key={row.name} value={row.name}>
              {row.name}（{formatNumber(row.count)}）
            </option>
          ))}
        </select>
        <label className="flex items-center gap-1.5 text-xs">
          <span className="opacity-70">距离</span>
          <select
            className={selectStyle}
            value={distanceKey}
            onChange={(e) => {
              setDistanceKey(e.target.value);
              setVisible(PAGE);
            }}
          >
            {DISTANCE_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <span className="opacity-70">爬升</span>
          <select
            className={selectStyle}
            value={climbKey}
            onChange={(e) => {
              setClimbKey(e.target.value);
              setVisible(PAGE);
            }}
          >
            {CLIMB_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-1.5 text-xs">
          <span className="opacity-70">3D</span>
          <select
            className={selectStyle}
            value={sceneKey}
            onChange={(e) => {
              setSceneKey(e.target.value);
              setVisible(PAGE);
            }}
          >
            {SCENE_OPTIONS.map((o) => (
              <option key={o.key} value={o.key}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {shown.length ? (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {shown.map((run) => {
            const coords = pathForRun(run) as Array<[number, number]>;
            const path = sparkPath(coords);
            const has3d = sceneHashOf(run.run_id) !== undefined;
            return (
              <li key={run.run_id}>
                <button
                  type="button"
                  className="w-full rounded-lg border border-[var(--terrain-border)] p-2 text-left transition-colors hover:border-[var(--accent)]"
                  onClick={() => onSelectRun(run.run_id)}
                  aria-label={`${run.name || '未命名路线'}${has3d ? ' 3D' : ''} · ${run.date} · ${formatDistanceKm(run.distanceKm)} km${run.climbM !== null ? ` · +${Math.round(run.climbM)} m` : ''}${run.altitudeMaxM !== null ? ` · ▲${Math.round(run.altitudeMaxM)} m` : ''}`}
                >
                  <svg
                    viewBox={`0 0 ${VB_W} ${VB_H}`}
                    className="mb-1.5 w-full rounded bg-[var(--terrain-panel,rgba(255,255,255,0.03))]"
                    aria-hidden="true"
                  >
                    {path ? (
                      <path
                        d={path}
                        fill="none"
                        stroke="var(--accent, #e0ed5e)"
                        strokeWidth="1.4"
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                      />
                    ) : (
                      <text
                        x={VB_W / 2}
                        y={VB_H / 2 + 3}
                        textAnchor="middle"
                        fontSize="7"
                        fill="currentColor"
                        opacity="0.45"
                      >
                        无轨迹数据
                      </text>
                    )}
                  </svg>
                  <div className="truncate text-xs font-semibold">
                    {run.name || '未命名路线'}
                    {has3d ? (
                      <span className="ml-1 rounded bg-[var(--accent)] px-1 text-[10px] text-black">
                        3D
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] opacity-70">
                    <span>{run.date}</span>
                    <span>{formatDistanceKm(run.distanceKm)} km</span>
                    {run.climbM !== null ? (
                      <span>+{Math.round(run.climbM)} m</span>
                    ) : null}
                    {run.altitudeMaxM !== null ? (
                      <span>▲{Math.round(run.altitudeMaxM)} m</span>
                    ) : null}
                  </div>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="py-6 text-center text-sm opacity-60">
          没有符合筛选条件的路线。
        </p>
      )}

      {filtered.length > visible ? (
        <div className="mt-3 text-center">
          <button
            type="button"
            className="rounded border border-[var(--terrain-border)] px-3 py-1.5 text-xs hover:border-[var(--accent)]"
            onClick={() => setVisible((v) => v + PAGE)}
          >
            加载更多（还有 {formatNumber(filtered.length - visible)} 条）
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default RouteGallery;
