import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCheck,
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  Flame,
  History,
  Lock,
  RefreshCw,
  Sparkles,
  Unlock,
  UserCheck,
  UserPen,
  UserX,
  X,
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
import { downloadTextFile } from '../api.ts';
import {
  advanceHeatsToFinal,
  getBestFieldAttempt,
  recalculateEventResults,
} from '../engine/sportsEngine.ts';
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

interface ResultsPageProps {
  db: SportsDatabase;
  isAdmin?: boolean;
  operatorName: string;
  selectedRole: ResultRole | null;
  onSelectRole: (role: ResultRole | null) => void;
  onChangeOperatorName: (name: string) => void;
  onUpdateDb: (updater: (prev: SportsDatabase) => SportsDatabase) => void;
  onSaveEventResults: (eventCode: string, nextEventRows: LaneResult[]) => void;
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
  onActiveEventChange?: (eventCode: string | null) => void;
  onLoadAuditLogs?: () => void;
  onNotify: (msg: string) => void;
}

function formatFullTime(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return `${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(
      d.getHours()
    ).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  } catch {
    return iso;
  }
}

export const ResultsPage: React.FC<ResultsPageProps> = ({
  db,
  isAdmin = false,
  operatorName,
  selectedRole,
  onSelectRole,
  onChangeOperatorName,
  onUpdateDb,
  onSaveEventResults,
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
  onLoadAuditLogs,
  onNotify,
}) => {
  const sortedProgramme = useMemo(
    () => [...db.programme].sort((a, b) => a.eventNum - b.eventNum),
    [db.programme]
  );
  const progOrderMap = useMemo(
    () => new Map(sortedProgramme.map((p) => [p.eventCode, p])),
    [sortedProgramme]
  );

  const roleEvents = useMemo(() => {
    if (!selectedRole) return [];
    return [...db.events]
      .filter((ev) => eventMatchesRole(ev, selectedRole))
      .sort((a, b) => {
        const pa = progOrderMap.get(a.code)?.eventNum ?? 9999;
        const pb = progOrderMap.get(b.code)?.eventNum ?? 9999;
        return pa - pb || a.code.localeCompare(b.code);
      });
  }, [db.events, progOrderMap, selectedRole]);

  const [selectedCode, setSelectedCode] = useState<string>('');
  const [showCompletedHeats, setShowCompletedHeats] = useState(false);
  const [finishInputMode, setFinishInputMode] = useState<'rank' | 'manual'>('rank');
  const [showAuditModal, setShowAuditModal] = useState(false);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditTeacherFilter, setAuditTeacherFilter] = useState('ALL');
  const [auditEventOnly, setAuditEventOnly] = useState(false);

  // 自訂數字鍵盤目標狀態
  const [keypadTarget, setKeypadTarget] = useState<{
    row: LaneResult;
    attemptIdx?: number; // 田賽時為 0/1/2，徑賽為 undefined
  } | null>(null);

  // 點名提示彈窗（田賽開始錄入前若尚未點名）
  const [rollCallPromptHeat, setRollCallPromptHeat] = useState<number | null>(null);

  // 切換角色時自動選中該角色第一個項目；司令台／觀測員時刷新全場數據
  useEffect(() => {
    if (!selectedRole) {
      onActiveEventChange?.(null);
      return;
    }
    if (
      selectedRole === 'COMMAND' ||
      selectedRole === 'OBSERVER' ||
      selectedRole === 'AWARDS' ||
      selectedRole === 'RAINY_PRINCE'
    ) {
      onActiveEventChange?.(null);
      onRefreshAllLanes?.();
      return;
    }
    if (!roleEvents.some((e) => e.code === selectedCode)) {
      setSelectedCode(roleEvents[0]?.code || '');
    }
  }, [selectedRole, roleEvents, selectedCode, onActiveEventChange, onRefreshAllLanes]);

  useEffect(() => {
    if (
      selectedRole &&
      selectedRole !== 'COMMAND' &&
      selectedRole !== 'OBSERVER' &&
      selectedRole !== 'AWARDS' &&
      selectedRole !== 'RAINY_PRINCE' &&
      selectedCode
    ) {
      onActiveEventChange?.(selectedCode);
    } else {
      onActiveEventChange?.(null);
    }
    return () => {
      onActiveEventChange?.(null);
    };
  }, [selectedCode, selectedRole, onActiveEventChange]);

  useEffect(() => {
    if (showAuditModal) {
      onLoadAuditLogs?.();
    }
  }, [showAuditModal, onLoadAuditLogs]);

  const selectedEvent = useMemo(
    () => db.events.find((e) => e.code === selectedCode) || null,
    [db.events, selectedCode]
  );

  const eventRows = useMemo(
    () =>
      db.laneResults
        .filter((r) => r.eventCode === selectedCode)
        .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo),
    [db.laneResults, selectedCode]
  );

  const heats = useMemo(() => {
    const map = new Map<number, LaneResult[]>();
    for (const r of eventRows) {
      if (!map.has(r.heatNum)) map.set(r.heatNum, []);
      map.get(r.heatNum)!.push(r);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [eventRows]);

  const isEventCompleted = eventRows.some((r) => r.locked);
  const completedHeatsCount = heats.filter(([, rows]) => rows.every((r) => Boolean(r.heatDone))).length;

  const allAuditLogs = db.auditLogs || [];
  const auditTeachers = useMemo(
    () => [...new Set(allAuditLogs.map((l) => l.teacher))].sort(),
    [allAuditLogs]
  );
  const filteredLogs = useMemo(() => {
    const q = auditSearch.trim().toLowerCase();
    return allAuditLogs.filter((l) => {
      if (auditEventOnly && l.eventCode !== selectedCode) return false;
      if (auditTeacherFilter !== 'ALL' && l.teacher !== auditTeacherFilter) return false;
      if (q) {
        const hay = `${l.teacher} ${l.eventName} ${l.targetLabel} ${l.detail}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [allAuditLogs, auditEventOnly, auditSearch, auditTeacherFilter, selectedCode]);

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

  // 檢錄點名：標記報到／缺席／改回出席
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
    onNotify(`第 ${heatNum} 組已全組標記報到 ✓`);
  };

  // 點擊成績方格：檢查點名／缺席警告，然後開啟專屬數字鍵盤
  const handleOpenScoreKeypad = (row: LaneResult, heatRows: LaneResult[], attemptIdx?: number) => {
    if (isEventCompleted || !selectedRole) return;
    const roleMeta = getRoleMeta(selectedRole);

    // 1. 田賽角色（跳遠／擲項）：若本組尚未點名，彈出「請先點名」提示
    if (roleMeta.needsRollCallBeforeEntry && !isHeatRollCallDone(heatRows)) {
      setRollCallPromptHeat(row.heatNum);
      return;
    }

    // 2. 缺席學生：
    const isAbsent = row.status === 'ABS' || row.status === 'DNS';
    if (isAbsent) {
      if (selectedRole === 'TRACK_FINISH') {
        const ok = window.confirm(
          `⚠️ 警告：${row.className}${row.classNo ? `(${row.classNo})` : ''} ${row.cname} 由起點標記為「缺席」。\n\n確定要手動改為出席並錄入成績嗎？`
        );
        if (!ok) return;
        handleMarkPresence(row, 'PRESENT');
      } else {
        const ok = window.confirm(
          `${row.className}${row.classNo ? `(${row.classNo})` : ''} ${row.cname} 目前為「缺席」，是否改回「出席」並錄入成績？`
        );
        if (!ok) return;
        handleMarkPresence(row, 'PRESENT');
      }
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

  // 每組「完成記錄」→ 標記 heatDone=true 並自動隱藏該組
  const handleToggleHeatDone = (heatNum: number, heatRows: LaneResult[], done: boolean) => {
    const ids = heatRows.map((r) => r.id);
    applyRowPatches(ids, (rows) =>
      rows.map((r) => (r.heatNum === heatNum ? { ...r, heatDone: done } : r))
    );
    onNotify(done ? `第 ${heatNum} 組已完成記錄並自動隱藏` : `已重新展開第 ${heatNum} 組`);
  };

  // 完成賽事（原核對鎖定）
  const handleToggleCompleteEvent = () => {
    if (!selectedEvent || eventRows.length === 0) return;
    const nextLocked = !isEventCompleted;
    const ids = eventRows.map((r) => r.id);
    applyRowPatches(ids, (rows) =>
      rows.map((r) => ({ ...r, locked: nextLocked, heatDone: nextLocked ? true : r.heatDone }))
    );
    onNotify(
      nextLocked
        ? `「${selectedEvent.name}」已標記為完成賽事！司令台將同步收到公佈消息。`
        : `已重新開放「${selectedEvent.name}」編輯`
    );
  };

  // 初賽一鍵晉級決賽
  const handlePromoteToFinal = () => {
    if (!selectedEvent || !selectedEvent.linkedFinalCode) return;
    const finalEv = db.events.find((e) => e.code === selectedEvent.linkedFinalCode);
    if (!finalEv) {
      onNotify(`找不到對應決賽項目：${selectedEvent.linkedFinalCode}`);
      return;
    }
    const qualifiers = advanceHeatsToFinal(selectedEvent, finalEv, eventRows, db.config);
    if (qualifiers.length === 0) {
      onNotify('請先錄入初賽有效成績再晉級決賽');
      return;
    }
    if (
      !window.confirm(
        `確定將「${selectedEvent.name}」前 ${qualifiers.length} 名晉級至「${finalEv.name}」並自動分配決賽線道嗎？`
      )
    ) {
      return;
    }
    onSaveEventResults(finalEv.code, qualifiers);
    window.alert(`✅ ${finalEv.code} 已確定！\n\n已將前 ${qualifiers.length} 名選手晉級至「${finalEv.name}」，起點與終點老師將同步收到「(已入決賽名單)」提示。`);
    onNotify(`已成功產生「${finalEv.name}」${qualifiers.length} 名決賽名單！`);
  };

  // 匯出 CSV
  const handleExportCsv = () => {
    if (!selectedEvent) return;
    const headers = ['組別', '線道', '班別', '學號', '姓名', '社別', '成績', '狀態', '總名次', '得分', '備註'];
    const lines = [
      headers.join(','),
      ...eventRows.map((r) =>
        [
          r.heatNum,
          r.laneNo,
          r.className,
          r.classNo || '',
          `"${r.cname}"`,
          r.house,
          `"${r.record || ''}"`,
          r.status,
          r.finalPos || '',
          r.totalScore || 0,
          `"${r.remarks || ''}"`,
        ].join(',')
      ),
    ];
    downloadTextFile(`${selectedEvent.code}_成績.csv`, lines.join('\n'));
  };

  // 更新大會紀錄
  const handleUpdateSchoolRecord = () => {
    if (!selectedEvent) return;
    const bestNew = eventRows
      .filter((r) => r.status === 'OK' && r.isNewRecord)
      .sort((a, b) => (a.finalPos || 99) - (b.finalPos || 99))[0];
    if (!bestNew) return;
    if (
      !window.confirm(
        `確定將「${selectedEvent.name}」大會紀錄更新為 ${bestNew.record}（${bestNew.cname} / ${bestNew.className}）嗎？`
      )
    ) {
      return;
    }
    onUpdateDb((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.code === selectedEvent.code
          ? {
              ...e,
              record: bestNew.record,
              recordHolder: bestNew.cname,
              recordHouseOrClass: bestNew.className,
              recordYear: prev.config.schoolYear,
            }
          : e
      ),
    }));
    onNotify(`已更新「${selectedEvent.name}」大會紀錄為 ${bestNew.record}！`);
  };

  // ================= 畫面 0：尚未選擇角色 → 顯示崗位選單 =================
  if (!selectedRole) {
    return (
      <RoleSelectorView
        operatorName={operatorName}
        isAdmin={isAdmin}
        onSelectRole={(role) => onSelectRole(role)}
      />
    );
  }

  const currentRoleMeta = getRoleMeta(selectedRole);

  return (
    <div className="space-y-4">
      {/* 頂部角色切換與操作者列 */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-teal-200 bg-white px-4 py-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-xl bg-teal-600 px-3 py-1 text-xs font-extrabold text-white">
            目前崗位：{currentRoleMeta.label}
          </span>
          <button
            type="button"
            onClick={() => onSelectRole(null)}
            className="inline-flex items-center gap-1 rounded-xl border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800 hover:bg-teal-100"
          >
            <RefreshCw className="h-3.5 w-3.5" /> 切換崗位角色
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = window.prompt('請輸入操作老師姓名或崗位：', operatorName);
              if (next !== null && next.trim()) {
                onChangeOperatorName(next);
                onNotify(`已切換操作者為：${next.trim()}`);
              }
            }}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-100"
          >
            <UserPen className="h-3.5 w-3.5 text-teal-600" />
            {operatorName || '未填老師姓名'}
          </button>
          <button
            type="button"
            onClick={() => setShowAuditModal(true)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <History className="h-3.5 w-3.5 text-teal-600" /> 審計日誌
          </button>
        </div>
      </div>

      {/* ================= 角色：司令台 ================= */}
      {selectedRole === 'COMMAND' && (
        <CommandDeskView
          db={db}
          operatorName={operatorName}
          liveSyncEnabled={overviewLiveSync}
          onToggleLiveSync={onToggleOverviewLiveSync}
          onToggleHandled={onToggleAnnouncementHandled}
          onRefreshAll={onRefreshAllLanes}
        />
      )}

      {/* ================= 角色：觀測員 ================= */}
      {selectedRole === 'OBSERVER' && (
        <ObserverView
          db={db}
          stationPresence={stationPresence}
          presenceError={presenceError}
          liveSyncEnabled={overviewLiveSync}
          onToggleLiveSync={onToggleOverviewLiveSync}
          onRefreshAll={onRefreshAllLanes}
        />
      )}

      {/* ================= 角色：頒獎 ================= */}
      {selectedRole === 'AWARDS' && (
        <AwardsView
          db={db}
          operatorName={operatorName}
          liveSyncEnabled={overviewLiveSync}
          onToggleLiveSync={onToggleOverviewLiveSync}
          onToggleAwarded={onToggleAwarded}
          onRefreshAll={onRefreshAllLanes}
        />
      )}

      {/* ================= 角色：雨天小王子（僅限管理員） ================= */}
      {isAdmin && selectedRole === 'RAINY_PRINCE' && onToggleRainyActive && onDecideRainyEvent && (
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
      )}

      {/* ================= 角色：徑項 (自動計時) — iPad 相機站 ================= */}
      {selectedRole === 'TRACK_AUTO_TIMING' && onSaveAutoTiming && (
        <AutoTimingView
          db={db}
          operatorName={operatorName}
          onSaveAutoTiming={onSaveAutoTiming}
        />
      )}

      {/* ================= 角色：徑項起點／徑項終點名次／跳遠／擲項 ================= */}
      {selectedRole !== 'COMMAND' &&
        selectedRole !== 'OBSERVER' &&
        selectedRole !== 'AWARDS' &&
        selectedRole !== 'RAINY_PRINCE' &&
        selectedRole !== 'TRACK_AUTO_TIMING' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* 左側項目清單 */}
          <div className="lg:col-span-4 xl:col-span-3">
            <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-xs">
              <div className="mb-2 flex items-center justify-between px-1">
                <span className="text-xs font-extrabold text-slate-700">
                  {currentRoleMeta.label} 項目 ({roleEvents.length})
                </span>
              </div>
              <div className="max-h-[65vh] space-y-1.5 overflow-y-auto pr-0.5">
                {roleEvents.length === 0 ? (
                  <div className="p-4 text-center text-xs text-slate-400">
                    此崗位目前沒有對應的比賽項目
                  </div>
                ) : (
                  roleEvents.map((ev) => {
                    const rows = db.laneResults.filter((r) => r.eventCode === ev.code);
                    const total = rows.length;
                    const done =
                      selectedRole === 'TRACK_START'
                        ? rows.filter(
                            (r) => r.checkedIn || r.status === 'ABS' || r.status === 'DNS' || r.status === 'OK'
                          ).length
                        : rows.filter((r) => r.status !== '').length;
                    const completed = rows.some((r) => r.locked);
                    const prg = progOrderMap.get(ev.code);
                    const active = ev.code === selectedCode;
                    const isTrackRole =
                      selectedRole === 'TRACK_START' || selectedRole === 'TRACK_FINISH';
                    const cancelledByRain = isFinalCancelledByRain(ev, db.events, db.rainyPlan);
                    const hasFinalListReady =
                      isTrackRole &&
                      ev.round === 'FINAL' &&
                      total > 0 &&
                      !completed &&
                      !cancelledByRain;
                    const roundTag = ev.round === 'HEAT' ? '(初)' : '(決)';

                    return (
                      <button
                        key={ev.code}
                        type="button"
                        onClick={() => setSelectedCode(ev.code)}
                        className={`flex w-full flex-col rounded-xl border p-2.5 text-left transition ${
                          cancelledByRain
                            ? 'border-2 border-slate-300 bg-slate-100 text-slate-500'
                            : hasFinalListReady
                              ? active
                                ? 'purple-pulse-card bg-purple-50/80'
                                : 'purple-pulse-card bg-white hover:bg-purple-50/40'
                              : active
                                ? 'border-teal-500 bg-teal-50/70 ring-1 ring-teal-400'
                                : 'border-slate-200 bg-white hover:border-teal-300 hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1">
                          <div className="flex items-center gap-1">
                            <span className="font-mono text-[11px] font-bold text-teal-700">
                              {prg ? `#${prg.eventNum} ${prg.time}` : ev.code}
                            </span>
                            {isTrackRole && (
                              <span
                                className={`rounded px-1.5 py-0.5 text-[10px] font-extrabold ${
                                  ev.round === 'HEAT'
                                    ? 'bg-sky-100 text-sky-800'
                                    : 'bg-purple-100 text-purple-800'
                                }`}
                              >
                                {roundTag}
                              </span>
                            )}
                          </div>
                          {cancelledByRain ? (
                            <span className="text-[10px] font-extrabold text-red-600">
                              (以初賽計時決定名次)
                            </span>
                          ) : completed ? (
                            <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              已完成賽事
                            </span>
                          ) : hasFinalListReady ? (
                            <span className="rounded bg-purple-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              (已入決賽名單)
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 truncate text-sm font-bold text-slate-900">
                          {ev.name}
                        </div>
                        <div className="mt-1 text-[11px] text-slate-500">
                          {selectedRole === 'TRACK_START' ? '點名' : '錄入'}：{done} / {total}
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>

          {/* 右側點名與成績錄入工作區 */}
          <div className="space-y-4 lg:col-span-8 xl:col-span-9">
            {!selectedEvent ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
                請從左側選擇一個比賽項目
              </div>
            ) : (
              <>
                {/* 項目資訊與功能列 */}
                <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-xl font-extrabold text-slate-900">
                          {selectedEvent.name}
                        </h2>
                        {isEventCompleted && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-extrabold text-emerald-800">
                            <Lock className="h-3 w-3" /> 已完成賽事
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
                        <span>
                          大會紀錄：
                          <strong className="text-teal-700">
                            {selectedEvent.record || '無'}
                          </strong>
                          {selectedEvent.recordHolder ? ` (${selectedEvent.recordHolder})` : ''}
                        </span>
                        {selectedEvent.standard && (
                          <span>達標：{selectedEvent.standard}</span>
                        )}
                        <span className="text-slate-400">
                          點擊方格即彈出 0-9 / 小數點 / 犯規 鍵盤（輸入 12 自動補 12.00）
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {completedHeatsCount > 0 && (
                        <button
                          type="button"
                          onClick={() => setShowCompletedHeats((v) => !v)}
                          className={`inline-flex items-center gap-1 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                            showCompletedHeats
                              ? 'border-teal-500 bg-teal-50 text-teal-800'
                              : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {showCompletedHeats ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                          {showCompletedHeats
                            ? `隱藏已完成組別 (${completedHeatsCount})`
                            : `顯示已完成組別 (${completedHeatsCount})`}
                        </button>
                      )}

                      {selectedRole !== 'TRACK_START' && (
                        <>
                          {selectedEvent.round === 'HEAT' && selectedEvent.linkedFinalCode && (
                            <button
                              type="button"
                              onClick={handlePromoteToFinal}
                              className="inline-flex items-center gap-1 rounded-xl bg-amber-400 px-3 py-1.5 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
                            >
                              <ArrowRight className="h-3.5 w-3.5" /> 一鍵晉級決賽
                            </button>
                          )}
                          {isAdmin && eventRows.some((r) => r.isNewRecord && r.status === 'OK') && (
                            <button
                              type="button"
                              onClick={handleUpdateSchoolRecord}
                              className="inline-flex items-center gap-1 rounded-xl bg-amber-300 px-3 py-1.5 text-xs font-black text-black ring-1 ring-amber-500 hover:bg-amber-400"
                            >
                              <Sparkles className="h-3.5 w-3.5" /> 更新大會紀錄
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={handleToggleCompleteEvent}
                            className={`inline-flex items-center gap-1 rounded-xl px-3.5 py-1.5 text-xs font-extrabold transition ${
                              isEventCompleted
                                ? 'bg-slate-200 text-slate-800 hover:bg-slate-300'
                                : 'bg-teal-600 text-white hover:bg-teal-700'
                            }`}
                          >
                            {isEventCompleted ? (
                              <>
                                <Unlock className="h-3.5 w-3.5" /> 重新開放編輯
                              </>
                            ) : (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" /> 完成賽事
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={handleExportCsv}
                            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Download className="h-3.5 w-3.5" /> CSV
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* 色塊圖例 */}
                  {selectedRole !== 'TRACK_START' && (
                    <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 text-[11px] font-bold text-black">
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3.5 w-5 rounded border border-emerald-500 bg-emerald-200" />
                        已輸入成績
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3.5 w-5 rounded border border-red-500 bg-red-300" />
                        犯規 (DQ)
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <span className="h-3.5 w-5 rounded border border-amber-500 bg-amber-300" />
                        破紀錄
                      </span>
                      <span className="inline-flex items-center gap-1 text-slate-500">
                        <span className="h-3.5 w-5 rounded border border-slate-300 bg-slate-200" />
                        缺席（灰階，點擊可改回出席）
                      </span>
                    </div>
                  )}
                </div>

                {/* 各組（Heat）清單 */}
                {heats.length === 0 ? (
                  <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
                    此項目尚未產生分組線道，請先到「賽程編道」產生名單。
                  </div>
                ) : (
                  <div className="space-y-4">
                    {heats.map(([heatNum, heatRows]) => {
                      const heatDone = heatRows.every((r) => Boolean(r.heatDone));
                      if (heatDone && !showCompletedHeats) return null;

                      const rollCallDone = isHeatRollCallDone(heatRows);
                      const finishStatus = getHeatFinishStatus(heatRows);

                      return (
                        <div
                          key={heatNum}
                          className={`overflow-hidden rounded-2xl border-2 bg-white shadow-xs ${
                            heatDone ? 'border-slate-300 opacity-85' : 'border-teal-200'
                          }`}
                        >
                          {/* 組別標題列 */}
                          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-teal-50/50 px-4 py-2.5">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="rounded-lg bg-teal-700 px-2.5 py-0.5 text-xs font-extrabold text-white">
                                第 {heatNum} 組 ({heatRows.length} 人)
                              </span>

                              {/* 徑項起點：顯示終點是否已錄入該 Heat */}
                              {selectedRole === 'TRACK_START' && (
                                <span
                                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                                    finishStatus.allRecorded
                                      ? 'bg-emerald-100 text-emerald-800'
                                      : finishStatus.anyRecorded
                                        ? 'bg-amber-100 text-amber-800'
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

                              {/* 田賽：尚未點名提醒 */}
                              {currentRoleMeta.needsRollCallBeforeEntry && !rollCallDone && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-2.5 py-0.5 text-xs font-extrabold text-black">
                                  <AlertTriangle className="h-3.5 w-3.5 text-amber-800" />
                                  請先點名再錄入成績
                                </span>
                              )}

                              {heatDone && (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                                  已完成記錄
                                </span>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-2">
                              {(selectedRole === 'TRACK_START' ||
                                currentRoleMeta.needsRollCallBeforeEntry) &&
                                !isEventCompleted && (
                                  <button
                                    type="button"
                                    onClick={() => handleMarkHeatAllPresent(heatNum, heatRows)}
                                    className="inline-flex items-center gap-1 rounded-xl border border-teal-300 bg-white px-2.5 py-1 text-xs font-bold text-teal-800 hover:bg-teal-50"
                                  >
                                    <CheckCheck className="h-3.5 w-3.5" /> 全組報到
                                  </button>
                                )}

                              {!isEventCompleted && selectedRole !== 'TRACK_START' && (
                                <button
                                  type="button"
                                  onClick={() => handleToggleHeatDone(heatNum, heatRows, !heatDone)}
                                  className={`inline-flex items-center gap-1 rounded-xl px-3 py-1 text-xs font-extrabold transition ${
                                    heatDone
                                      ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                                      : 'bg-teal-600 text-white hover:bg-teal-700'
                                  }`}
                                >
                                  <Check className="h-3.5 w-3.5" />
                                  {heatDone ? '取消完成（保持顯示）' : '完成記錄'}
                                </button>
                              )}
                            </div>
                          </div>

                          {/* 徑項 (終點名次)：一鍵切換「依序點名次捉人」↔「傳統手動輸入」 */}
                          {selectedRole === 'TRACK_FINISH' && (
                            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-4 py-2">
                              <div className="inline-flex gap-1.5 rounded-xl bg-white p-1 ring-1 ring-slate-200">
                                <button
                                  type="button"
                                  onClick={() => setFinishInputMode('rank')}
                                  className={`rounded-lg px-3 py-1 text-xs font-extrabold transition ${
                                    finishInputMode === 'rank'
                                      ? 'bg-teal-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  ⚡ 依序點名次捉人
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setFinishInputMode('manual')}
                                  className={`rounded-lg px-3 py-1 text-xs font-extrabold transition ${
                                    finishInputMode === 'manual'
                                      ? 'bg-teal-600 text-white'
                                      : 'text-slate-600 hover:bg-slate-100'
                                  }`}
                                >
                                  ⌨️ 傳統手動輸入
                                </button>
                              </div>
                              <span className="text-[11px] text-slate-500">
                                支援接收 iPad「徑項 (自動計時)」時間與線道異常警告
                              </span>
                            </div>
                          )}

                          {/* 組別名單與輸入表格（或依序點名次面板） */}
                          {selectedRole === 'TRACK_FINISH' && finishInputMode === 'rank' ? (
                            <div className="p-4">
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
                            </div>
                          ) : (
                            <div className="overflow-x-auto">
                            <table className="w-full text-left text-sm">
                              <thead>
                                <tr className="border-b border-slate-100 bg-slate-50 text-xs text-slate-500">
                                  <th className="px-3 py-2">線道</th>
                                  <th className="px-3 py-2">班別 / 姓名</th>
                                  {(selectedRole === 'TRACK_START' ||
                                    currentRoleMeta.needsRollCallBeforeEntry) && (
                                    <th className="px-3 py-2">檢錄點名</th>
                                  )}
                                  {selectedRole !== 'TRACK_START' &&
                                    (selectedEvent.type === 'F' ? (
                                      <>
                                        <th className="px-2 py-2 text-center">第 1 次</th>
                                        <th className="px-2 py-2 text-center">第 2 次</th>
                                        <th className="px-2 py-2 text-center">第 3 次</th>
                                        <th className="px-2 py-2 text-center">最佳</th>
                                      </>
                                    ) : (
                                      <th className="px-3 py-2">成績（如 12.34）</th>
                                    ))}
                                  {selectedRole !== 'TRACK_START' && (
                                    <>
                                      <th className="px-2 py-2 text-center">名次</th>
                                      <th className="px-2 py-2 text-center">得分</th>
                                    </>
                                  )}
                                </tr>
                              </thead>
                              <tbody>
                                {heatRows.map((row) => {
                                  const isAbsent = row.status === 'ABS' || row.status === 'DNS';
                                  const attempts = row.attempts || ['', '', ''];
                                  return (
                                    <tr
                                      key={row.id}
                                      className={`border-b border-slate-100 transition ${
                                        isAbsent
                                          ? 'bg-slate-100 text-slate-400 grayscale'
                                          : 'bg-white hover:bg-teal-50/20'
                                      }`}
                                    >
                                      <td className="px-3 py-2.5 font-mono font-extrabold text-teal-800">
                                        {row.laneNo}
                                      </td>
                                      <td className="px-3 py-2.5">
                                        <div className="flex items-center gap-2">
                                          <span className="font-bold text-slate-900">
                                            {row.cname}
                                          </span>
                                          <span className="text-xs text-slate-500">
                                            {row.className}
                                            {row.classNo ? `(${row.classNo})` : ''}
                                          </span>
                                          {isAbsent && (
                                            <span className="rounded bg-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                                              缺席
                                            </span>
                                          )}
                                          {row.isNewRecord && row.status === 'OK' && (
                                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-black">
                                              <Flame className="h-3 w-3" /> 破紀錄
                                            </span>
                                          )}
                                        </div>
                                        {row.updatedBy && (
                                          <div className="text-[10px] text-slate-400">
                                            最後更新：{row.updatedBy}
                                          </div>
                                        )}
                                      </td>

                                      {/* 檢錄點名操作欄 */}
                                      {(selectedRole === 'TRACK_START' ||
                                        currentRoleMeta.needsRollCallBeforeEntry) && (
                                        <td className="px-3 py-2.5">
                                          <div className="flex items-center gap-1.5">
                                            <button
                                              type="button"
                                              disabled={isEventCompleted}
                                              onClick={() => handleMarkPresence(row, 'PRESENT')}
                                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                                                row.checkedIn && !isAbsent
                                                  ? 'bg-teal-600 text-white'
                                                  : 'bg-slate-100 text-slate-600 hover:bg-teal-50'
                                              }`}
                                            >
                                              <UserCheck className="h-3.5 w-3.5" />
                                              {isAbsent ? '改回出席' : '報到'}
                                            </button>
                                            <button
                                              type="button"
                                              disabled={isEventCompleted}
                                              onClick={() => handleMarkPresence(row, 'ABS')}
                                              className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-bold transition ${
                                                isAbsent
                                                  ? 'bg-slate-700 text-white'
                                                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                                              }`}
                                            >
                                              <UserX className="h-3.5 w-3.5" /> 缺席
                                            </button>
                                          </div>
                                        </td>
                                      )}

                                      {/* 成績輸入格（點擊彈出自訂數字鍵盤） */}
                                      {selectedRole !== 'TRACK_START' &&
                                        (selectedEvent.type === 'F' ? (
                                          <>
                                            {[0, 1, 2].map((i) => (
                                              <td key={i} className="px-1.5 py-2 text-center">
                                                <button
                                                  type="button"
                                                  disabled={isEventCompleted}
                                                  onClick={() =>
                                                    handleOpenScoreKeypad(row, heatRows, i)
                                                  }
                                                  className={`h-10 w-20 rounded-xl border-2 font-mono text-sm transition active:scale-95 disabled:opacity-60 ${getAttemptCellColorClass(
                                                    attempts[i],
                                                    row
                                                  )}`}
                                                >
                                                  {attempts[i] || (
                                                    <span className="text-xs font-normal text-slate-400">
                                                      如 3.25
                                                    </span>
                                                  )}
                                                </button>
                                              </td>
                                            ))}
                                            <td className="px-2 py-2 text-center">
                                              <span
                                                className={`inline-block rounded-lg border px-2.5 py-1 font-mono text-xs ${getScoreCellColorClass(
                                                  row
                                                )}`}
                                              >
                                                {row.status === 'DQ'
                                                  ? '犯規'
                                                  : row.record || '—'}
                                              </span>
                                            </td>
                                          </>
                                        ) : (
                                          <td className="px-3 py-2">
                                            <button
                                              type="button"
                                              disabled={isEventCompleted}
                                              onClick={() => handleOpenScoreKeypad(row, heatRows)}
                                              className={`h-10 w-36 rounded-xl border-2 px-3 text-left font-mono text-base transition active:scale-95 disabled:opacity-60 ${getScoreCellColorClass(
                                                row
                                              )}`}
                                            >
                                              {row.status === 'DQ' ? (
                                                '犯規 (DQ)'
                                              ) : row.record ? (
                                                row.record
                                              ) : (
                                                <span className="text-xs font-normal text-slate-400">
                                                  如 12.34
                                                </span>
                                              )}
                                            </button>
                                          </td>
                                        ))}

                                      {selectedRole !== 'TRACK_START' && (
                                        <>
                                          <td className="px-2 py-2 text-center font-bold text-slate-800">
                                            {row.finalPos ? `第 ${row.finalPos} 名` : '—'}
                                          </td>
                                          <td className="px-2 py-2 text-center font-mono font-bold text-teal-800">
                                            {row.totalScore || 0}
                                          </td>
                                        </>
                                      )}
                                    </tr>
                                  );
                                })}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {heats.every(([, rows]) => rows.every((r) => Boolean(r.heatDone))) &&
                      !showCompletedHeats && (
                        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-6 text-center">
                          <div className="text-base font-extrabold text-emerald-900">
                            本項目全部組別均已完成記錄 🎉
                          </div>
                          <div className="mt-2 flex justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setShowCompletedHeats(true)}
                              className="rounded-xl border border-emerald-300 bg-white px-4 py-2 text-xs font-bold text-emerald-800 hover:bg-emerald-100"
                            >
                              顯示已完成組別
                            </button>
                            {selectedRole !== 'TRACK_START' && !isEventCompleted && (
                              <button
                                type="button"
                                onClick={handleToggleCompleteEvent}
                                className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-teal-700"
                              >
                                標記「完成賽事」
                              </button>
                            )}
                          </div>
                        </div>
                      )}
                  </div>
                )}
              </>
            )}
          </div>
        </div>
      )}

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
              開始輸入第 {rollCallPromptHeat} 組的賽事成績前，請先為本組學生點名（缺席同學將自動灰階顯示，稍後仍可改回出席）。
            </p>
            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = heats.find(([h]) => h === rollCallPromptHeat);
                  if (target) handleMarkHeatAllPresent(target[0], target[1]);
                  setRollCallPromptHeat(null);
                }}
                className="flex-1 rounded-xl bg-teal-600 py-2.5 text-sm font-extrabold text-white hover:bg-teal-700"
              >
                一鍵全組報到
              </button>
              <button
                type="button"
                onClick={() => setRollCallPromptHeat(null)}
                className="rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-slate-700 hover:bg-slate-50"
              >
                手動逐一點名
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

      {/* 審計日誌彈窗 */}
      {showAuditModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4"
          onClick={() => setShowAuditModal(false)}
        >
          <div
            className="flex max-h-[85vh] w-full max-w-3xl flex-col rounded-3xl bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h3 className="text-lg font-extrabold text-slate-900">成績錄入與點名審計日誌</h3>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="rounded-full bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="搜尋老師、學生或項目..."
                className="flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:border-teal-500 focus:outline-none"
              />
              <select
                value={auditTeacherFilter}
                onChange={(e) => setAuditTeacherFilter(e.target.value)}
                className="rounded-xl border border-slate-200 px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">所有老師</option>
                {auditTeachers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              {selectedCode && (
                <label className="inline-flex items-center gap-1 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={auditEventOnly}
                    onChange={(e) => setAuditEventOnly(e.target.checked)}
                  />
                  只看目前項目
                </label>
              )}
            </div>
            <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
              {filteredLogs.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">尚無符合的日誌記錄</div>
              ) : (
                filteredLogs.map((l) => (
                  <div
                    key={l.id}
                    className="rounded-xl border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] text-slate-400">
                      <span className="font-bold text-teal-800">{l.teacher}</span>
                      <span>{formatFullTime(l.timestamp)}</span>
                    </div>
                    <div className="mt-0.5 text-slate-800">
                      <span className="font-bold">{l.eventName}</span> · {l.targetLabel}：
                      <span>{l.detail}</span>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
