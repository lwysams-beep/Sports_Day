import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
  Users,
} from 'lucide-react';
import type { LaneResult, ResultRole, SportsDatabase, StationPresence } from '../types.ts';
import {
  RESULT_ROLES,
  eventMatchesRole,
  getScoreCellColorClass,
  isHeatRollCallDone,
} from '../utils/roleHelpers.ts';

interface ObserverViewProps {
  db: SportsDatabase;
  stationPresence?: StationPresence[];
  presenceError?: string | null;
  liveSyncEnabled?: boolean;
  onToggleLiveSync?: () => void;
  onRefreshAll?: () => void;
}

const MONITORED_STATIONS: Array<{ role: ResultRole; label: string; mode: 'rollcall' | 'score' }> = [
  { role: 'TRACK_START', label: '徑項 (起點)', mode: 'rollcall' },
  { role: 'TRACK_FINISH', label: '徑項 (終點)', mode: 'score' },
  { role: 'LONG_JUMP_M', label: '跳遠 (男子)', mode: 'score' },
  { role: 'LONG_JUMP_F', label: '跳遠 (女子)', mode: 'score' },
  { role: 'THROW_M', label: '擲項 (男子)', mode: 'score' },
  { role: 'THROW_F', label: '擲項 (女子)', mode: 'score' },
];

function parseHHMM(timeStr: string): number | null {
  const m = String(timeStr || '')
    .trim()
    .match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

function getCurrentHHMM(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function getCurrentYYYYMMDD(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseDateTimeMs(dateStr: string | undefined, timeStr: string | undefined): number | null {
  const ds = String(dateStr || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ds)) return null;
  const mins = parseHHMM(timeStr || '');
  if (mins === null) return null;
  const [y, m, d] = ds.split('-').map(Number);
  const hh = Math.floor(mins / 60);
  const mm = mins % 60;
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
}

export const ObserverView: React.FC<ObserverViewProps> = ({
  db,
  stationPresence = [],
  presenceError = null,
  liveSyncEnabled = true,
  onToggleLiveSync,
  onRefreshAll,
}) => {
  const [liveDate, setLiveDate] = useState<string>(getCurrentYYYYMMDD);
  const [liveTime, setLiveTime] = useState<string>(getCurrentHHMM);
  const [simulatedDate, setSimulatedDate] = useState<string>('');
  const [simulatedTime, setSimulatedTime] = useState<string>('');
  const [expandedStation, setExpandedStation] = useState<ResultRole | null>(null);
  const [inspectEventCode, setInspectEventCode] = useState<string | null>(null);

  useEffect(() => {
    const t = window.setInterval(() => {
      setLiveDate(getCurrentYYYYMMDD());
      setLiveTime(getCurrentHHMM());
    }, 30000);
    return () => window.clearInterval(t);
  }, []);

  const effectiveDate = simulatedDate.trim() || liveDate;
  const effectiveTime = simulatedTime.trim() || liveTime;
  const nowDateTimeMs = parseDateTimeMs(effectiveDate, effectiveTime);
  const heatsDate = (db.config.heatsDate || '').trim();
  const finalsDate = (db.config.finalsDate || heatsDate).trim();
  const earliestMeetDate =
    heatsDate && finalsDate
      ? heatsDate <= finalsDate
        ? heatsDate
        : finalsDate
      : heatsDate || finalsDate;
  const isBeforeMeetDay = Boolean(earliestMeetDate && effectiveDate < earliestMeetDate);

  const progMap = useMemo(
    () => new Map(db.programme.map((p) => [p.eventCode, p])),
    [db.programme]
  );

  const rowsByEvent = useMemo(() => {
    const map = new Map<string, LaneResult[]>();
    for (const r of db.laneResults) {
      if (!map.has(r.eventCode)) map.set(r.eventCode, []);
      map.get(r.eventCode)!.push(r);
    }
    return map;
  }, [db.laneResults]);

  // 依賽程時間分析每個崗位是否落後預期
  const stationReports = useMemo(() => {
    return MONITORED_STATIONS.map((st) => {
      const matchedEvents = db.events
        .filter((ev) => eventMatchesRole(ev, st.role))
        .map((ev) => {
          const prg = progMap.get(ev.code);
          const schedMins = prg ? parseHHMM(prg.time) : null;
          const eventDate =
            prg?.day === 'FINAL_DAY'
              ? finalsDate || heatsDate
              : heatsDate || finalsDate;
          const schedMs = prg ? parseDateTimeMs(eventDate, prg.time) : null;
          const rows = (rowsByEvent.get(ev.code) || []).sort(
            (a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo
          );
          const total = rows.length;
          const doneCount =
            st.mode === 'rollcall'
              ? rows.filter(
                  (r) =>
                    r.checkedIn || r.status === 'OK' || r.status === 'ABS' || r.status === 'DNS'
                ).length
              : rows.filter((r) => r.status !== '').length;

          const isDone =
            total === 0
              ? true
              : st.mode === 'rollcall'
                ? doneCount >= total || isHeatRollCallDone(rows)
                : rows.some((r) => r.locked) || doneCount >= total;

          // 嚴格比對「系統設定的比賽日期＋賽程時間」：未到比賽日期絕不報延誤！
          let delayMins = 0;
          if (total > 0 && !isDone && schedMs !== null && nowDateTimeMs !== null) {
            if (nowDateTimeMs > schedMs) {
              delayMins = Math.floor((nowDateTimeMs - schedMs) / 60000);
            }
          }

          return {
            ev,
            time: prg?.time || '—',
            eventNum: prg?.eventNum ?? 999,
            schedMins,
            rows,
            total,
            doneCount,
            isDone,
            delayMins,
          };
        })
        .sort((a, b) => a.eventNum - b.eventNum);

      const activeEvents = matchedEvents.filter((e) => e.total > 0);
      const overdueEvents = activeEvents.filter((e) => e.delayMins > 0);
      const maxDelay = overdueEvents.reduce((mx, e) => Math.max(mx, e.delayMins), 0);
      const completedCount = activeEvents.filter((e) => e.isDone).length;
      const totalRemainingRows = overdueEvents.reduce(
        (sum, e) => sum + Math.max(0, e.total - e.doneCount),
        0
      );

      const severity: 'critical' | 'warning' | 'ok' =
        maxDelay >= 15 || overdueEvents.length >= 2
          ? 'critical'
          : overdueEvents.length >= 1
            ? 'warning'
            : 'ok';

      return {
        ...st,
        events: matchedEvents,
        activeTotal: activeEvents.length,
        completedCount,
        overdueEvents,
        maxDelay,
        totalRemainingRows,
        severity,
      };
    }).sort((a, b) => {
      const rank = { critical: 0, warning: 1, ok: 2 };
      return rank[a.severity] - rank[b.severity] || b.maxDelay - a.maxDelay;
    });
  }, [db.events, finalsDate, heatsDate, nowDateTimeMs, progMap, rowsByEvent]);

  const delayedStations = stationReports.filter((s) => s.severity !== 'ok');

  // 依崗位分組目前在線老師名單（顯示簡稱與人數）
  const presenceByRole = useMemo(() => {
    const map = new Map<ResultRole, StationPresence[]>();
    for (const p of stationPresence) {
      if (!map.has(p.role)) map.set(p.role, []);
      map.get(p.role)!.push(p);
    }
    return map;
  }, [stationPresence]);

  return (
    <div className="space-y-4">
      {/* 頂部精簡區塊：目前各崗位在線人手（實時） */}
      <div className="rounded-2xl border border-teal-200 bg-white p-3.5 shadow-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
            </span>
            <span className="text-xs font-extrabold text-slate-900">
              各崗位目前在線人手（實時）
            </span>
          </div>
          <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-800">
            在線共 {stationPresence.length} 人
          </span>
        </div>
        {presenceError && (
          <div className="mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            ⚠️ {presenceError}
          </div>
        )}

        <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {RESULT_ROLES.map((r) => {
            const members = presenceByRole.get(r.id) || [];
            const hasPeople = members.length > 0;
            return (
              <div
                key={r.id}
                className={`rounded-xl border px-2.5 py-2 text-xs ${
                  hasPeople
                    ? 'border-emerald-200 bg-emerald-50/50'
                    : 'border-slate-200 bg-slate-50/70'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="truncate font-extrabold text-slate-800">{r.shortLabel}</span>
                  <span
                    className={`shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                      hasPeople
                        ? 'bg-emerald-200 text-emerald-950'
                        : 'bg-slate-200 text-slate-500'
                    }`}
                  >
                    {members.length}人
                  </span>
                </div>
                <div className="mt-1 flex flex-wrap gap-1">
                  {hasPeople ? (
                    members.map((m) => (
                      <span
                        key={m.sessionId}
                        title={m.eventCode ? `目前項目：${m.eventCode}` : r.label}
                        className="inline-flex items-center gap-1 rounded-md bg-white px-1.5 py-0.5 text-[11px] font-bold text-slate-900 ring-1 ring-emerald-200"
                      >
                        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                        {m.name}
                      </span>
                    ))
                  ) : (
                    <span className="text-[11px] text-slate-400">無人值守</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 觀測員頂部總覽與時間基準 */}
      <div className="rounded-3xl bg-gradient-to-r from-amber-600 via-teal-700 to-teal-800 p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-bold">
              <Activity className="h-3.5 w-3.5" /> 觀測員進度監察看板
            </div>
            <h2 className="mt-1.5 text-2xl font-extrabold">各崗位賽程進度監察 & 人手調度建議</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex flex-wrap items-center gap-1.5 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold">
              <Clock className="h-4 w-4 text-amber-200" />
              基準：
              <input
                type="date"
                value={effectiveDate}
                onChange={(e) => setSimulatedDate(e.target.value)}
                className="rounded-lg bg-white/20 px-1.5 py-0.5 font-mono text-white focus:outline-none"
                title="可手動切換至比賽日期進行預演測試"
              />
              <input
                type="time"
                value={effectiveTime}
                onChange={(e) => setSimulatedTime(e.target.value)}
                className="rounded-lg bg-white/20 px-1.5 py-0.5 font-mono text-white focus:outline-none"
                title="可手動調整時間進行預演測試"
              />
              {(simulatedDate || simulatedTime) && (
                <button
                  type="button"
                  onClick={() => {
                    setSimulatedDate('');
                    setSimulatedTime('');
                  }}
                  className="rounded bg-white/20 px-1.5 py-0.5 text-[10px] hover:bg-white/30"
                >
                  回實時
                </button>
              )}
            </div>
            {onToggleLiveSync && (
              <button
                type="button"
                onClick={onToggleLiveSync}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition ${
                  liveSyncEnabled
                    ? 'bg-emerald-400 text-slate-950 hover:bg-emerald-300'
                    : 'bg-amber-300 text-slate-950 hover:bg-amber-200'
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    liveSyncEnabled ? 'animate-pulse bg-emerald-900' : 'bg-amber-800'
                  }`}
                />
                {liveSyncEnabled ? '即時監察中' : '已暫停（點此恢復）'}
              </button>
            )}
            {onRefreshAll && (
              <button
                type="button"
                onClick={onRefreshAll}
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold hover:bg-white/25"
              >
                <RefreshCw className="h-3.5 w-3.5" /> 立即刷新
              </button>
            )}
          </div>
        </div>

        {/* 即時人手調度警示條 */}
        <div className="mt-4 rounded-2xl bg-black/20 p-3.5 text-xs">
          {delayedStations.length === 0 ? (
            <div className="flex items-center gap-2 font-bold text-emerald-200">
              <CheckCircle2 className="h-4 w-4 shrink-0" />
              {isBeforeMeetDay ? (
                <span>
                  尚未到比賽日期（系統設定：{heatsDate || '未設定'}
                  {finalsDate && finalsDate !== heatsDate ? ` / ${finalsDate}` : ''}
                  ），目前無延誤項目；如需預演延誤燈號，可將上方基準日期切至比賽日測試。
                </span>
              ) : (
                <span>
                  目前所有崗位均符合賽程預期時間（基準 {effectiveDate} {effectiveTime}），暫無需抽調人手。
                </span>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 font-bold text-amber-200">
              <AlertTriangle className="h-4 w-4 shrink-0 text-amber-300" />
              <span>
                偵測到 {delayedStations.length} 個崗位落後於賽程時間，建議優先抽調人手支援：
              </span>
              {delayedStations.map((s) => (
                <span
                  key={s.role}
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-black ${
                    s.severity === 'critical'
                      ? 'bg-red-500 text-white'
                      : 'bg-amber-300 text-slate-950'
                  }`}
                >
                  {s.label}（落後 {s.maxDelay} 分鐘）
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* 6 大崗位監察卡片 */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
        {stationReports.map((st) => {
          const isExpanded = expandedStation === st.role;
          return (
            <div
              key={st.role}
              className={`rounded-2xl border-2 bg-white p-4 shadow-xs ${
                st.severity === 'critical'
                  ? 'border-red-400 bg-red-50/20'
                  : st.severity === 'warning'
                    ? 'border-amber-400 bg-amber-50/20'
                    : 'border-emerald-200'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="text-base font-extrabold text-slate-900">{st.label}</div>
                  <div className="mt-0.5 text-xs text-slate-500">
                    已完成項目：{st.completedCount} / {st.activeTotal}
                  </div>
                </div>
                <span
                  className={`rounded-full px-2.5 py-1 text-[11px] font-black ${
                    st.severity === 'critical'
                      ? 'bg-red-600 text-white'
                      : st.severity === 'warning'
                        ? 'bg-amber-400 text-slate-950'
                        : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {st.severity === 'critical'
                    ? `🔴 嚴重落後 ${st.maxDelay} 分`
                    : st.severity === 'warning'
                      ? `🟡 落後 ${st.maxDelay} 分`
                      : '🟢 進度正常'}
                </span>
              </div>

              {st.overdueEvents.length > 0 && (
                <div className="mt-3 space-y-1 rounded-xl bg-white/90 p-2.5 text-xs ring-1 ring-slate-200">
                  <div className="flex items-center gap-1 font-bold text-red-700">
                    <Users className="h-3.5 w-3.5" />
                    落後項目（待處理 {st.totalRemainingRows} 人次）：
                  </div>
                  {st.overdueEvents.slice(0, 4).map((e) => (
                    <div key={e.ev.code} className="flex items-center justify-between text-[11px]">
                      <span className="truncate font-semibold text-slate-800">
                        {e.time} {e.ev.name}
                      </span>
                      <span className="shrink-0 font-mono font-bold text-red-600">
                        {e.doneCount}/{e.total} (-{e.delayMins}m)
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => setExpandedStation(isExpanded ? null : st.role)}
                className="mt-3 inline-flex w-full items-center justify-center gap-1 rounded-xl bg-slate-100 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-200"
              >
                {isExpanded ? (
                  <>
                    <ChevronUp className="h-3.5 w-3.5" /> 收合該崗位全部項目
                  </>
                ) : (
                  <>
                    <ChevronDown className="h-3.5 w-3.5" /> 檢視該崗位全部項目與數據
                  </>
                )}
              </button>

              {isExpanded && (
                <div className="mt-2.5 max-h-72 space-y-1.5 overflow-y-auto border-t border-slate-100 pt-2.5">
                  {st.events.map((e) => {
                    const isInspect = inspectEventCode === `${st.role}_${e.ev.code}`;
                    return (
                      <div key={e.ev.code} className="rounded-xl border border-slate-200 bg-white">
                        <button
                          type="button"
                          onClick={() =>
                            setInspectEventCode(isInspect ? null : `${st.role}_${e.ev.code}`)
                          }
                          className="flex w-full items-center justify-between px-2.5 py-2 text-left text-xs hover:bg-slate-50"
                        >
                          <span className="truncate font-bold text-slate-800">
                            <span className="mr-1 font-mono text-teal-700">{e.time}</span>
                            {e.ev.name}
                          </span>
                          <span
                            className={`shrink-0 font-mono text-[11px] font-bold ${
                              e.isDone
                                ? 'text-emerald-700'
                                : e.delayMins > 0
                                  ? 'text-red-600'
                                  : 'text-slate-500'
                            }`}
                          >
                            {e.doneCount}/{e.total}
                          </span>
                        </button>
                        {isInspect && e.rows.length > 0 && (
                          <div className="border-t border-slate-100 p-2">
                            <div className="space-y-1">
                              {e.rows.map((r) => (
                                <div
                                  key={r.id}
                                  className={`flex items-center justify-between rounded px-2 py-1 text-[11px] ${
                                    r.status === 'ABS' || r.status === 'DNS'
                                      ? 'bg-slate-100 text-slate-400 grayscale'
                                      : 'bg-slate-50'
                                  }`}
                                >
                                  <span>
                                    H{r.heatNum}-L{r.laneNo} {r.className} {r.cname}
                                  </span>
                                  <span
                                    className={`rounded border px-1.5 py-0.5 font-mono ${getScoreCellColorClass(
                                      r
                                    )}`}
                                  >
                                    {r.status === 'DQ'
                                      ? '犯規'
                                      : r.status === 'ABS'
                                        ? '缺席'
                                        : r.record || (r.checkedIn ? '已報到' : '未點名')}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
