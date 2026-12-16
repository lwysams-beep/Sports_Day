import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Download,
  Flame,
  History,
  Lock,
  Sparkles,
  Unlock,
  UserPen,
  X,
  Zap,
} from 'lucide-react';
import type { LaneResult, ResultStatus, SportsDatabase } from '../types.ts';
import { downloadTextFile } from '../api.ts';
import {
  advanceHeatsToFinal,
  getBestFieldAttempt,
  recalculateEventResults,
  smartFormatPerformance,
} from '../engine/sportsEngine.ts';

interface ResultsPageProps {
  db: SportsDatabase;
  operatorName: string;
  onChangeOperatorName: (name: string) => void;
  onUpdateDb: (updater: (prev: SportsDatabase) => SportsDatabase) => void;
  onSaveEventResults: (eventCode: string, nextEventRows: LaneResult[]) => void;
  onPatchEventRows: (
    eventCode: string,
    changedRows: LaneResult[],
    allLocalEventRows: LaneResult[],
    immediate?: boolean
  ) => void;
  onActiveEventChange?: (eventCode: string | null) => void;
  onLoadAuditLogs?: () => void;
  onNotify: (msg: string) => void;
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return '';
  }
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
  operatorName,
  onChangeOperatorName,
  onUpdateDb,
  onSaveEventResults,
  onPatchEventRows,
  onActiveEventChange,
  onLoadAuditLogs,
  onNotify,
}) => {
  const sortedProgramme = useMemo(
    () => [...db.programme].sort((a, b) => a.eventNum - b.eventNum),
    [db.programme]
  );
  const [selectedCode, setSelectedCode] = useState<string>(
    sortedProgramme[0]?.eventCode || db.events[0]?.code || ''
  );
  const [rapidMode, setRapidMode] = useState(true);
  const [showAuditModal, setShowAuditModal] = useState(false);

  useEffect(() => {
    onActiveEventChange?.(selectedCode || null);
    return () => {
      onActiveEventChange?.(null);
    };
  }, [selectedCode, onActiveEventChange]);

  useEffect(() => {
    if (showAuditModal) {
      onLoadAuditLogs?.();
    }
  }, [showAuditModal, onLoadAuditLogs]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditTeacherFilter, setAuditTeacherFilter] = useState('ALL');
  const [auditEventOnly, setAuditEventOnly] = useState(false);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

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
      if (!q) return true;
      return (
        l.teacher.toLowerCase().includes(q) ||
        l.eventName.toLowerCase().includes(q) ||
        l.targetLabel.toLowerCase().includes(q) ||
        l.detail.toLowerCase().includes(q)
      );
    });
  }, [allAuditLogs, auditEventOnly, selectedCode, auditTeacherFilter, auditSearch]);

  const handleExportAuditCsv = () => {
    const header = '時間,操作老師,操作類型,項目名稱,對象,變更內容';
    const lines = filteredLogs.map(
      (l) =>
        `"${formatFullTime(l.timestamp)}","${l.teacher}","${l.action}","${l.eventName}","${l.targetLabel}","${l.detail}"`
    );
    downloadTextFile(`成績修改審計日誌_${db.config.schoolYear}.csv`, [header, ...lines].join('\n'));
  };

  const eventMap = useMemo(() => new Map(db.events.map((e) => [e.code, e])), [db.events]);
  const activeEvent = eventMap.get(selectedCode);

  const eventRows = useMemo(
    () =>
      db.laneResults
        .filter((r) => r.eventCode === selectedCode)
        .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo),
    [db.laneResults, selectedCode]
  );

  const isEventLocked = eventRows.length > 0 && eventRows.every((r) => r.locked);

  const updateAndRecalculate = (
    rowId: string,
    updater: (r: LaneResult) => LaneResult,
    immediate = false
  ) => {
    if (!activeEvent || isEventLocked) return;
    const targetRows = eventRows.map((r) => (r.id === rowId ? updater(r) : r));
    const scored = recalculateEventResults(activeEvent, targetRows, db.config);
    const changedRow = scored.find((r) => r.id === rowId);
    if (!changedRow) return;
    onPatchEventRows(activeEvent.code, [changedRow], scored, immediate);
  };

  const handleToggleLock = () => {
    if (!activeEvent || eventRows.length === 0) return;
    const nextLocked = !isEventLocked;
    const nextRows = eventRows.map((r) => ({ ...r, locked: nextLocked }));
    onPatchEventRows(activeEvent.code, nextRows, nextRows, true);
    onNotify(nextLocked ? `已鎖定「${activeEvent.name}」成績，防止誤改` : `已解鎖「${activeEvent.name}」，可重新修改`);
  };

  const handleRecordChange = (rowId: string, value: string, immediate = false) => {
    updateAndRecalculate(
      rowId,
      (r) => ({
        ...r,
        record: value,
        status: value.trim() ? 'OK' : '',
      }),
      immediate
    );
  };

  const handleRecordBlurOrEnter = (
    rowId: string,
    currentVal: string,
    rowIndex: number,
    jumpNext: boolean
  ) => {
    if (!activeEvent) return;
    const formatted =
      rapidMode && currentVal.trim()
        ? smartFormatPerformance(currentVal, activeEvent.type)
        : currentVal;
    // 無論是否有格式化，離開輸入框或按 Enter 都立即送出儲存！
    handleRecordChange(rowId, formatted, true);
    if (jumpNext) {
      const nextRow = eventRows[rowIndex + 1];
      if (nextRow) {
        inputRefs.current[`rec_${nextRow.id}`]?.focus();
        inputRefs.current[`rec_${nextRow.id}`]?.select();
      }
    }
  };

  const handleAttemptChange = (
    rowId: string,
    attemptIdx: number,
    value: string,
    immediate = false
  ) => {
    updateAndRecalculate(
      rowId,
      (r) => {
        const nextAttempts = [...(r.attempts || ['', '', ''])];
        nextAttempts[attemptIdx] = value;
        const best = getBestFieldAttempt(nextAttempts);
        return {
          ...r,
          attempts: nextAttempts,
          record: best || (nextAttempts.every((a) => !a.trim()) ? '' : r.record),
          status: best ? 'OK' : r.status,
        };
      },
      immediate
    );
  };

  const handleAttemptBlurOrEnter = (
    rowId: string,
    attemptIdx: number,
    currentVal: string,
    rowIndex: number,
    jumpNext: boolean
  ) => {
    const formatted =
      rapidMode && currentVal.trim() ? smartFormatPerformance(currentVal, 'F') : currentVal;
    handleAttemptChange(rowId, attemptIdx, formatted, true);
    if (jumpNext) {
      if (attemptIdx < 2) {
        inputRefs.current[`att_${rowId}_${attemptIdx + 1}`]?.focus();
      } else {
        const nextRow = eventRows[rowIndex + 1];
        if (nextRow) {
          inputRefs.current[`att_${nextRow.id}_0`]?.focus();
        }
      }
    }
  };

  const handleQuickFieldMark = (rowId: string, mark: 'X' | '-') => {
    const row = eventRows.find((r) => r.id === rowId);
    if (!row || isEventLocked) return;
    const attempts = [...(row.attempts || ['', '', ''])];
    const emptyIdx = attempts.findIndex((a) => !a.trim());
    const targetIdx = emptyIdx === -1 ? 2 : emptyIdx;
    handleAttemptChange(rowId, targetIdx, mark, true);
  };

  const handleStatusToggle = (rowId: string, status: ResultStatus) => {
    updateAndRecalculate(
      rowId,
      (r) => ({
        ...r,
        status: r.status === status ? '' : status,
        record: status === 'ABS' || status === 'DQ' || status === 'DNF' ? '' : r.record,
      }),
      true
    );
  };

  const handleAdvanceFinal = () => {
    if (!activeEvent || !activeEvent.linkedFinalCode) return;
    const finalEv = eventMap.get(activeEvent.linkedFinalCode);
    if (!finalEv) return;
    const finalLanes = advanceHeatsToFinal(activeEvent, finalEv, eventRows, db.config);
    if (finalLanes.length === 0) {
      onNotify('請先錄入初賽有效成績後再晉級決賽');
      return;
    }
    onSaveEventResults(finalEv.code, finalLanes);
    setSelectedCode(finalEv.code);
    onNotify(`已成功將前 ${finalLanes.length} 名晉級至「${finalEv.name}」！`);
  };

  const handleAdoptNewRecord = (row: LaneResult) => {
    if (!activeEvent) return;
    if (
      !window.confirm(
        `確認將 ${row.cname} (${row.className}) 的新成績「${row.record}」更新為「${activeEvent.name}」的正式大會紀錄？`
      )
    ) {
      return;
    }
    const shortYear = db.config.schoolYear.replace(/20/g, '');
    onUpdateDb((prev) => ({
      ...prev,
      events: prev.events.map((e) =>
        e.code === activeEvent.code || e.code === activeEvent.linkedFinalCode
          ? {
              ...e,
              record: row.record,
              recordHolder: row.cname,
              recordHouseOrClass: row.className || row.house,
              recordYear: shortYear,
            }
          : e
      ),
      brokenRecords: [
        ...prev.brokenRecords,
        {
          id: `rec_${Date.now()}`,
          eventCode: activeEvent.code,
          eventName: activeEvent.name,
          grade: activeEvent.grade,
          sex: activeEvent.sex,
          oldRecord: activeEvent.record,
          oldHolder: activeEvent.recordHolder,
          newRecord: row.record,
          newHolder: row.cname,
          className: row.className,
          house: row.house,
          year: db.config.schoolYear,
          brokenAt: new Date().toISOString(),
        },
      ],
    }));
    onNotify(`已更新大會紀錄並寫入破紀錄榮譽榜！`);
  };

  const groupedHeats = useMemo(() => {
    const map = new Map<number, LaneResult[]>();
    for (const r of eventRows) {
      if (!map.has(r.heatNum)) map.set(r.heatNum, []);
      map.get(r.heatNum)!.push(r);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [eventRows]);

  const rowIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    eventRows.forEach((r, idx) => map.set(r.id, idx));
    return map;
  }, [eventRows]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">比賽成績錄入與即時計分</h1>
          <p className="text-sm text-slate-500">
            自動記錄每筆成績的輸入老師與修改前／後歷史，方便隨時核對追查誤填
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = window.prompt('請輸入您的老師姓名或崗位（例：陳老師-終點）：', operatorName);
              if (next !== null && next.trim()) {
                onChangeOperatorName(next);
                onNotify(`目前錄入老師已設為：${next.trim()}`);
              }
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              operatorName
                ? 'border-blue-200 bg-blue-50 text-blue-800 hover:bg-blue-100'
                : 'border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100'
            }`}
          >
            <UserPen className="h-4 w-4" />
            {operatorName ? `錄入老師：${operatorName}` : '⚠️ 請先填寫錄入老師姓名'}
          </button>
          <button
            type="button"
            onClick={() => setShowAuditModal(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <History className="h-4 w-4 text-blue-600" />
            修改紀錄 ({allAuditLogs.length})
          </button>
          <button
            type="button"
            onClick={() => setRapidMode(!rapidMode)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
              rapidMode
                ? 'border-amber-300 bg-amber-50 text-amber-800'
                : 'border-slate-300 bg-white text-slate-600'
            }`}
          >
            <Zap className="h-4 w-4" />
            極速數字：{rapidMode ? '開' : '關'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 左側項目選單 */}
        <div className="rounded-2xl border border-slate-200 bg-white p-3 shadow-sm lg:col-span-4">
          <div className="mb-2 px-2 text-xs font-bold text-slate-500">依賽程順序選擇項目</div>
          <div className="max-h-[620px] space-y-1 overflow-auto">
            {(sortedProgramme.length > 0
              ? sortedProgramme.map((p) => ({ num: p.eventNum, time: p.time, code: p.eventCode }))
              : db.events.map((e, i) => ({ num: i + 1, time: '', code: e.code }))
            ).map((item) => {
              const ev = eventMap.get(item.code);
              if (!ev) return null;
              const rows = db.laneResults.filter((r) => r.eventCode === ev.code);
              const doneCount = rows.filter((r) => r.status !== '').length;
              const isSelected = selectedCode === ev.code;
              const allDone = rows.length > 0 && doneCount === rows.length;
              const locked = rows.length > 0 && rows.every((r) => r.locked);
              return (
                <button
                  key={item.code + item.num}
                  onClick={() => setSelectedCode(ev.code)}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-xs transition ${
                    isSelected
                      ? 'bg-blue-600 text-white shadow-sm'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="min-w-0 flex-1 pr-2">
                    <div className="flex items-center gap-1 truncate font-semibold">
                      {locked && <Lock className="h-3 w-3 shrink-0" />}
                      <span className="truncate">
                        #{item.num} {ev.name}
                      </span>
                    </div>
                    <div className={`text-[11px] ${isSelected ? 'text-blue-100' : 'text-slate-400'}`}>
                      {item.time && `${item.time} · `}
                      {ev.type === 'T' ? '徑賽' : '田賽'} ·{' '}
                      {ev.round === 'HEAT' ? '初賽' : ev.round === 'FINAL' ? '決賽' : '直接決賽'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {allDone && (
                      <CheckCircle2
                        className={`h-4 w-4 ${isSelected ? 'text-emerald-200' : 'text-emerald-600'}`}
                      />
                    )}
                    <span
                      className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                        isSelected ? 'bg-blue-500 text-white' : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      {doneCount}/{rows.length}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* 右側成績錄入主區域 */}
        <div className="space-y-4 lg:col-span-8">
          {activeEvent ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-bold text-slate-900">{activeEvent.name}</h2>
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        activeEvent.type === 'T'
                          ? 'bg-indigo-100 text-indigo-700'
                          : 'bg-emerald-100 text-emerald-700'
                      }`}
                    >
                      {activeEvent.type === 'T' ? '徑賽（秒數越小越快）' : '田賽（米數越大越佳）'}
                    </span>
                    {activeEvent.doublePoints && (
                      <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800">
                        雙倍計分
                      </span>
                    )}
                    {isEventLocked && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2.5 py-0.5 text-xs font-bold text-white">
                        <Lock className="h-3 w-3" /> 已鎖定
                      </span>
                    )}
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-4 text-xs text-slate-500">
                    <span className="inline-flex items-center gap-1 font-semibold text-amber-700">
                      <Award className="h-3.5 w-3.5" />
                      大會紀錄：{activeEvent.record || '暫無'}
                      {activeEvent.recordHolder && ` (${activeEvent.recordHolder})`}
                    </span>
                    {activeEvent.standard && <span>達標標準：{activeEvent.standard}</span>}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  {eventRows.length > 0 && (
                    <button
                      type="button"
                      onClick={handleToggleLock}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                        isEventLocked
                          ? 'border-slate-800 bg-slate-800 text-white hover:bg-slate-700'
                          : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isEventLocked ? (
                        <>
                          <Unlock className="h-3.5 w-3.5" /> 解鎖修改
                        </>
                      ) : (
                        <>
                          <Lock className="h-3.5 w-3.5" /> 核對鎖定
                        </>
                      )}
                    </button>
                  )}
                  {activeEvent.round === 'HEAT' && activeEvent.linkedFinalCode && (
                    <button
                      onClick={handleAdvanceFinal}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-emerald-700"
                    >
                      一鍵晉級「{activeEvent.linkedFinalCode}」 <ArrowRight className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>

              {rapidMode && !isEventLocked && (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/70 px-3.5 py-2 text-xs text-amber-900">
                  <strong>極速輸入提示：</strong>
                  {activeEvent.type === 'T'
                    ? '直接輸入純數字按 Enter 即可自動補小數點並跳下一線道（例：輸入 1452 → 14.52、輸入 10437 → 01:04.37）。'
                    : '直接輸入純數字按 Enter 自動轉米數並跳下一試跳（例：325 → 3.25、2607 → 26.07）；可點「X / -」快速標記犯規或免跳。'}
                </div>
              )}

              {groupedHeats.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-400">
                  此項目尚未有參賽線道名單，請先至「賽程與分組」完成分組編道或由初賽晉級。
                </div>
              ) : (
                <div className="space-y-5">
                  {groupedHeats.map(([heatNum, rows]) => (
                    <div key={heatNum} className="overflow-x-auto rounded-xl border border-slate-200">
                      <div className="bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700">
                        {activeEvent.type === 'F' ? '田賽成績登記表' : `第 ${heatNum} 組`}
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500">
                          <tr>
                            <th className="px-2.5 py-2">{activeEvent.type === 'F' ? '次序' : '線道'}</th>
                            <th className="px-2.5 py-2">班別 / 姓名</th>
                            {activeEvent.type === 'F' && (
                              <>
                                <th className="px-1.5 py-2 text-center">第1次</th>
                                <th className="px-1.5 py-2 text-center">第2次</th>
                                <th className="px-1.5 py-2 text-center">第3次</th>
                                <th className="px-1 py-2 text-center">快鍵</th>
                              </>
                            )}
                            <th className="px-2.5 py-2">
                              {activeEvent.type === 'F' ? '最佳成績' : '時間成績'}
                            </th>
                            <th className="px-2 py-2 text-center">狀態</th>
                            <th className="px-2 py-2 text-center">總名次</th>
                            <th className="px-2 py-2 text-right">得分</th>
                            <th className="px-2.5 py-2">紀錄 / 備註</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rows.map((r) => {
                            const rIdx = rowIndexMap.get(r.id) ?? 0;
                            return (
                              <tr
                                key={r.id}
                                className={
                                  r.isNewRecord
                                    ? 'bg-amber-50/70'
                                    : r.status === 'ABS' || r.status === 'DQ'
                                      ? 'bg-slate-50 text-slate-400'
                                      : 'hover:bg-slate-50/80'
                                }
                              >
                                <td className="px-2.5 py-2 font-mono font-bold text-blue-700">
                                  {r.laneNo}
                                </td>
                                <td className="px-2.5 py-2">
                                  <div className="font-semibold text-slate-900">
                                    <span className="mr-1.5 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-600">
                                      {r.className}
                                    </span>
                                    {r.cname}
                                  </div>
                                  <div className="text-[11px] text-slate-400">{r.athleteNo}</div>
                                </td>
                                {activeEvent.type === 'F' && (
                                  <>
                                    {[0, 1, 2].map((aIdx) => (
                                      <td key={aIdx} className="px-1 py-2 text-center">
                                        <input
                                          ref={(el) => {
                                            inputRefs.current[`att_${r.id}_${aIdx}`] = el;
                                          }}
                                          disabled={isEventLocked}
                                          placeholder="-"
                                          value={r.attempts?.[aIdx] || ''}
                                          onChange={(e) =>
                                            handleAttemptChange(r.id, aIdx, e.target.value)
                                          }
                                          onBlur={(e) =>
                                            handleAttemptBlurOrEnter(
                                              r.id,
                                              aIdx,
                                              e.target.value,
                                              rIdx,
                                              false
                                            )
                                          }
                                          onKeyDown={(e) => {
                                            if (e.key === 'Enter') {
                                              e.preventDefault();
                                              handleAttemptBlurOrEnter(
                                                r.id,
                                                aIdx,
                                                e.currentTarget.value,
                                                rIdx,
                                                true
                                              );
                                            }
                                          }}
                                          className="w-14 rounded border border-slate-300 px-1.5 py-1 text-center font-mono text-xs focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
                                        />
                                      </td>
                                    ))}
                                    <td className="px-1 py-2 text-center">
                                      <div className="inline-flex gap-1">
                                        <button
                                          type="button"
                                          disabled={isEventLocked}
                                          onClick={() => handleQuickFieldMark(r.id, 'X')}
                                          title="填入犯規 X"
                                          className="rounded bg-rose-100 px-1.5 py-0.5 text-[10px] font-bold text-rose-700 hover:bg-rose-200 disabled:opacity-40"
                                        >
                                          X
                                        </button>
                                        <button
                                          type="button"
                                          disabled={isEventLocked}
                                          onClick={() => handleQuickFieldMark(r.id, '-')}
                                          title="填入免跳 -"
                                          className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-600 hover:bg-slate-200 disabled:opacity-40"
                                        >
                                          -
                                        </button>
                                      </div>
                                    </td>
                                  </>
                                )}
                                <td className="px-2.5 py-2">
                                  <input
                                    ref={(el) => {
                                      inputRefs.current[`rec_${r.id}`] = el;
                                    }}
                                    disabled={isEventLocked}
                                    placeholder={activeEvent.type === 'T' ? '如 1452' : '如 3.25m'}
                                    value={r.record}
                                    onChange={(e) => handleRecordChange(r.id, e.target.value)}
                                    onBlur={(e) =>
                                      handleRecordBlurOrEnter(r.id, e.target.value, rIdx, false)
                                    }
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter') {
                                        e.preventDefault();
                                        handleRecordBlurOrEnter(
                                          r.id,
                                          e.currentTarget.value,
                                          rIdx,
                                          true
                                        );
                                      }
                                    }}
                                    className="w-24 rounded-lg border border-slate-300 px-2 py-1 font-mono text-xs font-bold text-slate-900 focus:border-blue-500 focus:outline-none disabled:bg-slate-100"
                                  />
                                </td>
                                <td className="px-2 py-2 text-center">
                                  <div className="inline-flex gap-1">
                                    {(['ABS', 'DQ', 'DNF'] as const).map((st) => (
                                      <button
                                        key={st}
                                        type="button"
                                        disabled={isEventLocked}
                                        onClick={() => handleStatusToggle(r.id, st)}
                                        className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition disabled:opacity-40 ${
                                          r.status === st
                                            ? 'bg-red-600 text-white'
                                            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
                                        }`}
                                      >
                                        {st}
                                      </button>
                                    ))}
                                  </div>
                                </td>
                                <td className="px-2 py-2 text-center">
                                  {r.finalPos ? (
                                    <span
                                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-bold ${
                                        r.finalPos === 1
                                          ? 'bg-amber-400 text-amber-950'
                                          : r.finalPos === 2
                                            ? 'bg-slate-300 text-slate-800'
                                            : r.finalPos === 3
                                              ? 'bg-orange-300 text-orange-950'
                                              : 'bg-slate-100 text-slate-600'
                                      }`}
                                    >
                                      {r.finalPos}
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="px-2 py-2 text-right font-mono font-bold text-emerald-700">
                                  {r.totalScore > 0
                                    ? `+${r.totalScore}`
                                    : r.totalScore < 0
                                      ? r.totalScore
                                      : '0'}
                                </td>
                                <td className="px-2.5 py-2">
                                  <div className="flex flex-wrap items-center gap-1">
                                    {r.isNewRecord && (
                                      <>
                                        <span className="inline-flex items-center gap-0.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                          <Flame className="h-3 w-3" /> 破紀錄
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => handleAdoptNewRecord(r)}
                                          className="inline-flex items-center gap-0.5 rounded border border-amber-500 bg-white px-1.5 py-0.5 text-[10px] font-semibold text-amber-700 hover:bg-amber-50"
                                        >
                                          <Sparkles className="h-2.5 w-2.5" /> 更新紀錄
                                        </button>
                                      </>
                                    )}
                                    {!r.isNewRecord && r.remarks && (
                                      <span className="text-[11px] text-slate-500">{r.remarks}</span>
                                    )}
                                  </div>
                                  {r.updatedBy && (
                                    <div className="mt-0.5 text-[10px] text-slate-400">
                                      {r.updatedBy}
                                      {r.updatedAt && ` · ${formatShortTime(r.updatedAt)}`}
                                    </div>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center text-slate-400">
              請從左側選擇項目開始錄入成績。
            </div>
          )}
        </div>
      </div>

      {/* 成績修改審計日誌彈窗（追查哪位老師修改了什麼） */}
      {showAuditModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[85vh] w-full max-w-4xl flex-col rounded-2xl bg-white p-6 shadow-2xl">
            <div className="mb-4 flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h3 className="flex items-center gap-2 text-lg font-bold text-slate-900">
                  <History className="h-5 w-5 text-blue-600" />
                  成績錄入與修改審計日誌
                </h3>
                <p className="text-xs text-slate-500">
                  自動追蹤每一次成績輸入、修改前／後數值、缺席標記、檢錄報到與項目鎖定紀錄
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAuditModal(false)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mb-3 flex flex-wrap items-center gap-2">
              <input
                placeholder="搜尋老師、項目、學生姓名或修改內容..."
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                className="min-w-[200px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
              />
              <select
                value={auditTeacherFilter}
                onChange={(e) => setAuditTeacherFilter(e.target.value)}
                className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs"
              >
                <option value="ALL">全部老師 ({auditTeachers.length})</option>
                {auditTeachers.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
              <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={auditEventOnly}
                  onChange={(e) => setAuditEventOnly(e.target.checked)}
                />
                只看目前項目
              </label>
              <button
                type="button"
                onClick={handleExportAuditCsv}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                <Download className="h-3.5 w-3.5" /> 匯出 CSV
              </button>
            </div>

            <div className="flex-1 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-slate-600">
                  <tr>
                    <th className="px-3 py-2">時間</th>
                    <th className="px-3 py-2">操作老師</th>
                    <th className="px-3 py-2">比賽項目</th>
                    <th className="px-3 py-2">學生 / 對象</th>
                    <th className="px-3 py-2">變更內容（舊值 → 新值）</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50">
                      <td className="whitespace-nowrap px-3 py-2 font-mono text-[11px] text-slate-500">
                        {formatFullTime(l.timestamp)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2 font-bold text-blue-700">
                        {l.teacher}
                      </td>
                      <td className="px-3 py-2 font-medium text-slate-800">{l.eventName}</td>
                      <td className="px-3 py-2 font-semibold text-slate-900">{l.targetLabel}</td>
                      <td className="px-3 py-2 text-slate-700">{l.detail}</td>
                    </tr>
                  ))}
                  {filteredLogs.length === 0 && (
                    <tr>
                      <td colSpan={5} className="px-4 py-12 text-center text-slate-400">
                        尚無符合條件的成績修改紀錄。
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
