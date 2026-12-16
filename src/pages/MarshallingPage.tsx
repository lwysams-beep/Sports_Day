import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  UserCheck,
  UserX,
} from 'lucide-react';
import type { LaneResult, SportsDatabase } from '../types.ts';
import { recalculateEventResults } from '../engine/sportsEngine.ts';

interface MarshallingPageProps {
  db: SportsDatabase;
  onPatchEventRows: (
    eventCode: string,
    changedRows: LaneResult[],
    allLocalEventRows: LaneResult[],
    immediate?: boolean
  ) => void;
  onActiveEventChange?: (eventCode: string | null) => void;
  onNotify: (msg: string) => void;
}

export const MarshallingPage: React.FC<MarshallingPageProps> = ({
  db,
  onPatchEventRows,
  onActiveEventChange,
  onNotify,
}) => {
  const eventMap = useMemo(() => new Map(db.events.map((e) => [e.code, e])), [db.events]);
  const programmeList = useMemo(
    () =>
      [...db.programme]
        .sort((a, b) => a.eventNum - b.eventNum)
        .filter((p) => eventMap.has(p.eventCode)),
    [db.programme, eventMap]
  );

  const [selectedCode, setSelectedCode] = useState<string>(
    programmeList[0]?.eventCode || db.events[0]?.code || ''
  );
  const [activeHeat, setActiveHeat] = useState<number>(1);

  useEffect(() => {
    onActiveEventChange?.(selectedCode || null);
    return () => {
      onActiveEventChange?.(null);
    };
  }, [selectedCode, onActiveEventChange]);

  const currentIndex = programmeList.findIndex((p) => p.eventCode === selectedCode);
  const activeEvent = eventMap.get(selectedCode);

  const eventRows = useMemo(
    () =>
      db.laneResults
        .filter((r) => r.eventCode === selectedCode)
        .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo),
    [db.laneResults, selectedCode]
  );

  const heatNums = useMemo(
    () => [...new Set(eventRows.map((r) => r.heatNum))].sort((a, b) => a - b),
    [eventRows]
  );

  const effectiveHeat = heatNums.includes(activeHeat) ? activeHeat : heatNums[0] || 1;
  const currentHeatRows = useMemo(
    () => eventRows.filter((r) => r.heatNum === effectiveHeat),
    [eventRows, effectiveHeat]
  );

  const stats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let pending = 0;
    for (const r of eventRows) {
      if (r.status === 'ABS' || r.status === 'DNS') absent++;
      else if (r.checkedIn || r.status === 'OK') present++;
      else pending++;
    }
    return { present, absent, pending, total: eventRows.length };
  }, [eventRows]);

  const applyUpdate = (changedIds: string[], updater: (rows: LaneResult[]) => LaneResult[]) => {
    if (!activeEvent) return;
    const updated = updater(eventRows);
    const scored = recalculateEventResults(activeEvent, updated, db.config);
    const idSet = new Set(changedIds);
    const changedRows = scored.filter((r) => idSet.has(r.id));
    onPatchEventRows(activeEvent.code, changedRows, scored, true);
  };

  const markPresent = (rowId: string) => {
    applyUpdate([rowId], (rows) =>
      rows.map((r) =>
        r.id === rowId
          ? {
              ...r,
              checkedIn: true,
              status: r.status === 'ABS' || r.status === 'DNS' ? '' : r.status,
            }
          : r
      )
    );
  };

  const markAbsent = (rowId: string) => {
    applyUpdate([rowId], (rows) =>
      rows.map((r) =>
        r.id === rowId
          ? {
              ...r,
              checkedIn: false,
              status: r.status === 'ABS' ? '' : 'ABS',
              record: r.status === 'ABS' ? r.record : '',
            }
          : r
      )
    );
  };

  const markRestOfHeatPresent = () => {
    const targetIds = eventRows
      .filter(
        (r) =>
          r.heatNum === effectiveHeat &&
          r.status !== 'ABS' &&
          r.status !== 'DNS' &&
          r.status !== 'DQ'
      )
      .map((r) => r.id);
    applyUpdate(targetIds, (rows) =>
      rows.map((r) => {
        if (r.heatNum !== effectiveHeat) return r;
        if (r.status === 'ABS' || r.status === 'DNS' || r.status === 'DQ') return r;
        return { ...r, checkedIn: true };
      })
    );
    onNotify(`已將第 ${effectiveHeat} 組其餘運動員全部標記為「已報到」`);
  };

  const goRelative = (delta: -1 | 1) => {
    const nextIdx = currentIndex + delta;
    if (nextIdx >= 0 && nextIdx < programmeList.length) {
      setSelectedCode(programmeList[nextIdx].eventCode);
      setActiveHeat(1);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">檢錄處手機點名模式</h1>
          <p className="text-xs text-slate-500">
            大按鈕防誤觸設計，缺席 (ABS) 即時同步至終點成績表與缺席名單
          </p>
        </div>
      </div>

      {/* 項目快速切換條 */}
      <div className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={currentIndex <= 0}
            onClick={() => goRelative(-1)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            title="上一項"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
          <select
            value={selectedCode}
            onChange={(e) => {
              setSelectedCode(e.target.value);
              setActiveHeat(1);
            }}
            className="h-11 flex-1 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-900 focus:border-blue-500 focus:outline-none"
          >
            {programmeList.map((p) => {
              const ev = eventMap.get(p.eventCode);
              return (
                <option key={p.id} value={p.eventCode}>
                  #{p.eventNum} ({p.time}) {ev?.name || p.eventCode}
                </option>
              );
            })}
          </select>
          <button
            type="button"
            disabled={currentIndex === -1 || currentIndex >= programmeList.length - 1}
            onClick={() => goRelative(1)}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100 disabled:opacity-35"
            title="下一項"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        </div>

        {/* 即時點名進度 */}
        <div className="mt-3 grid grid-cols-3 gap-2 text-center">
          <div className="rounded-xl bg-emerald-50 py-2">
            <div className="text-[11px] font-semibold text-emerald-700">已報到</div>
            <div className="text-xl font-black text-emerald-800">{stats.present}</div>
          </div>
          <div className="rounded-xl bg-rose-50 py-2">
            <div className="text-[11px] font-semibold text-rose-700">缺席 ABS</div>
            <div className="text-xl font-black text-rose-700">{stats.absent}</div>
          </div>
          <div className="rounded-xl bg-slate-100 py-2">
            <div className="text-[11px] font-semibold text-slate-600">未點名</div>
            <div className="text-xl font-black text-slate-800">{stats.pending}</div>
          </div>
        </div>
      </div>

      {/* 組別切換與一鍵全到 */}
      {heatNums.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-1.5">
            {heatNums.map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setActiveHeat(h)}
                className={`rounded-xl px-4 py-2 text-sm font-bold transition ${
                  effectiveHeat === h
                    ? 'bg-blue-600 text-white shadow-sm'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                }`}
              >
                {activeEvent?.type === 'F' ? '出場名單' : `第 ${h} 組`}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={markRestOfHeatPresent}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700"
          >
            <CheckCheck className="h-4 w-4" /> 本組其餘全部報到
          </button>
        </div>
      )}

      {/* 大按鈕運動員點名卡 */}
      {currentHeatRows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 bg-white py-16 text-center text-sm text-slate-400">
          此項目尚未編排參賽名單，請先至「賽程編道」完成編道或匯入 LANEHEAT.DBF。
        </div>
      ) : (
        <div className="space-y-2.5">
          {currentHeatRows.map((r) => {
            const isAbsent = r.status === 'ABS' || r.status === 'DNS';
            const isPresent = !isAbsent && (r.checkedIn || r.status === 'OK');
            return (
              <div
                key={r.id}
                className={`flex items-center justify-between gap-3 rounded-2xl border-2 p-3.5 transition ${
                  isAbsent
                    ? 'border-rose-300 bg-rose-50/70'
                    : isPresent
                      ? 'border-emerald-400 bg-emerald-50/70'
                      : 'border-slate-200 bg-white'
                }`}
              >
                <div className="flex min-w-0 items-center gap-3">
                  <div
                    className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded-xl font-mono font-black ${
                      isAbsent
                        ? 'bg-rose-200 text-rose-800'
                        : isPresent
                          ? 'bg-emerald-600 text-white'
                          : 'bg-blue-100 text-blue-800'
                    }`}
                  >
                    <span className="text-[10px] font-bold leading-none">
                      {activeEvent?.type === 'F' ? '序' : '道'}
                    </span>
                    <span className="text-lg leading-tight">{r.laneNo}</span>
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md bg-slate-900 px-2 py-0.5 text-xs font-bold text-white">
                        {r.className}
                        {r.classNo ? `(${r.classNo})` : ''}
                      </span>
                      <span className="truncate text-lg font-extrabold text-slate-900">
                        {r.cname}
                      </span>
                    </div>
                    {activeEvent?.isRelay && r.runners && r.runners.length > 0 && (
                      <div className="mt-1 text-xs text-slate-600">
                        跑手：{r.runners.map((rn) => `${rn.cname}(${rn.classNo || ''})`).join('、')}
                      </div>
                    )}
                  </div>
                </div>

                <div className="flex shrink-0 gap-2">
                  <button
                    type="button"
                    onClick={() => markPresent(r.id)}
                    className={`inline-flex h-12 items-center gap-1 rounded-xl px-4 text-sm font-bold transition ${
                      isPresent
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'border border-emerald-300 bg-white text-emerald-700 hover:bg-emerald-50'
                    }`}
                  >
                    {isPresent ? <Check className="h-4 w-4" /> : <UserCheck className="h-4 w-4" />}
                    <span>報到</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => markAbsent(r.id)}
                    className={`inline-flex h-12 items-center gap-1 rounded-xl px-3.5 text-sm font-bold transition ${
                      isAbsent
                        ? 'bg-rose-600 text-white shadow-sm'
                        : 'border border-rose-300 bg-white text-rose-700 hover:bg-rose-50'
                    }`}
                  >
                    <UserX className="h-4 w-4" />
                    <span>缺席</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
