import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Layout from '@/components/Layout';
// The map (and maplibre-gl) lives below the fold; loading it on demand keeps it
// out of the first-screen JS bundle.
const RunMap = lazy(() => import('@/components/RunMap'));
const RouteGallery = lazy(
  () => import('@/components/HikingDashboard/RouteGallery')
);
import RunTable from '@/components/RunTable';
import TerrainCard from '@/components/TerrainCard';
import HikingDashboard from '@/components/HikingDashboard';
import DayDetail from '@/components/HikingDashboard/DayDetail';
import Journey from '@/components/HikingDashboard/Journey';
import RunCalendar, {
  type CalendarMetric,
} from '@/components/HikingDashboard/RunCalendar';
import SectionHeader from '@/components/HikingDashboard/SectionHeader';
import HikingAnalysis from '@/components/HikingDashboard/TrainingAnalysis';
import useActivities from '@/hooks/useActivities';
import { sceneHashOf } from '@/vert/scenes';
import {
  IViewState,
  RunGeoData,
  geoJsonForRuns,
  getBoundsForGeoData,
  scrollToMap,
  titleForShow,
} from '@/utils/utils';
import {
  availableYears,
  buildCalendar,
  buildDataset,
  buildYearSeries,
  computeTotals,
  EXPLORER_RANGE_DIMENSIONS,
  explorerRangeHasFilter,
  explorerRangeLabel,
  filterByExplorerRange,
  filterRunsByMilestone,
  filterRunsByPeriod,
  filterRunsByProvince,
  filterRunsByScope,
  filterRunsBySeason,
  formatDistanceKm,
  formatNumber,
  milestoneLabelOfKey,
  parseExplorerRange,
  periodLabelOfKey,
  scopeLabel,
  seasonLabelOfKey,
  serializeExplorerRange,
  type ExplorerRangeState,
  type MetricKey,
  type RunRecord,
  type RunScope,
} from '@/utils/hikingStats';
import {
  ensureTracks,
  subscribeTracks,
  trackProgress,
} from '@/utils/tracks';
import { readUrlState, writeUrlState } from '@/utils/urlState';
import styles from '@/components/HikingDashboard/style.module.css';

type QuickKind = 'province' | 'season' | 'period' | 'milestone';

type QuickFilter = {
  kind: QuickKind;
  value: string;
} | null;

const QUICK_PREDICATE: Record<
  QuickKind,
  (_run: RunRecord, _value: string) => boolean
> = {
  province: filterRunsByProvince,
  season: filterRunsBySeason,
  period: filterRunsByPeriod,
  milestone: filterRunsByMilestone,
};

const quickLabel = (filter: NonNullable<QuickFilter>): string => {
  switch (filter.kind) {
    case 'province':
      return `省份 · ${filter.value}`;
    case 'season':
      return `季节 · ${seasonLabelOfKey(filter.value)}`;
    case 'period':
      return `时段 · ${periodLabelOfKey(filter.value)}`;
    case 'milestone':
      return `里程碑 · ${milestoneLabelOfKey(filter.value)}`;
  }
};

const Index = () => {
  const { activities } = useActivities();
  const { runs } = useMemo(() => buildDataset(activities), [activities]);

  // A link may address a day, a year or one activity: read it before the
  // first paint so the page opens on what the link talks about.
  const urlState = useMemo(() => readUrlState(), []);
  const deepLinkDate = useMemo(() => {
    if (!urlState.date) return null;
    // ignore a date the data does not cover — an empty view helps nobody
    const dates = runs.map((run) => run.date);
    if (!dates.length) return null;
    const first = dates[0];
    const last = dates[dates.length - 1];
    return urlState.date >= first && urlState.date <= last ? urlState.date : null;
  }, [runs, urlState.date]);
  const deepLinkRunId = urlState.runId;

  const [selectedYear, setSelectedYear] = useState(() => {
    if (deepLinkDate) return deepLinkDate.slice(0, 4);
    if (urlState.year) return urlState.year;
    const years = availableYears(runs);
    return years.length ? String(years[years.length - 1]) : 'all';
  });
  const [selectedMonth, setSelectedMonth] = useState<number | null>(() =>
    deepLinkDate ? Number(deepLinkDate.slice(5, 7)) : null
  );
  const [selectedDate, setSelectedDate] = useState<string | null>(
    () => deepLinkDate
  );
  const [selectedMetric, setSelectedMetric] =
    useState<MetricKey>('distance');
  const [calendarMetric, setCalendarMetric] =
    useState<CalendarMetric>('distance');
  const [selectedRunId, setSelectedRunId] = useState<number | null>(() => {
    if (urlState.runId === null) return null;
    return runs.some((run) => run.run_id === urlState.runId)
      ? urlState.runId
      : null;
  });
  const [quickFilter, setQuickFilter] = useState<QuickFilter>(null);

  // Mountain Explorer range filters (R5): distance / climb / altitude, ANDed.
  // Restored from the address bar so a filtered view is shareable.
  const [explorerRange, setExplorerRange] = useState<ExplorerRangeState>(
    () => parseExplorerRange(urlState.range)
  );
  const setExplorerDim = useCallback((dim: string, option: string) => {
    setExplorerRange((prev) => {
      const next = { ...prev, [dim]: option === 'all' ? 'all' : option };
      return next;
    });
  }, []);
  const scrollOnSelect = useRef(false);

  const scope: RunScope = useMemo(
    () => ({
      year: selectedYear,
      month: selectedMonth,
      date: selectedDate,
    }),
    [selectedYear, selectedMonth, selectedDate]
  );

  const filterNote = quickFilter ? quickLabel(quickFilter) : null;

  // province / season / time-of-day / milestone shortcuts narrow the whole
  // dashboard, not just the record table.
  const baseRuns = useMemo(() => {
    if (!quickFilter) return runs;
    return runs.filter((run) =>
      QUICK_PREDICATE[quickFilter.kind](run, quickFilter.value)
    );
  }, [runs, quickFilter]);

  const scopeRuns = useMemo(
    () => filterRunsByScope(baseRuns, scope),
    [baseRuns, scope]
  );

  // Explorer-only narrowing: the range filters drive the map and the record
  // table, not the career dashboard above (its totals stay whole-history).
  const explorerRuns = useMemo(
    () => filterByExplorerRange(scopeRuns, explorerRange),
    [scopeRuns, explorerRange]
  );

  const selectedRun =
    selectedRunId === null
      ? undefined
      : runs.find((run) => run.run_id === selectedRunId);

  const mapRuns = useMemo(
    () => (selectedRun ? [selectedRun] : explorerRuns),
    [selectedRun, explorerRuns]
  );

  // The bundle carries no geometry: ask for the years this view draws, then
  // rebuild the lines when a batch lands.
  const [tracksToken, setTracksToken] = useState(0);
  useEffect(
    () => subscribeTracks(() => setTracksToken((token) => token + 1)),
    []
  );
  useEffect(() => {
    ensureTracks(mapRuns);
  }, [mapRuns]);

  const tracks = useMemo(
    () => trackProgress(mapRuns),
    [mapRuns, tracksToken]
  );

  const fullGeoData = useMemo(
    () => geoJsonForRuns(mapRuns),
    [mapRuns, tracksToken]
  );
  const [geoData, setGeoData] = useState<RunGeoData>(
    () => fullGeoData
  );

  const bounds = useMemo(
    () => getBoundsForGeoData(fullGeoData),
    [fullGeoData]
  );
  const [viewState, setViewState] = useState<IViewState>({ ...bounds });

  useEffect(() => {
    setViewState({ ...bounds });
  }, [bounds]);

  // Draw large scopes in a few frames so MapLibre never blocks the main thread
  // on a single mutation of several hundred polylines.
  useEffect(() => {
    const features = fullGeoData.features;
    if (features.length <= 240 || selectedRun) {
      setGeoData(fullGeoData);
      return;
    }

    const step = Math.max(1, Math.ceil(features.length / 18));
    let count = step;
    setGeoData({ ...fullGeoData, features: features.slice(0, count) });
    const timer = window.setInterval(() => {
      count += step;
      if (count >= features.length) {
        setGeoData(fullGeoData);
        window.clearInterval(timer);
      } else {
        setGeoData({
          ...fullGeoData,
          features: features.slice(0, count),
        });
      }
    }, 70);

    return () => window.clearInterval(timer);
  }, [fullGeoData, selectedRun]);

  const clearScope = useCallback(() => {
    setSelectedYear('all');
    setSelectedMonth(null);
    setSelectedDate(null);
    setSelectedRunId(null);
    setQuickFilter(null);
  }, []);

  const selectYear = useCallback((year: string) => {
    setSelectedYear(year);
    setSelectedMonth(null);
    setSelectedDate(null);
    setSelectedRunId(null);
    setQuickFilter(null);
  }, []);

  const selectMonth = useCallback((year: number, month: number) => {
    setSelectedYear(String(year));
    setSelectedMonth(month);
    setSelectedDate(null);
    setSelectedRunId(null);
    setQuickFilter(null);
  }, []);

  const selectDate = useCallback(
    (date: string) => {
      if (selectedDate === date) {
        setSelectedDate(null);
        setSelectedRunId(null);
        return;
      }
      setSelectedYear(date.slice(0, 4));
      setSelectedMonth(Number(date.slice(5, 7)));
      setSelectedDate(date);
      setSelectedRunId(null);
      setQuickFilter(null);
    },
    [selectedDate]
  );

  const selectRun = useCallback((runId: number | null) => {
    setSelectedRunId(runId);
    if (runId !== null) {
      scrollOnSelect.current = true;
      scrollToMap();
    }
  }, []);

  // A click on a representative record lands on that exact run_id: the scope
  // follows the hike's own year / month / date so the calendar and map agree.
  const focusRun = useCallback(
    (runId: number) => {
      const run = runs.find((item) => item.run_id === runId);
      if (!run) return;
      setSelectedYear(String(run.year));
      setSelectedMonth(run.month);
      setSelectedDate(run.date);
      setSelectedRunId(runId);
      scrollOnSelect.current = true;
      scrollToMap();
    },
    [runs]
  );

  const selectQuickFilter = useCallback(
    (kind: QuickKind, value: string) => {
      setQuickFilter({ kind, value });
      setSelectedYear('all');
      setSelectedMonth(null);
      setSelectedDate(null);
      setSelectedRunId(null);
      scrollToMap();
    },
    []
  );

  const terrainRef = useRef<HTMLDivElement>(null);

  // Keep the address bar in step with the view, so a copied link shows the
  // same day / year / activity.
  useEffect(() => {
    writeUrlState({
      date: selectedDate,
      year: selectedDate ? null : selectedYear === 'all' ? null : selectedYear,
      runId: selectedRunId,
      range: serializeExplorerRange(explorerRange),
    });
  }, [selectedDate, selectedYear, selectedRunId, explorerRange]);

  // A deep link opens the day it talks about: bring the calendar into view.
  useEffect(() => {
    if (!deepLinkDate) return;
    const timer = window.setTimeout(() => {
      document
        .getElementById('calendar')
        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 400);
    return () => window.clearTimeout(timer);
  }, [deepLinkDate]);

  // A deep link to one activity opens its terrain, if it has a scene.
  useEffect(() => {
    if (!deepLinkRunId || !selectedRun) return;
    const timer = window.setTimeout(() => {
      terrainRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 600);
    return () => window.clearTimeout(timer);
  }, [deepLinkRunId, selectedRun]);

  // A run with a baked scene opens the 3D card below the map; bring it into
  // view once the map's own scroll has landed.
  useEffect(() => {
    if (!scrollOnSelect.current) return;
    scrollOnSelect.current = false;
    if (!selectedRun || !sceneHashOf(selectedRun.run_id)) return;
    const timer = window.setTimeout(() => {
      terrainRef.current?.scrollIntoView({
        behavior: 'smooth',
        block: 'start',
      });
    }, 260);
    return () => window.clearTimeout(timer);
  }, [selectedRun?.run_id]);

  const scopeTotals = useMemo(() => computeTotals(scopeRuns), [scopeRuns]);

  const mapTitle = useMemo(() => {
    // While a year's geometry is still on its way the map would otherwise show
    // fewer lines than the scope contains, so say so in the caption.
    const trackNote =
      tracks.wanted === 0 || tracks.present === tracks.wanted
        ? ''
        : tracks.failedBuckets.length > 0
          ? ` · ${formatNumber(tracks.failedBuckets.length)} 个年份的轨迹加载失败`
          : ` · 轨迹加载中 ${formatNumber(tracks.present)}/${formatNumber(tracks.wanted)}`;
    if (selectedRun) return `${titleForShow(selectedRun)}${trackNote}`;
    const rangeNote = explorerRangeHasFilter(explorerRange)
      ? ` · ${explorerRangeLabel(explorerRange)}`
      : '';
    const label = filterNote ?? scopeLabel(scope);
    if (!explorerRuns.length) return `${label}${rangeNote} · 无记录`;
    return `${label}${rangeNote} · ${formatNumber(explorerRuns.length)} 次 · ${formatDistanceKm(
      computeTotals(explorerRuns).distanceKm
    )} km${trackNote}`;
  }, [selectedRun, filterNote, scope, explorerRuns, explorerRange, tracks]);

  const yearSeries = useMemo(() => buildYearSeries(baseRuns), [baseRuns]);
  const latestYear = yearSeries.length
    ? yearSeries[yearSeries.length - 1].year
    : new Date().getFullYear();
  const calendarYear = selectedDate
    ? Number(selectedDate.slice(0, 4))
    : selectedMonth
      ? Number(selectedYear)
      : selectedYear !== 'all'
        ? Number(selectedYear)
        : latestYear;
  const calendar = useMemo(
    () => buildCalendar(baseRuns, calendarYear),
    [baseRuns, calendarYear]
  );
  const dayRuns = useMemo(
    () =>
      selectedDate ? scopeRuns.filter((run) => run.date === selectedDate) : [],
    [scopeRuns, selectedDate]
  );
  const minYear = yearSeries.length ? yearSeries[0].year : calendarYear;
  const maxYear = latestYear;

  return (
    <Layout>
      <HikingDashboard
        runs={runs}
        baseRuns={baseRuns}
        scopeRuns={scopeRuns}
        scope={scope}
        filterNote={filterNote}
        selectedMetric={selectedMetric}
        onSelectYear={selectYear}
        onSelectMonth={selectMonth}
        onSelectMetric={setSelectedMetric}
        onClearScope={clearScope}
      />

      <section id="journey" className={styles.section}>
        <Journey
          runs={baseRuns}
          onSelectRun={focusRun}
          onSelectProvince={(name) => selectQuickFilter('province', name)}
          onSelectSeason={(key) => selectQuickFilter('season', key)}
          onSelectPeriod={(key) => selectQuickFilter('period', key)}
          onSelectMilestone={(key) => selectQuickFilter('milestone', key)}
        />
      </section>

      <section id="training" className={styles.section}>
        <SectionHeader index="05" kicker="TRAINING ANALYSIS" title="训练分析">
          <span className={styles.scopePill}>
            {filterNote ?? scopeLabel(scope)}
          </span>
        </SectionHeader>

        <HikingAnalysis
          runs={scopeRuns}
          scopeLabel={filterNote ?? scopeLabel(scope)}
        />
      </section>

      <section id="explore" className={styles.section}>
        <SectionHeader index="06" kicker="TRAIL EXPLORER" title="徒步探索">
          <span className={styles.scopePill}>
            {filterNote ?? scopeLabel(scope)}
          </span>
        </SectionHeader>

        <div className="space-y-4">
          <div
            className="card flex flex-wrap items-center gap-x-4 gap-y-2 p-3 lg:p-4"
            role="group"
            aria-label="路线范围筛选（距离 / 爬升 / 最高海拔）"
          >
            <span className="text-xs font-semibold tracking-wide opacity-70">
              路线筛选
            </span>
            {EXPLORER_RANGE_DIMENSIONS.map((dim) => (
              <label
                key={dim.key}
                className="flex items-center gap-1.5 text-xs"
              >
                <span className="opacity-70">{dim.label}</span>
                <select
                  className="rounded border border-[#2a2a2a] bg-transparent px-2 py-1 text-xs"
                  value={explorerRange[dim.key] ?? 'all'}
                  onChange={(event) =>
                    setExplorerDim(dim.key, event.target.value)
                  }
                >
                  {dim.options.map((option) => (
                    <option key={option.key} value={option.key}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {explorerRangeHasFilter(explorerRange) ? (
              <button
                type="button"
                className="text-xs underline opacity-70 hover:opacity-100"
                onClick={() =>
                  setExplorerRange({ distance: 'all', climb: 'all', altitude: 'all' })
                }
              >
                清除范围筛选 ×
              </button>
            ) : null}
            <span className="ml-auto text-xs opacity-60">
              {explorerRangeHasFilter(explorerRange)
                ? `${formatNumber(explorerRuns.length)} / ${formatNumber(scopeRuns.length)} 条`
                : '缺失海拔/爬升的记录不会被 0 顶替'}
            </span>
          </div>

          <div className="card overflow-hidden">
            <Suspense fallback={<div style={{ minHeight: 420 }} className="p-6 text-sm opacity-70">地图加载中…</div>}>
              <RunMap
                title={mapTitle}
                viewState={viewState}
                geoData={geoData}
                setViewState={setViewState}
                changeYear={(year) =>
                  selectYear(year === 'Total' ? 'all' : year)
                }
                thisYear={selectedYear === 'all' ? 'Total' : selectedYear}
              />
            </Suspense>
            <p className="border-t border-[#2a2a2a] px-4 py-2 text-xs text-[var(--muted)]">
              轨迹按记录原样绘制；信号中断处断开显示，不做直线连接。
            </p>
          </div>

          <div ref={terrainRef} className="scroll-mt-20">
            {selectedRun ? (
              <TerrainCard
                run={selectedRun}
                onClose={() => selectRun(null)}
              />
            ) : null}
          </div>

          <div className="card p-4 lg:p-6">
            <RunTable
              runs={explorerRuns}
              selectedRunId={selectedRunId}
              onSelectRun={selectRun}
              onClearScope={clearScope}
            />
          </div>

          <Suspense
            fallback={
              <div className="card p-6 text-sm opacity-70">路线图库加载中…</div>
            }
          >
            <RouteGallery runs={baseRuns} onSelectRun={selectRun} />
          </Suspense>
        </div>
      </section>

      <section id="calendar" className={styles.section}>
        <div className="card p-4 lg:p-6">
          <RunCalendar
            calendar={calendar}
            metric={calendarMetric}
            selectedMonth={selectedMonth}
            selectedDate={selectedDate}
            minYear={minYear}
            maxYear={maxYear}
            onSelectMonth={selectMonth}
            onSelectDate={selectDate}
            onSelectYear={selectYear}
            onSelectMetric={setCalendarMetric}
          />
          {selectedDate && dayRuns.length ? (
            <DayDetail
              date={selectedDate}
              runs={dayRuns}
              selectedRunId={selectedRunId}
              onSelectRun={selectRun}
              onClose={() => selectDate(selectedDate)}
            />
          ) : null}
        </div>
      </section>

    </Layout>
  );
};

export default Index;
