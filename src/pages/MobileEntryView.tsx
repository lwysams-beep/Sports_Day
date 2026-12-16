import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  ChevronRight,
  Cloud,
  Flame,
  Lock,
  Monitor,
  Search,
  UserCheck,
  WifiOff,
} from 'lucide-react';
import type { LaneResult, ResultStatus, SportsDatabase } from '../types.ts';
import {
  getBestFieldAttempt,
  recalculateEventResults,
  smartFormatPerformance,
} from '../engine/sportsEngine.ts';

interface MobileEntryViewProps {
  db: SportsDatabase;
  operatorName: string;
  saveState: 'saved' | 'saving' | 'error';
  online: boolean;
  onChangeOperatorName: (name: string) => void;
  onPatchEventRows: (
    eventCode: string,
    changedRows: LaneResult[],
    allLocalEventRows: LaneResult[],
    immediate?: boolean
  ) => void;
  onActiveEventChange: (eventCode: string | null) => void;
  onExitMobileMode: () => void;
  onNotify: (msg: string) => void;
}

export const MobileEntryView: React.FC<MobileEntryViewProps> = ({
  db,
  operatorName,
  saveState,
  online,
  onChangeOperatorName,
  onPatchEventRows,
  onActiveEventChange,
  onExitMobileMode,
  onNotify,
}) => {
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'T' | 'F' | 'FINAL' | 'RELAY'>('ALL');
  const [heatFilter, setHeatFilter] = useState<number>(0); // 0 = 全部組別

  // 本地輸入草稿：確保打字中絕對不會被遠端更新覆蓋游標或清空
  const [draftRecords, setDraftRecords] = useState<Record<string, string>>({});
  const [draftAttempts, setDraftAttempts] = useState<Record<string, string[]>>({});

  useEffect(() => {
    onActiveEventChange(selectedCode);
    setHeatFilter(0);
    setDraftRecords({});
    setDraftAttempts({});
    return () => {
      onActiveEventChange(null);
    };
  }, [selectedCode, onActiveEventChange]);

  const progMap = useMemo(
    () => new Map(db.programme.map((p) => [p.eventCode, p])),
    [db.programme]
  );

  // 計算每個項目的錄入進度（只基於已載入的 laneResults）
  const eventStats = useMemo(() => {
    const map = new Map<string, { total: number; done: number; locked: boolean }>();
    for (const r of db.laneResults) {
      let cur = map.get(r.eventCode);
      if (!cur) {
        cur = { total: 0, done: 0, locked: false };
        map.set(r.eventCode, cur);
      }
      cur.total += 1;
      if (r.status !== '') cur.done += 1;
      if (r.locked) cur.locked = true;
    }
    return map;
  }, [db.laneResults]);

  const filteredEvents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.events]
      .filter((ev) => {
        if (typeFilter === 'T' && ev.type !== 'T') return false;
        if (typeFilter === 'F' && ev.type !== 'F') return false;
        if (typeFilter === 'FINAL' && ev.round === 'HEAT') return false;
        if (typeFilter === 'RELAY' && !ev.isRelay) return false;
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
  }, [db.events, progMap, search, typeFilter]);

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

  const heatNums = useMemo(() => {
    const s = new Set(eventRows.map((r) => r.heatNum));
    return [...s].sort((a, b) => a - b);
  }, [eventRows]);

  const visibleRows = useMemo(() => {
    if (heatFilter === 0) return eventRows;
    return eventRows.filter((r) => r.heatNum === heatFilter);
  }, [eventRows, heatFilter]);

  const isLocked = eventRows.some((r) => r.locked);

  const commitRowUpdate = (
    rowId: string,
    patch: Partial<LaneResult>,
    immediate = false
  ) => {
    if (!selectedEvent || isLocked) return;
    const rawUpdated = eventRows.map((r) => (r.id === rowId ? { ...r, ...patch } : r));
    const recalculated = recalculateEventResults(selectedEvent, rawUpdated, db.config);
    const changed = recalculated.filter((r) => r.id === rowId);
    onPatchEventRows(selectedEvent.code, changed, recalculated, immediate);
  };

  const handleTrackInputChange = (row: LaneResult, value: string) => {
    setDraftRecords((prev) => ({ ...prev, [row.id]: value }));
    commitRowUpdate(
      row.id,
      {
        record: value,
        status: value.trim() ? 'OK' : '',
      },
      false
    );
  };

  const handleTrackInputBlur = (row: LaneResult) => {
    const current = draftRecords[row.id] ?? row.record ?? '';
    const formatted = smartFormatPerformance(current, 'T');
    setDraftRecords((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    if (formatted !== current) {
      commitRowUpdate(
        row.id,
        {
          record: formatted,
          status: formatted.trim() ? 'OK' : '',
        },
        true
      );
    }
  };

  const handleFieldAttemptChange = (row: LaneResult, idx: number, value: string) => {
    const base = draftAttempts[row.id] ?? row.attempts ?? ['', '', ''];
    const nextAttempts = [base[0] || '', base[1] || '', base[2] || ''];
    nextAttempts[idx] = value;
    setDraftAttempts((prev) => ({ ...prev, [row.id]: nextAttempts }));
    const best = getBestFieldAttempt(nextAttempts);
    commitRowUpdate(
      row.id,
      {
        attempts: nextAttempts,
        record: best,
        status: best ? 'OK' : row.status === 'OK' ? '' : row.status,
      },
      false
    );
  };

  const handleFieldAttemptBlur = (row: LaneResult, idx: number) => {
    const base = draftAttempts[row.id] ?? row.attempts ?? ['', '', ''];
    const nextAttempts = [base[0] || '', base[1] || '', base[2] || ''];
    const formatted = smartFormatPerformance(nextAttempts[idx], 'F');
    nextAttempts[idx] = formatted;
    setDraftAttempts((prev) => {
      const copy = { ...prev };
      delete copy[row.id];
      return copy;
    });
    const best = getBestFieldAttempt(nextAttempts);
    commitRowUpdate(
      row.id,
      {
        attempts: nextAttempts,
        record: best,
        status: best ? 'OK' : row.status === 'OK' ? '' : row.status,
      },
      true
    );
  };

  const handleToggleStatus = (row: LaneResult, status: ResultStatus) => {
    const nextStatus: ResultStatus = row.status === status ? '' : status;
    setDraftRecords((prev) => {
      const next = { ...prev };
      delete next[row.id];
      return next;
    });
    commitRowUpdate(
      row.id,
      {
        status: nextStatus,
        ...(nextStatus === 'ABS' || nextStatus === 'DQ' || nextStatus === 'DNF'
          ? { record: '' }
          : {}),
      },
      true
    );
  };

  const handleToggleCheckedIn = (row: LaneResult) => {
    commitRowUpdate(row.id, { checkedIn: !row.checkedIn }, true);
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
          ) : (
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">手機極速錄入模式</div>
              <div className="truncate text-[11px] text-teal-100">
                {db.config.schoolName} · 單項目精準同步
              </div>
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
              className="max-w-[110px] truncate rounded-lg bg-white/15 px-2.5 py-1.5 text-xs font-semibold"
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
          </div>
        </div>

        {/* 連線與儲存狀態列 */}
        <div className="mx-auto mt-2 flex max-w-xl items-center justify-between text-[11px] text-teal-50">
          <span className="inline-flex items-center gap-1">
            {online ? (
              <>
                <Cloud className="h-3.5 w-3.5 text-emerald-200" />
                {selectedEvent ? '僅同步此項目（不干擾其他老師）' : '已連線雲端（按需載入省流量）'}
              </>
            ) : (
              <>
                <WifiOff className="h-3.5 w-3.5 text-amber-200" /> 離線暫存中（恢復訊號自動同步）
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
        {!selectedEvent ? (
          /* ================= 畫面 A：選擇比賽項目 ================= */
          <div className="space-y-3">
            <div className="rounded-2xl bg-white p-3 shadow-xs">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="搜尋項目（例如：60、100、跳遠、擲、接力）"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="mt-2.5 flex gap-1.5 overflow-x-auto pb-0.5">
                {(
                  [
                    ['ALL', '全部'],
                    ['T', '徑賽'],
                    ['F', '田賽'],
                    ['FINAL', '決賽'],
                    ['RELAY', '接力'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTypeFilter(key)}
                    className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                      typeFilter === key
                        ? 'bg-teal-600 text-white shadow-xs'
                        : 'bg-slate-100 text-slate-600 active:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              {filteredEvents.map((ev) => {
                const stat = eventStats.get(ev.code) || { total: 0, done: 0, locked: false };
                const prg = progMap.get(ev.code);
                const pct = stat.total > 0 ? Math.round((stat.done / stat.total) * 100) : 0;
                return (
                  <button
                    key={ev.code}
                    type="button"
                    onClick={() => setSelectedCode(ev.code)}
                    className="flex w-full items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left shadow-xs active:scale-[0.99] active:border-teal-500"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {prg && (
                          <span className="rounded-md bg-teal-50 px-1.5 py-0.5 font-mono text-[11px] font-bold text-teal-700">
                            #{prg.eventNum} {prg.time}
                          </span>
                        )}
                        <span
                          className={`rounded-md px-1.5 py-0.5 text-[11px] font-bold ${
                            ev.type === 'T'
                              ? 'bg-sky-50 text-sky-700'
                              : 'bg-amber-50 text-amber-700'
                          }`}
                        >
                          {ev.type === 'T' ? '徑賽' : '田賽'}
                        </span>
                        {stat.locked && (
                          <span className="inline-flex items-center gap-0.5 rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-bold text-slate-600">
                            <Lock className="h-3 w-3" /> 已鎖定
                          </span>
                        )}
                      </div>
                      <div className="mt-1 truncate text-base font-extrabold text-slate-900">
                        {ev.name}
                      </div>
                      <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                        <span>
                          已錄入 <strong className="text-teal-700">{stat.done}</strong> / {stat.total} 人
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
          /* ================= 畫面 B：單項目手機錄入卡片 ================= */
          <div className="space-y-3">
            <div className="rounded-2xl border border-teal-200 bg-white p-3.5 shadow-xs">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-900">{selectedEvent.name}</h2>
                  <div className="mt-0.5 text-xs text-slate-500">
                    {selectedEvent.type === 'T'
                      ? '徑賽：可直接輸入數字（如 1452 → 14.52）'
                      : '田賽：輸入 3 次試跳/擲（如 325 → 3.25m），自動取最佳'}
                  </div>
                  {selectedEvent.record && (
                    <div className="mt-1 text-xs font-semibold text-teal-700">
                      大會紀錄：{selectedEvent.record}（{selectedEvent.recordHolder || '—'}）
                    </div>
                  )}
                </div>
                {isLocked && (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-700">
                    <Lock className="h-3.5 w-3.5" /> 已鎖定
                  </span>
                )}
              </div>

              {heatNums.length > 1 && (
                <div className="mt-3 flex gap-1.5 overflow-x-auto pb-0.5">
                  <button
                    type="button"
                    onClick={() => setHeatFilter(0)}
                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                      heatFilter === 0
                        ? 'bg-teal-600 text-white'
                        : 'bg-slate-100 text-slate-600'
                    }`}
                  >
                    全部組別 ({eventRows.length})
                  </button>
                  {heatNums.map((h) => (
                    <button
                      key={h}
                      type="button"
                      onClick={() => setHeatFilter(h)}
                      className={`shrink-0 rounded-full px-3 py-1 text-xs font-bold ${
                        heatFilter === h
                          ? 'bg-teal-600 text-white'
                          : 'bg-slate-100 text-slate-600'
                      }`}
                    >
                      第 {h} 組
                    </button>
                  ))}
                </div>
              )}
            </div>

            {visibleRows.length === 0 ? (
              <div className="rounded-2xl bg-white p-8 text-center text-sm text-slate-500 shadow-xs">
                此項目尚未產生分組線道，請先於電腦版「賽程編道」產生名單。
              </div>
            ) : (
              <div className="space-y-2.5">
                {visibleRows.map((row) => {
                  const recVal = draftRecords[row.id] ?? row.record ?? '';
                  const attemptsVal = draftAttempts[row.id] ?? row.attempts ?? ['', '', ''];
                  return (
                    <div
                      key={row.id}
                      className={`rounded-2xl border bg-white p-3.5 shadow-xs ${
                        row.isNewRecord
                          ? 'border-amber-400 ring-1 ring-amber-300'
                          : row.status === 'OK'
                            ? 'border-teal-300'
                            : row.status === 'ABS' || row.status === 'DQ'
                              ? 'border-rose-200 bg-rose-50/30'
                              : 'border-slate-200'
                      }`}
                    >
                      {/* 學生基本資料列 */}
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <span className="inline-flex h-8 min-w-[2.25rem] items-center justify-center rounded-xl bg-teal-600 px-2 font-mono text-sm font-black text-white">
                            {heatNums.length > 1 ? `H${row.heatNum}-` : ''}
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
                              {row.house ? ` · ${row.house}社` : ''}
                              {row.updatedBy ? ` · 錄入：${row.updatedBy}` : ''}
                            </div>
                          </div>
                        </div>

                        <div className="text-right">
                          {row.finalPos && (
                            <div className="rounded-lg bg-teal-50 px-2 py-0.5 text-xs font-black text-teal-800">
                              總第 {row.finalPos} 名
                            </div>
                          )}
                          {row.isNewRecord && (
                            <div className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-extrabold text-amber-600">
                              <Flame className="h-3 w-3" /> 破紀錄
                            </div>
                          )}
                        </div>
                      </div>

                      {/* 成績輸入區 */}
                      {selectedEvent.type === 'T' ? (
                        <div className="mt-3 flex items-center gap-2">
                          <input
                            type="text"
                            inputMode="decimal"
                            disabled={isLocked}
                            placeholder="輸入時間（如 1452）"
                            value={recVal}
                            onChange={(e) => handleTrackInputChange(row, e.target.value)}
                            onBlur={() => handleTrackInputBlur(row)}
                            className="w-full rounded-xl border-2 border-slate-200 bg-slate-50 px-3.5 py-2.5 font-mono text-lg font-bold text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none disabled:opacity-60"
                          />
                        </div>
                      ) : (
                        <div className="mt-3">
                          <div className="grid grid-cols-3 gap-2">
                            {[0, 1, 2].map((i) => (
                              <div key={i}>
                                <label className="mb-0.5 block text-[11px] font-semibold text-slate-500">
                                  第 {i + 1} 次
                                </label>
                                <input
                                  type="text"
                                  inputMode="decimal"
                                  disabled={isLocked}
                                  placeholder="325"
                                  value={attemptsVal[i] || ''}
                                  onChange={(e) => handleFieldAttemptChange(row, i, e.target.value)}
                                  onBlur={() => handleFieldAttemptBlur(row, i)}
                                  className="w-full rounded-xl border-2 border-slate-200 bg-slate-50 px-2.5 py-2 text-center font-mono text-base font-bold text-slate-900 focus:border-teal-500 focus:bg-white focus:outline-none disabled:opacity-60"
                                />
                              </div>
                            ))}
                          </div>
                          {row.record && (
                            <div className="mt-1.5 text-right text-xs font-bold text-teal-700">
                              最佳成績：{row.record}
                            </div>
                          )}
                        </div>
                      )}

                      {/* 單手快速狀態按鈕列 */}
                      <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                        <button
                          type="button"
                          disabled={isLocked}
                          onClick={() => handleToggleCheckedIn(row)}
                          className={`inline-flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-bold transition ${
                            row.checkedIn
                              ? 'bg-teal-600 text-white'
                              : 'bg-slate-100 text-slate-600 active:bg-slate-200'
                          }`}
                        >
                          <UserCheck className="h-3.5 w-3.5" /> 報到
                        </button>
                        {(
                          [
                            ['ABS', '缺席'],
                            ['DQ', '犯規'],
                            ['DNF', '未完'],
                          ] as const
                        ).map(([st, label]) => (
                          <button
                            key={st}
                            type="button"
                            disabled={isLocked}
                            onClick={() => handleToggleStatus(row, st)}
                            className={`rounded-xl py-2 text-xs font-bold transition ${
                              row.status === st
                                ? 'bg-rose-600 text-white'
                                : 'bg-slate-100 text-slate-600 active:bg-slate-200'
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
