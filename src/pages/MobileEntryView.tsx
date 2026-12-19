import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Eye,
  EyeOff,
  Flame,
  Lock,
  LogOut,
  Monitor,
  RefreshCw,
  Search,
  Unlock,
  UserCheck,
  UserX,
  WifiOff,
} from 'lucide-react';
import type {
  AutoTimingHeatRecord,
  LaneResult,
  RainyDecisionMode,
  ResultRole,
  SportEvent,
  SportsDatabase,
  StationPresence,
} from '../types.ts';
import { getBestFieldAttempt, recalculateEventResults } from '../engine/sportsEngine.ts';
import {
  eventMatchesRole,
  getAttemptCellColorClass,
  getHeatFinishStatus,
  getRoleMeta,
  getScoreCellColorClass,
  isFinalCancelledByRain,
  isHeatRollCallDone,
  makeAutoTimingKey,
} from '../utils/roleHelpers.ts';
import { RoleSelectorView } from '../components/RoleSelectorView.tsx';
import { ScoreKeypadModal } from '../components/ScoreKeypadModal.tsx';
import { CommandDeskView } from '../components/CommandDeskView.tsx';
import { ObserverView } from '../components/ObserverView.tsx';
import { AwardsView } from '../components/AwardsView.tsx';
import { RainyPrinceView } from '../components/RainyPrinceView.tsx';
import { AutoTimingView } from '../components/AutoTimingView.tsx';
import { FinishRankingPanel } from '../components/FinishRankingPanel.tsx';

interface MobileEntryViewProps {
  db: SportsDatabase;
  isAdmin?: boolean;
  operatorName: string;
  selectedRole: ResultRole | null;
  onSelectRole: (role: ResultRole | null) => void;
  saveState: 'saved' | 'saving' | 'error';
  online: boolean;
  onChangeOperatorName: (name: string) => void;
  onPatchEventRows: (
    eventCode: string,
    changedRows: LaneResult[],
    allLocalEventRows: LaneResult[],
    immediate?: boolean
  ) => void;
  onToggleAnnouncementHandled: (key: string, handled: boolean) => void;
  onToggleAwarded: (key: string, awarded: boolean) => void;
  onToggleRainyActive?: (active: boolean) => void;
  onDecideRainyEvent?: (
    heatEvent: SportEvent,
    mode: RainyDecisionMode,
    heatRowsScored: LaneResult[],
    finalCode: string | undefined,
    finalRows: LaneResult[] | null
  ) => void;
  onSaveAutoTiming?: (record: AutoTimingHeatRecord) => Promise<void> | void;
  stationPresence?: StationPresence[];
  presenceError?: string | null;
  overviewLiveSync?: boolean;
  onToggleOverviewLiveSync?: () => void;
  onRefreshAllLanes?: () => void;
  onActiveEventChange: (eventCode: string | null) => void;
  onExitMobileMode: () => void;
  onLogout?: () => void;
  onNotify: (msg: string) => void;
}

export const MobileEntryView: React.FC<MobileEntryViewProps> = ({
  db,
  isAdmin = false,
  operatorName,
  selectedRole,
  onSelectRole,
  saveState,
  online,
  onChangeOperatorName,
  onPatchEventRows,
  onToggleAnnouncementHandled,
  onToggleAwarded,
  onToggleRainyActive,
  onDecideRainyEvent,
  onSaveAutoTiming,
  stationPresence = [],
  presenceError = null,
  overviewLiveSync = true,
  onToggleOverviewLiveSync,
  onRefreshAllLanes,
  onActiveEventChange,
  onExitMobileMode,
  onLogout,
  onNotify,
}) => {
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeHeat, setActiveHeat] = useState<number>(1);
  const [showCompletedHeats, setShowCompletedHeats] = useState(false);
  const [finishInputMode, setFinishInputMode] = useState<'rank' | 'manual'>('rank');

  const [keypadTarget, setKeypadTarget] = useState<{
    row: LaneResult;
    attemptIdx?: number;
  } | null>(null);
  const [rollCallPromptHeat, setRollCallPromptHeat] = useState<number | null>(null);

  // 切換角色時重置選中項目；司令台／觀測員／頒獎／雨天小王子刷新全場數據
  useEffect(() => {
    setSelectedCode(null);
    if (
      selectedRole === 'COMMAND' ||
      selectedRole === 'OBSERVER' ||
      selectedRole === 'AWARDS' ||
      selectedRole === 'RAINY_PRINCE'
    ) {
      onActiveEventChange(null);
      onRefreshAllLanes?.();
    }
  }, [selectedRole, onActiveEventChange, onRefreshAllLanes]);

  useEffect(() => {
    onActiveEventChange(selectedCode);
    setActiveHeat(1);
    setShowCompletedHeats(false);
    return () => {
      onActiveEventChange(null);
    };
  }, [selectedCode, onActiveEventChange]);

  const progMap = useMemo(
    () => new Map(db.programme.map((p) => [p.eventCode, p])),
    [db.programme]
  );

  const eventStats = useMemo(() => {
    const map = new Map<string, { total: number; done: number; rollDone: number; completed: boolean }>();
    for (const r of db.laneResults) {
      let cur = map.get(r.eventCode);
      if (!cur) {
        cur = { total: 0, done: 0, rollDone: 0, completed: false };
        map.set(r.eventCode, cur);
      }
      cur.total += 1;
      if (r.status !== '') cur.done += 1;
      if (r.checkedIn || r.status === 'ABS' || r.status === 'DNS' || r.status === 'OK') {
        cur.rollDone += 1;
      }
      if (r.locked) cur.completed = true;
    }
    return map;
  }, [db.laneResults]);

  const filteredEvents = useMemo(() => {
    if (!selectedRole) return [];
    const q = search.trim().toLowerCase();
    return [...db.events]
      .filter((ev) => {
        if (!eventMatchesRole(ev, selectedRole)) return false;
        if (q) {
          const text = `${ev.code} ${ev.name} ${ev.grade}`.toLowerCase();
          if (!text.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const pa = progMap.get(a.code)?.eventNum ?? 9999;
        const pb = progMap.get(b.code)?.eventNum ?? 9999;
        if (pa !== pb) return pa - pb;
        return a.code.localeCompare(b.code);
      });
  }, [db.events, progMap, search, selectedRole]);

  const selectedEvent = useMemo(
    () => (selectedCode ? db.events.find((e) => e.code === selectedCode) || null : null),
    [db.events, selectedCode]
  );

  const eventRows = useMemo(() => {
    if (!selectedCode) return [];
    return db.laneResults
      .filter((r) => r.eventCode === selectedCode)
      .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo);
  }, [db.laneResults, selectedCode]);

  const heats = useMemo(() => {
    const map = new Map<number, LaneResult[]>();
    for (const r of eventRows) {
      if (!map.has(r.heatNum)) map.set(r.heatNum, []);
      map.get(r.heatNum)!.push(r);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [eventRows]);

  const visibleHeats = useMemo(
    () =>
      heats.filter(([, rows]) => {
        const done = rows.every((r) => Boolean(r.heatDone));
        return showCompletedHeats || !done;
      }),
    [heats, showCompletedHeats]
  );

  const completedHeatsCount = heats.filter(([, rows]) =>
    rows.every((r) => Boolean(r.heatDone))
  ).length;

  // 若目前選中的組別已不在可見列表，自動切到第一個可見組別
  const effectiveHeatEntry = useMemo(() => {
    if (visibleHeats.length === 0) return null;
    const found = visibleHeats.find(([h]) => h === activeHeat);
    return found || visibleHeats[0];
  }, [visibleHeats, activeHeat]);

  const isEventCompleted = eventRows.some((r) => r.locked);
  const roleMeta = selectedRole ? getRoleMeta(selectedRole) : null;

  const applyRowPatches = (
    changedIds: string[],
    updater: (rows: LaneResult[]) => LaneResult[],
    immediate = true
  ) => {
    if (!selectedEvent) return;
    const rawUpdated = updater(eventRows);
    const recalculated = recalculateEventResults(selectedEvent, rawUpdated, db.config);
    const idSet = new Set(changedIds);
    const changed = recalculated.filter((r) => idSet.has(r.id));
    onPatchEventRows(selectedEvent.code, changed, recalculated, immediate);
  };

  const handleMarkPresence = (row: LaneResult, mode: 'PRESENT' | 'ABS') => {
    if (isEventCompleted) return;
    applyRowPatches([row.id], (rows) =>
      rows.map((r) => {
        if (r.id !== row.id) return r;
        if (mode === 'ABS') {
          return { ...r, checkedIn: false, status: 'ABS', record: '' };
        }
        return {
          ...r,
          checkedIn: true,
          status: r.status === 'ABS' || r.status === 'DNS' ? '' : r.status,
        };
      })
    );
  };

  const handleMarkHeatAllPresent = (heatNum: number, heatRows: LaneResult[]) => {
    if (isEventCompleted) return;
    const ids = heatRows.map((r) => r.id);
    applyRowPatches(ids, (rows) =>
      rows.map((r) =>
        r.heatNum === heatNum
          ? {
              ...r,
              checkedIn: true,
              status: r.status === 'ABS' || r.status === 'DNS' ? '' : r.status,
            }
          : r
      )
    );
    onNotify(`第 ${heatNum} 組已全組報到 ✓`);
  };

  const handleOpenScoreKeypad = (row: LaneResult, heatRows: LaneResult[], attemptIdx?: number) => {
    if (isEventCompleted || !selectedRole || !roleMeta) return;

    if (roleMeta.needsRollCallBeforeEntry && !isHeatRollCallDone(heatRows)) {
      setRollCallPromptHeat(row.heatNum);
      return;
    }

    const isAbsent = row.status === 'ABS' || row.status === 'DNS';
    if (isAbsent) {
      const msg =
        selectedRole === 'TRACK_FINISH'
          ? `⚠️ 警告：${row.className}${row.classNo ? `(${row.classNo})` : ''} ${row.cname} 由起點標記為「缺席」。\n\n確定要手動改為出席並錄入成績嗎？`
          : `${row.className}${row.classNo ? `(${row.classNo})` : ''} ${row.cname} 目前為「缺席」，是否改回「出席」並錄入成績？`;
      if (!window.confirm(msg)) return;
      handleMarkPresence(row, 'PRESENT');
    }

    setKeypadTarget({ row, attemptIdx });
  };

  const handleKeypadConfirm = (formattedVal: string) => {
    if (!keypadTarget || !selectedEvent) return;
    const { row, attemptIdx } = keypadTarget;

    if (selectedEvent.type === 'F' && attemptIdx !== undefined) {
      applyRowPatches([row.id], (rows) =>
        rows.map((r) => {
          if (r.id !== row.id) return r;
          const prevAttempts = r.attempts ? [...r.attempts] : ['', '', ''];
          while (prevAttempts.length < 3) prevAttempts.push('');
          prevAttempts[attemptIdx] = formattedVal;
          const best = getBestFieldAttempt(prevAttempts);
          return {
            ...r,
            checkedIn: true,
            attempts: prevAttempts,
            record: best,
            status: best ? 'OK' : r.status === 'DQ' ? '' : r.status,
          };
        })
      );
    } else {
      applyRowPatches([row.id], (rows) =>
        rows.map((r) =>
          r.id === row.id
            ? {
                ...r,
                checkedIn: true,
                record: formattedVal,
                status: formattedVal ? 'OK' : '',
              }
            : r
        )
      );
    }
  };

  const handleKeypadMarkDq = () => {
    if (!keypadTarget || !selectedEvent) return;
    const { row, attemptIdx } = keypadTarget;

    if (selectedEvent.type === 'F' && attemptIdx !== undefined) {
      applyRowPatches([row.id], (rows) =>
        rows.map((r) => {
          if (r.id !== row.id) return r;
          const prevAttempts = r.attempts ? [...r.attempts] : ['', '', ''];
          while (prevAttempts.length < 3) prevAttempts.push('');
          prevAttempts[attemptIdx] = 'X';
          const best = getBestFieldAttempt(prevAttempts);
          const allX = prevAttempts.every((a) => a.trim().toUpperCase() === 'X');
          return {
            ...r,
            checkedIn: true,
            attempts: prevAttempts,
            record: best,
            status: allX ? 'DQ' : best ? 'OK' : '',
          };
        })
      );
    } else {
      applyRowPatches([row.id], (rows) =>
        rows.map((r) =>
          r.id === row.id ? { ...r, checkedIn: true, record: '', status: 'DQ' } : r
        )
      );
    }
  };

  // 手機版「完成記錄」：隱藏本組並自動跳轉到下一組！
  const handleCompleteHeatMobile = (heatNum: number, heatRows: LaneResult[], done: boolean) => {
    const ids = heatRows.map((r) => r.id);
    applyRowPatches(ids, (rows) =>
      rows.map((r) => (r.heatNum === heatNum ? { ...r, heatDone: done } : r))
    );

    if (done) {
      // 找出下一個尚未完成的組別並自動跳轉
      const nextHeat = heats.find(
        ([h, rows]) => h > heatNum && !rows.every((r) => Boolean(r.heatDone))
      ) || heats.find(([h, rows]) => h !== heatNum && !rows.every((r) => Boolean(r.heatDone)));

      if (nextHeat) {
        setActiveHeat(nextHeat[0]);
        window.scrollTo({ top: 0, behavior: 'smooth' });
        onNotify(`第 ${heatNum} 組已完成，已自動跳至第 ${nextHeat[0]} 組！`);
      } else {
        onNotify(`第 ${heatNum} 組已完成，本項目全部組別已錄入完畢 🎉`);
      }
    } else {
      onNotify(`已重新展開第 ${heatNum} 組`);
    }
  };

  const handleToggleCompleteEvent = () => {
    if (!selectedEvent || eventRows.length === 0) return;
    const nextLocked = !isEventCompleted;
    const ids = eventRows.map((r) => r.id);
    applyRowPatches(ids, (rows) =>
      rows.map((r) => ({ ...r, locked: nextLocked, heatDone: nextLocked ? true : r.heatDone }))
    );
    onNotify(
      nextLocked
        ? `「${selectedEvent.name}」已標記為完成賽事！`
        : `已重新開放「${selectedEvent.name}」編輯`
    );
  };

  return (
    <div className="min-h-screen bg-slate-100 pb-20">
      {/* 湖水綠手機頂部列 */}
      <header className="sticky top-0 z-30 bg-gradient-to-r from-teal-700 to-teal-600 px-3 py-3 text-white shadow-md">
        <div className="mx-auto flex max-w-xl items-center justify-between gap-2">
          {selectedEvent ? (
            <button
              type="button"
              onClick={() => setSelectedCode(null)}
              className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-sm font-bold active:bg-white/25"
            >
              <ArrowLeft className="h-4 w-4" /> 項目列表
            </button>
          ) : selectedRole ? (
            <button
              type="button"
              onClick={() => onSelectRole(null)}
              className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-bold active:bg-white/25"
            >
              <RefreshCw className="h-3.5 w-3.5" /> {roleMeta?.shortLabel} · 換崗位
            </button>
          ) : (
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">手機極速錄入模式</div>
              <div className="truncate text-[11px] text-teal-100">{db.config.schoolName}</div>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => {
                const next = window.prompt('請輸入目前操作老師姓名或崗位：', operatorName);
                if (next !== null && next.trim()) {
                  onChangeOperatorName(next);
                  onNotify(`已切換操作者：${next.trim()}`);
                }
              }}
              className="max-w-[96px] truncate rounded-lg bg-white/15 px-2 py-1.5 text-xs font-semibold"
            >
              {operatorName || '填姓名'}
            </button>
            <button
              type="button"
              onClick={onExitMobileMode}
              className="inline-flex items-center gap-1 rounded-lg bg-white px-2.5 py-1.5 text-xs font-bold text-teal-800 shadow-xs active:bg-teal-50"
            >
              <Monitor className="h-3.5 w-3.5" /> 電腦版
            </button>
            {onLogout && (
              <button
                type="button"
                onClick={onLogout}
                title="登出系統"
                className="inline-flex items-center gap-1 rounded-lg bg-white/15 px-2 py-1.5 text-xs font-bold text-white active:bg-white/25"
              >
                <LogOut className="h-3.5 w-3.5" /> 登出
              </button>
            )}
          </div>
        </div>

        <div className="mx-auto mt-2 flex max-w-xl items-center justify-between text-[11px] text-teal-50">
          <span className="inline-flex items-center gap-1.5 font-bold">
            {online ? (
              <>
                <span className="relative flex h-2.5 w-2.5 shrink-0">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
                  <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-400" />
                </span>
                {selectedEvent ? '即時同步中（僅同步此項目）' : '即時同步中（雲端已連線）'}
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-200" /> 離線暫存中
              </>
            )}
          </span>
          <span className="inline-flex items-center gap-1 font-bold">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-200" />
            {saveState === 'saving' ? '儲存中...' : saveState === 'error' ? '待重試' : '已同步'}
          </span>
        </div>
      </header>

      <div className="mx-auto max-w-xl p-3">
        {/* ================= 畫面 0：選擇崗位角色 ================= */}
        {!selectedRole ? (
          <RoleSelectorView
            operatorName={operatorName}
            isAdmin={isAdmin}
            onSelectRole={(role) => onSelectRole(role)}
            compact
          />
        ) : selectedRole === 'COMMAND' ? (
          <CommandDeskView
            db={db}
            operatorName={operatorName}
            liveSyncEnabled={overviewLiveSync}
            onToggleLiveSync={onToggleOverviewLiveSync}
            onToggleHandled={onToggleAnnouncementHandled}
            onRefreshAll={onRefreshAllLanes}
          />
        ) : selectedRole === 'OBSERVER' ? (
          <ObserverView
            db={db}
            stationPresence={stationPresence}
            presenceError={presenceError}
            liveSyncEnabled={overviewLiveSync}
            onToggleLiveSync={onToggleOverviewLiveSync}
            onRefreshAll={onRefreshAllLanes}
          />
        ) : selectedRole === 'AWARDS' ? (
          <AwardsView
            db={db}
            operatorName={operatorName}
            liveSyncEnabled={overviewLiveSync}
            onToggleLiveSync={onToggleOverviewLiveSync}
            onToggleAwarded={onToggleAwarded}
            onRefreshAll={onRefreshAllLanes}
          />
        ) : isAdmin && selectedRole === 'RAINY_PRINCE' && onToggleRainyActive && onDecideRainyEvent ? (
          <RainyPrinceView
            db={db}
            operatorName={operatorName}
            liveSyncEnabled={overviewLiveSync}
            onToggleLiveSync={onToggleOverviewLiveSync}
            onToggleRainyActive={onToggleRainyActive}
            onDecideRainyEvent={onDecideRainyEvent}
            onRefreshAll={onRefreshAllLanes}
            onNotify={onNotify}
          />
        ) : selectedRole === 'TRACK_AUTO_TIMING' && onSaveAutoTiming ? (
          <AutoTimingView
            db={db}
            operatorName={operatorName}
            onSaveAutoTiming={onSaveAutoTiming}
          />
        ) : !selectedEvent ? (
          /* ================= 畫面 A：該崗位項目清單 ================= */
          <div className="space-y-3">
            <div className="rounded-2xl bg-white p-3 shadow-xs">
              <div className="mb-2 text-xs font-extrabold text-teal-800">
                目前崗位：{roleMeta?.label}（共 {filteredEvents.length} 項）
              </div>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜尋項目名稱..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-2">
              {filteredEvents.map((ev) => {
                const stat = eventStats.get(ev.code) || {
                  total: 0,
                  done: 0,
                  rollDone: 0,
                  completed: false,
                };
                const prg = progMap.get(ev.code);
                const curCount = selectedRole === 'TRACK_START' ? stat.rollDone : stat.done;
                const pct = stat.total > 0 ? Math.round((curCount / stat.total) * 100) : 0;
                const isTrackRole =
                  selectedRole === 'TRACK_START' || selectedRole === 'TRACK_FINISH';
                const cancelledByRain = isFinalCancelledByRain(ev, db.events, db.rainyPlan);
                const hasFinalListReady =
                  isTrackRole &&
                  ev.round === 'FINAL' &&
                  stat.total > 0 &&
                  !stat.completed &&
                  !cancelledByRain;
                const roundTag = ev.round === 'HEAT' ? '(初)' : '(決)';

                return (
                  <button
                    key={ev.code}
                    type="button"
                    onClick={() => setSelectedCode(ev.code)}
                    className={`flex w-full items-center justify-between gap-3 rounded-2xl border p-3.5 text-left shadow-xs active:scale-[0.99] ${
                      cancelledByRain
                        ? 'border-2 border-slate-300 bg-slate-100 text-slate-500'
                        : hasFinalListReady
                          ? 'purple-pulse-card bg-purple-50/30'
                          : 'border-slate-200 bg-white active:border-teal-500'
                    }`}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {prg && (
                          <span className="rounded-md bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-700">
                            #{prg.eventNum} {prg.time}
                          </span>
                        )}
                        {isTrackRole && (
                          <span
                            className={`rounded-md px-1.5 py-0.5 text-[11px] font-extrabold ${
                              ev.round === 'HEAT'
                                ? 'bg-sky-100 text-sky-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}
                          >
                            {roundTag}
                          </span>
                        )}
                        {cancelledByRain ? (
                          <span className="text-[11px] font-extrabold text-red-600">
                            (以初賽計時決定名次)
                          </span>
                        ) : stat.completed ? (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-100 px-1.5 py-0.5 text-[11px] font-bold text-emerald-800">
                            <Lock className="h-3 w-3" /> 已完成賽事
                          </span>
                        ) : hasFinalListReady ? (
                          <span className="rounded-md bg-purple-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                            (已入決賽名單)
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 truncate text-base font-extrabold text-slate-900">
                        {ev.name}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                        <span>
                          {selectedRole === 'TRACK_START' ? '已點名' : '已錄入'}{' '}
                          <strong className="text-teal-700">{curCount}</strong> / {stat.total} 人
                        </span>
                        {ev.record && <span>· 紀錄 {ev.record}</span>}
                      </div>
                      {stat.total > 0 && (
                        <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-teal-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          /* ================= 畫面 B：單項目手機操作（一次一組 + 自動跳下一組） ================= */
          <div className="space-y-3">
            <div className="rounded-2xl border border-teal-200 bg-white p-3.5 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">{selectedEvent.name}</h2>
                  {selectedEvent.record && (
                    <div className="mt-0.5 text-xs font-semibold text-teal-700">
                      大會紀錄：{selectedEvent.record}（{selectedEvent.recordHolder || '—'}）
                    </div>
                  )}
                </div>
                {selectedRole !== 'TRACK_START' && (
                  <button
                    type="button"
                    onClick={handleToggleCompleteEvent}
                    className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-extrabold ${
                      isEventCompleted
                        ? 'bg-slate-200 text-slate-700'
                        : 'bg-teal-600 text-white active:bg-teal-700'
                    }`}
                  >
                    {isEventCompleted ? (
                      <>
                        <Unlock className="h-3.5 w-3.5" /> 重新開放
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> 完成賽事
                      </>
                    )}
                  </button>
                )}
              </div>

              {/* 組別切換列 + 顯示已完成組別開關 */}
              <div className="mt-3 flex flex-wrap items-center gap-1.5">
                {visibleHeats.map(([h, rows]) => {
                  const done = rows.every((r) => Boolean(r.heatDone));
                  const active = effectiveHeatEntry?.[0] === h;
                  return (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setActiveHeat(h)}
                      className={`rounded-full px-3 py-1 text-xs font-bold ${
                        active
                          ? 'bg-teal-600 text-white shadow-xs'
                          : done
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      第 {h} 組{done ? ' ✓' : ''}
                    </button>
                  );
                })}
                {completedHeatsCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowCompletedHeats((v) => !v)}
                    className="ml-auto inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-600"
                  >
                    {showCompletedHeats ? (
                      <EyeOff className="h-3 w-3" />
                    ) : (
                      <Eye className="h-3 w-3" />
                    )}
                    {showCompletedHeats
                      ? `隱藏已完成 (${completedHeatsCount})`
                      : `顯示已完成 (${completedHeatsCount})`}
                  </button>
                )}
              </div>
            </div>

            {!effectiveHeatEntry ? (
              <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                <div className="text-base font-extrabold text-emerald-900">
                  {heats.length === 0
                    ? '此項目尚未產生分組線道'
                    : '全部組別均已完成記錄 🎉'}
                </div>
                {completedHeatsCount > 0 && (
                  <div className="mt-3 flex justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowCompletedHeats(true)}
                      className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-emerald-800"
                    >
                      顯示已完成組別
                    </button>
                    {selectedRole !== 'TRACK_START' && !isEventCompleted && (
                      <button
                        type="button"
                        onClick={handleToggleCompleteEvent}
                        className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-extrabold text-white"
                      >
                        標記「完成賽事」
                      </button>
                    )}
                  </div>
                )}
              </div>
            ) : (
              (() => {
                const [heatNum, heatRows] = effectiveHeatEntry;
                const heatDone = heatRows.every((r) => Boolean(r.heatDone));
                const rollCallDone = isHeatRollCallDone(heatRows);
                const finishStatus = getHeatFinishStatus(heatRows);

                return (
                  <div className="space-y-2.5">
                    {/* 本組狀態與快捷動作條 */}
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-teal-50 px-3.5 py-2.5 ring-1 ring-teal-200">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded-lg bg-teal-700 px-2 py-0.5 text-xs font-extrabold text-white">
                          第 {heatNum} 組
                        </span>
                        {selectedRole === 'TRACK_START' && (
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                              finishStatus.allRecorded
                                ? 'bg-emerald-200 text-black'
                                : finishStatus.anyRecorded
                                  ? 'bg-amber-200 text-black'
                                  : 'bg-slate-200 text-slate-700'
                            }`}
                          >
                            {finishStatus.allRecorded
                              ? `終點已錄入 ✓ (${finishStatus.recorded}/${finishStatus.expected})`
                              : finishStatus.anyRecorded
                                ? `終點錄入中 (${finishStatus.recorded}/${finishStatus.expected})`
                                : '終點尚未錄入'}
                          </span>
                        )}
                        {roleMeta?.needsRollCallBeforeEntry && !rollCallDone && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2 py-0.5 text-[11px] font-extrabold text-black">
                            <AlertTriangle className="h-3 w-3" /> 請先點名
                          </span>
                        )}
                      </div>

                      {(selectedRole === 'TRACK_START' || roleMeta?.needsRollCallBeforeEntry) &&
                        !isEventCompleted && (
                          <button
                            type="button"
                            onClick={() => handleMarkHeatAllPresent(heatNum, heatRows)}
                            className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1 text-xs font-bold text-teal-800 ring-1 ring-teal-300 active:bg-teal-100"
                          >
                            <CheckCheck className="h-3.5 w-3.5" /> 全組報到
                          </button>
                        )}
                    </div>

                    {/* 徑項 (終點名次)：一鍵切換「依序點名次捉人」↔「傳統手動輸入」 */}
                    {selectedRole === 'TRACK_FINISH' && (
                      <div className="grid grid-cols-2 gap-1.5 rounded-2xl bg-white p-1.5 shadow-xs ring-1 ring-slate-200">
                        <button
                          type="button"
                          onClick={() => setFinishInputMode('rank')}
                          className={`rounded-xl py-2 text-xs font-extrabold transition ${
                            finishInputMode === 'rank'
                              ? 'bg-teal-600 text-white shadow-xs'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          ⚡ 依序點名次捉人
                        </button>
                        <button
                          type="button"
                          onClick={() => setFinishInputMode('manual')}
                          className={`rounded-xl py-2 text-xs font-extrabold transition ${
                            finishInputMode === 'manual'
                              ? 'bg-teal-600 text-white shadow-xs'
                              : 'text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          ⌨️ 傳統手動輸入
                        </button>
                      </div>
                    )}

                    {/* 依序點名次模式（整合 iPad 自動計時與後備修正） */}
                    {selectedRole === 'TRACK_FINISH' && finishInputMode === 'rank' ? (
                      <FinishRankingPanel
                        event={selectedEvent}
                        heatNum={heatNum}
                        heatRows={heatRows}
                        autoTimingRecord={
                          db.autoTiming?.[makeAutoTimingKey(selectedEvent.code, heatNum)]
                        }
                        onApplyHeatUpdates={(updates) => {
                          const map = new Map(updates.map((u) => [u.rowId, u]));
                          applyRowPatches(
                            updates.map((u) => u.rowId),
                            (rows) =>
                              rows.map((r) => {
                                const patch = map.get(r.id);
                                if (!patch) return r;
                                return {
                                  ...r,
                                  checkedIn: patch.status === 'OK' ? true : r.checkedIn,
                                  record: patch.record,
                                  status: patch.status,
                                };
                              })
                          );
                        }}
                        onOpenManualKeypad={(row) => handleOpenScoreKeypad(row, heatRows)}
                      />
                    ) : (
                      /* 學生卡片列表（傳統模式／起點／田賽） */
                      heatRows.map((row) => {
                      const isAbsent = row.status === 'ABS' || row.status === 'DNS';
                      const attempts = row.attempts || ['', '', ''];
                      return (
                        <div
                          key={row.id}
                          className={`rounded-2xl border-2 p-3.5 shadow-xs transition ${
                            isAbsent
                              ? 'border-slate-300 bg-slate-100 text-slate-500 grayscale'
                              : 'border-slate-200 bg-white'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="inline-flex h-8 min-w-[2rem] items-center justify-center rounded-xl bg-teal-600 px-2 font-mono text-sm font-black text-white">
                                {row.laneNo}
                              </span>
                              <div>
                                <div className="text-base font-extrabold text-slate-900">
                                  {row.cname}
                                  <span className="ml-1.5 text-xs font-semibold text-slate-500">
                                    {row.className}
                                    {row.classNo ? `(${row.classNo})` : ''}
                                  </span>
                                </div>
                                <div className="text-[11px] text-slate-400">
                                  {row.athleteNo ? `編號 ${row.athleteNo}` : ''}
                                  {isAbsent ? ' · 已標記缺席' : ''}
                                </div>
                              </div>
                            </div>

                            <div className="text-right">
                              {row.finalPos && (
                                <div className="rounded-lg bg-teal-50 px-2 py-0.5 text-xs font-black text-teal-800">
                                  總第 {row.finalPos} 名
                                </div>
                              )}
                              {row.isNewRecord && row.status === 'OK' && (
                                <div className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-black">
                                  <Flame className="h-3 w-3" /> 破紀錄
                                </div>
                              )}
                            </div>
                          </div>

                          {/* 點名操作鈕（徑項起點 或 田賽四崗位） */}
                          {(selectedRole === 'TRACK_START' || roleMeta?.needsRollCallBeforeEntry) && (
                            <div className="mt-2.5 grid grid-cols-2 gap-2">
                              <button
                                type="button"
                                disabled={isEventCompleted}
                                onClick={() => handleMarkPresence(row, 'PRESENT')}
                                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-extrabold transition ${
                                  row.checkedIn && !isAbsent
                                    ? 'bg-teal-600 text-white'
                                    : 'bg-slate-100 text-slate-700 active:bg-teal-100'
                                }`}
                              >
                                <UserCheck className="h-4 w-4" />
                                {isAbsent ? '改回出席' : '已報到 ✓'}
                              </button>
                              <button
                                type="button"
                                disabled={isEventCompleted}
                                onClick={() => handleMarkPresence(row, 'ABS')}
                                className={`inline-flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-extrabold transition ${
                                  isAbsent
                                    ? 'bg-slate-700 text-white'
                                    : 'bg-slate-100 text-slate-700 active:bg-slate-200'
                                }`}
                              >
                                <UserX className="h-4 w-4" /> 缺席
                              </button>
                            </div>
                          )}

                          {/* 成績方格（點擊彈出 0-9 / 小數點 / Backspace / 犯規 鍵盤） */}
                          {selectedRole !== 'TRACK_START' &&
                            (selectedEvent.type === 'F' ? (
                              <div className="mt-3">
                                <div className="grid grid-cols-3 gap-2">
                                  {[0, 1, 2].map((i) => (
                                    <button
                                      key={i}
                                      type="button"
                                      disabled={isEventCompleted}
                                      onClick={() => handleOpenScoreKeypad(row, heatRows, i)}
                                      className={`flex h-14 flex-col items-center justify-center rounded-xl border-2 font-mono transition active:scale-95 disabled:opacity-60 ${getAttemptCellColorClass(
                                        attempts[i],
                                        row
                                      )}`}
                                    >
                                      <span className="text-[10px] font-sans font-semibold opacity-70">
                                        第 {i + 1} 次
                                      </span>
                                      <span className="text-base font-black">
                                        {attempts[i] || '—'}
                                      </span>
                                    </button>
                                  ))}
                                </div>
                                {row.record && (
                                  <div className="mt-1.5 text-right text-xs font-extrabold text-teal-800">
                                    最佳：{row.record}
                                  </div>
                                )}
                              </div>
                            ) : (
                              <div className="mt-3">
                                <button
                                  type="button"
                                  disabled={isEventCompleted}
                                  onClick={() => handleOpenScoreKeypad(row, heatRows)}
                                  className={`flex h-14 w-full items-center justify-between rounded-xl border-2 px-4 font-mono text-xl transition active:scale-[0.99] disabled:opacity-60 ${getScoreCellColorClass(
                                    row
                                  )}`}
                                >
                                  <span>
                                    {row.status === 'DQ' ? (
                                      '犯規 (DQ)'
                                    ) : row.record ? (
                                      row.record
                                    ) : (
                                      <span className="text-sm font-normal text-slate-400">
                                        點擊輸入時間（如 12.34）
                                      </span>
                                    )}
                                  </span>
                                  <span className="text-xs font-sans font-bold opacity-60">
                                    點此輸入
                                  </span>
                                </button>
                              </div>
                            ))}
                        </div>
                      );
                    })
                    )}

                    {/* 底部「完成記錄」大按鈕 → 隱藏本組並自動跳轉下一組（徑項起點不顯示，避免提前隱藏導致終點無法錄入） */}
                    {!isEventCompleted && selectedRole !== 'TRACK_START' && (
                      <button
                        type="button"
                        onClick={() => handleCompleteHeatMobile(heatNum, heatRows, !heatDone)}
                        className={`mt-2 flex w-full items-center justify-center gap-2 rounded-2xl py-3.5 text-base font-extrabold shadow-md active:scale-[0.99] ${
                          heatDone
                            ? 'bg-slate-200 text-slate-700'
                            : 'bg-teal-600 text-white active:bg-teal-700'
                        }`}
                      >
                        <Check className="h-5 w-5" />
                        {heatDone
                          ? `取消第 ${heatNum} 組完成狀態`
                          : `完成第 ${heatNum} 組記錄（隱藏並跳至下一組）`}
                      </button>
                    )}
                  </div>
                );
              })()
            )}
          </div>
        )}
      </div>

      {/* 請先點名提示彈窗 */}
      {rollCallPromptHeat !== null && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setRollCallPromptHeat(null)}
        >
          <div
            className="w-full max-w-sm rounded-3xl bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 text-amber-600">
              <AlertTriangle className="h-6 w-6" />
              <h3 className="text-lg font-extrabold text-slate-900">請先點名！</h3>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              輸入第 {rollCallPromptHeat} 組賽事成績前，請先完成點名（缺席同學會自動灰階，稍後仍可改回出席）。
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = heats.find(([h]) => h === rollCallPromptHeat);
                  if (target) handleMarkHeatAllPresent(target[0], target[1]);
                  setRollCallPromptHeat(null);
                }}
                className="flex-1 rounded-xl bg-teal-600 py-2.5 text-sm font-extrabold text-white"
              >
                一鍵全組報到
              </button>
              <button
                type="button"
                onClick={() => setRollCallPromptHeat(null)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700"
              >
                手動點名
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 自訂 0-9 / 小數點 / Backspace / 犯規 數字鍵盤 */}
      <ScoreKeypadModal
        open={Boolean(keypadTarget && selectedEvent)}
        title={
          keypadTarget
            ? `${keypadTarget.row.className}${
                keypadTarget.row.classNo ? `(${keypadTarget.row.classNo})` : ''
              } ${keypadTarget.row.cname}`
            : ''
        }
        subtitle={
          selectedEvent
            ? `${selectedEvent.name}${
                keypadTarget?.attemptIdx !== undefined
                  ? ` · 第 ${keypadTarget.attemptIdx + 1} 次試跳/擲`
                  : ` · 第 ${keypadTarget?.row.heatNum} 組 第 ${keypadTarget?.row.laneNo} 道`
              }`
            : ''
        }
        eventType={selectedEvent?.type || 'T'}
        isRelay={Boolean(selectedEvent?.isRelay)}
        initialValue={
          keypadTarget
            ? keypadTarget.attemptIdx !== undefined
              ? keypadTarget.row.attempts?.[keypadTarget.attemptIdx] || ''
              : keypadTarget.row.record || ''
            : ''
        }
        isCurrentlyDq={keypadTarget?.row.status === 'DQ'}
        onConfirmValue={handleKeypadConfirm}
        onMarkDq={handleKeypadMarkDq}
        onClose={() => setKeypadTarget(null)}
      />
    </div>
  );
};
