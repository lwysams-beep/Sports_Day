import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  CheckCircle2,
  Edit3,
  Radio,
  RotateCcw,
  Undo2,
  Zap,
} from 'lucide-react';
import type { AutoTimingEntry, AutoTimingHeatRecord, LaneResult, SportEvent } from '../types.ts';
import { getScoreCellColorClass } from '../utils/roleHelpers.ts';

interface FinishRankingPanelProps {
  event: SportEvent;
  heatNum: number;
  heatRows: LaneResult[];
  autoTimingRecord?: AutoTimingHeatRecord;
  onApplyHeatUpdates: (
    updates: Array<{ rowId: string; record: string; status: LaneResult['status'] }>
  ) => void;
  onOpenManualKeypad: (row: LaneResult) => void;
}

export const FinishRankingPanel: React.FC<FinishRankingPanelProps> = ({
  event,
  heatNum,
  heatRows,
  autoTimingRecord,
  onApplyHeatUpdates,
  onOpenManualKeypad,
}) => {
  // 依序點選的 rowId 陣列（index 0 = 第 1 名，index 1 = 第 2 名...）
  const [rankedIds, setRankedIds] = useState<string[]>([]);
  // 被老師按「略過」的誤觸自動計時 ID
  const [skippedTimeIds, setSkippedTimeIds] = useState<Set<string>>(new Set());
  // 在哪些名次位置（0-based）插入了「空白時間格」（用於計漏時將後續時間整體下移）
  const [blankSlots, setBlankSlots] = useState<Set<number>>(new Set());
  // 老師是否已確認忽略本次線道異常警告
  const [warningDismissed, setWarningDismissed] = useState(false);

  const scopeKey = `${event.code}__H${heatNum}`;

  // 切換項目或組別時重置本地點選順序（若已有成績則自動依目前成績由快到慢還原名次序）
  useEffect(() => {
    const existingOk = [...heatRows]
      .filter((r) => r.status === 'OK' && r.record && r.record.trim() !== '')
      .sort((a, b) => (a.heatPos ?? a.finalPos ?? 99) - (b.heatPos ?? b.finalPos ?? 99));
    setRankedIds(existingOk.map((r) => r.id));
    setSkippedTimeIds(new Set());
    setBlankSlots(new Set());
    setWarningDismissed(false);
  }, [scopeKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // 取得未略過的自動計時時間列（快 → 慢）
  const activeTimes = useMemo<AutoTimingEntry[]>(() => {
    if (!autoTimingRecord?.entries) return [];
    return autoTimingRecord.entries.filter((e) => !e.skipped && !skippedTimeIds.has(e.id));
  }, [autoTimingRecord, skippedTimeIds]);

  // 根據 blankSlots 把 activeTimes 映射到每個名次（0..7）
  const assignedTimeByRank = useMemo<Array<AutoTimingEntry | null>>(() => {
    const out: Array<AutoTimingEntry | null> = [];
    let tIdx = 0;
    const totalSlots = Math.max(rankedIds.length, heatRows.length, activeTimes.length);
    for (let rankIdx = 0; rankIdx < totalSlots; rankIdx++) {
      if (blankSlots.has(rankIdx)) {
        out.push(null);
      } else {
        out.push(activeTimes[tIdx] || null);
        tIdx++;
      }
    }
    return out;
  }, [activeTimes, blankSlots, heatRows.length, rankedIds.length]);

  const sortedByLane = useMemo(
    () => [...heatRows].sort((a, b) => a.laneNo - b.laneNo),
    [heatRows]
  );

  // 將指定的名次序 + 時間映射批次套用到資料庫成績
  const syncRanksToRows = (
    nextRankedIds: string[],
    nextSkipped: Set<string>,
    nextBlanks: Set<number>
  ) => {
    const times = (autoTimingRecord?.entries || []).filter(
      (e) => !e.skipped && !nextSkipped.has(e.id)
    );
    const updates: Array<{ rowId: string; record: string; status: LaneResult['status'] }> = [];
    let tIdx = 0;

    nextRankedIds.forEach((rowId, rankIdx) => {
      if (nextBlanks.has(rankIdx)) {
        // 此名次被設為空白補填格，不覆蓋老師手動輸入的時間（若原本是自動填的則清空）
        updates.push({ rowId, record: '', status: '' });
      } else {
        const t = times[tIdx];
        tIdx++;
        if (t) {
          updates.push({ rowId, record: t.timeFormatted, status: 'OK' });
        }
      }
    });

    if (updates.length > 0) {
      onApplyHeatUpdates(updates);
    }
  };

  // 點擊一位選手（依序賦予 1, 2, 3... 名次並自動填入時間）
  const handleTapRunner = (row: LaneResult) => {
    const existingIdx = rankedIds.indexOf(row.id);
    if (existingIdx !== -1) {
      // 再次點擊已捉的人：取消該人名次並將後面名次前移
      const next = rankedIds.filter((id) => id !== row.id);
      setRankedIds(next);
      // 清除該選手時間
      onApplyHeatUpdates([{ rowId: row.id, record: '', status: '' }]);
      if (next.length > 0 && activeTimes.length > 0) {
        syncRanksToRows(next, skippedTimeIds, blankSlots);
      }
      return;
    }

    if (row.status === 'ABS' || row.status === 'DNS') {
      const ok = window.confirm(
        `⚠️ ${row.className} ${row.cname} 在起點被標記為「缺席 (ABS)」，確定要將其列入衝線名次嗎？`
      );
      if (!ok) return;
    }

    const next = [...rankedIds, row.id];
    setRankedIds(next);
    setWarningDismissed(false);

    // 若已有自動計時數據，即時將對應名次的時間填入該選手！
    if (activeTimes.length > 0) {
      const rankIdx = next.length - 1;
      // 計算 rankIdx 對應到第幾個 activeTime
      let tIdx = 0;
      for (let i = 0; i < rankIdx; i++) {
        if (!blankSlots.has(i)) tIdx++;
      }
      if (!blankSlots.has(rankIdx) && activeTimes[tIdx]) {
        onApplyHeatUpdates([
          { rowId: row.id, record: activeTimes[tIdx].timeFormatted, status: 'OK' },
        ]);
      }
    }
  };

  // 復原上一個點選
  const handleUndoLast = () => {
    if (rankedIds.length === 0) return;
    const removedId = rankedIds[rankedIds.length - 1];
    const next = rankedIds.slice(0, -1);
    setRankedIds(next);
    onApplyHeatUpdates([{ rowId: removedId, record: '', status: '' }]);
  };

  // 清空本組點選順序
  const handleResetAll = () => {
    if (rankedIds.length === 0) return;
    if (!window.confirm('確定重設本組捉人名次序與自動填入的時間嗎？')) return;
    const clears = rankedIds.map((id) => ({ rowId: id, record: '', status: '' as const }));
    setRankedIds([]);
    setBlankSlots(new Set());
    setWarningDismissed(false);
    onApplyHeatUpdates(clears);
  };

  // 略過／恢復某個異常自動計時時間膠囊
  const handleToggleSkipTime = (timeId: string) => {
    const nextSkipped = new Set(skippedTimeIds);
    if (nextSkipped.has(timeId)) nextSkipped.delete(timeId);
    else nextSkipped.add(timeId);
    setSkippedTimeIds(nextSkipped);
    setWarningDismissed(false);
    if (rankedIds.length > 0) {
      syncRanksToRows(rankedIds, nextSkipped, blankSlots);
    }
  };

  // 從某個名次開始把自動計時時間「整體下移一格」（處理 iPad 高度不足計漏該名跑手）
  const handleShiftDownFromRank = (rankIdx: number) => {
    const nextBlanks = new Set(blankSlots);
    if (nextBlanks.has(rankIdx)) {
      nextBlanks.delete(rankIdx);
    } else {
      nextBlanks.add(rankIdx);
    }
    setBlankSlots(nextBlanks);
    setWarningDismissed(false);
    if (rankedIds.length > 0) {
      syncRanksToRows(rankedIds, skippedTimeIds, nextBlanks);
    }
  };

  // 線道異常警告檢查：比較已捉選手線道 vs iPad 估計線道
  const laneWarnings = useMemo(() => {
    if (warningDismissed || autoTimingRecord?.disableLaneWarning) return [];
    const warnings: Array<{
      rank: number;
      runnerLane: number;
      runnerName: string;
      expectedLane: number;
      timeFormatted: string;
    }> = [];
    const rowMap = new Map(heatRows.map((r) => [r.id, r]));
    rankedIds.forEach((id, idx) => {
      const row = rowMap.get(id);
      const t = assignedTimeByRank[idx];
      if (!row || !t || !t.estimatedLane) return;
      // 差距 >= 2 線即發出警告（例如 iPad 見第 1 線最快，但捉了第 7 線第一）
      if (Math.abs(row.laneNo - t.estimatedLane) >= 2) {
        warnings.push({
          rank: idx + 1,
          runnerLane: row.laneNo,
          runnerName: `${row.className} ${row.cname}`,
          expectedLane: t.estimatedLane,
          timeFormatted: t.timeFormatted,
        });
      }
    });
    return warnings;
  }, [assignedTimeByRank, autoTimingRecord?.disableLaneWarning, heatRows, rankedIds, warningDismissed]);

  return (
    <div className="space-y-3">
      {/* 1. iPad 自動計時數據接收狀態列 */}
      <div
        className={`rounded-2xl border p-3.5 ${
          autoTimingRecord && activeTimes.length > 0
            ? 'border-emerald-300 bg-emerald-50/70'
            : 'border-slate-200 bg-slate-50'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Radio
              className={`h-4 w-4 ${
                autoTimingRecord ? 'animate-pulse text-emerald-600' : 'text-slate-400'
              }`}
            />
            {autoTimingRecord ? (
              <div className="text-xs font-extrabold text-emerald-950">
                已收到 iPad 自動計時：共 {autoTimingRecord.entries.length} 筆（有效 {activeTimes.length} 筆）
                <span className="ml-1.5 font-normal text-emerald-700">
                  by {autoTimingRecord.updatedBy}
                </span>
              </div>
            ) : (
              <div className="text-xs font-bold text-slate-600">
                等待 iPad「徑項 (自動計時)」送出第 {heatNum} 組時間（可先依序點選捉人名次）
              </div>
            )}
          </div>

          {autoTimingRecord && rankedIds.length > 0 && (
            <button
              type="button"
              onClick={() => syncRanksToRows(rankedIds, skippedTimeIds, blankSlots)}
              className="inline-flex items-center gap-1 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-black text-white hover:bg-teal-700"
            >
              <Zap className="h-3.5 w-3.5" /> 重新套用時間至已捉名次
            </button>
          )}
        </div>

        {/* 可點選「略過／恢復」的自動計時時間膠囊 */}
        {autoTimingRecord && autoTimingRecord.entries.length > 0 && (
          <div className="mt-2.5">
            <div className="mb-1 text-[11px] text-slate-600">
              點按任一時間可「略過誤觸時間」（剩餘時間會自動往前補位）：
            </div>
            <div className="flex flex-wrap gap-1.5">
              {autoTimingRecord.entries.map((t, i) => {
                const isSkipped = Boolean(t.skipped || skippedTimeIds.has(t.id));
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => handleToggleSkipTime(t.id)}
                    className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-xs font-bold transition ${
                      isSkipped
                        ? 'bg-slate-200 text-slate-400 line-through'
                        : 'bg-white text-teal-900 ring-1 ring-emerald-400 hover:bg-rose-50 hover:ring-rose-300'
                    }`}
                    title={isSkipped ? '點擊恢復此時間' : '點擊略過此誤觸時間'}
                  >
                    <span className="text-[10px] font-sans text-slate-500">#{i + 1}</span>
                    <span>{t.timeFormatted}</span>
                    {t.estimatedLane && (
                      <span className="rounded bg-teal-100 px-1 text-[10px] text-teal-800">
                        L{t.estimatedLane}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* 2. 線道異常警告（非強制阻擋，可翻查 iPad 或確認忽略） */}
      {laneWarnings.length > 0 && (
        <div className="rounded-2xl border-2 border-amber-400 bg-amber-50 p-3.5 shadow-xs">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              <div className="space-y-1 text-xs text-amber-950">
                <div className="font-black text-amber-900">
                  線道異常警告 — 建議翻查 iPad 終點錄影確認！
                </div>
                {laneWarnings.slice(0, 3).map((w) => (
                  <div key={`${w.rank}_${w.runnerLane}`}>
                    • <strong>第 {w.rank} 名</strong>點選了{' '}
                    <strong className="text-rose-700">第 {w.runnerLane} 線（{w.runnerName}）</strong>，但 iPad
                    畫面顯示該時間（{w.timeFormatted}）衝線位置約在{' '}
                    <strong className="text-teal-800">第 {w.expectedLane} 線</strong>。
                  </div>
                ))}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setWarningDismissed(true)}
              className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-amber-300 px-3 py-1.5 text-xs font-black text-slate-950 hover:bg-amber-400"
            >
              <CheckCircle2 className="h-3.5 w-3.5" /> 確認以捉人為準
            </button>
          </div>
        </div>
      )}

      {/* 3. 操作提示與復原列 */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-bold text-slate-700">
          👆 依衝線先後次序點選選手（已捉 <span className="text-teal-700">{rankedIds.length}</span> /{' '}
          {sortedByLane.length} 人）
        </div>
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={rankedIds.length === 0}
            onClick={handleUndoLast}
            className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-bold text-slate-700 ring-1 ring-slate-200 hover:bg-slate-50 disabled:opacity-40"
          >
            <Undo2 className="h-3.5 w-3.5" /> 復原上一個
          </button>
          <button
            type="button"
            disabled={rankedIds.length === 0}
            onClick={handleResetAll}
            className="inline-flex items-center gap-1 rounded-xl bg-white px-2.5 py-1.5 text-xs font-bold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50 disabled:opacity-40"
          >
            <RotateCcw className="h-3.5 w-3.5" /> 重設名次
          </button>
        </div>
      </div>

      {/* 4. 依線道排列的選手捉人卡片 */}
      <div className="space-y-2">
        {sortedByLane.map((row) => {
          const rankIdx = rankedIds.indexOf(row.id);
          const rankNum = rankIdx >= 0 ? rankIdx + 1 : null;
          const isAbs = row.status === 'ABS' || row.status === 'DNS';
          const isBlankShifted = rankIdx >= 0 && blankSlots.has(rankIdx);
          const hasWarning =
            rankNum !== null && laneWarnings.some((w) => w.rank === rankNum);

          return (
            <div
              key={row.id}
              className={`flex items-center justify-between gap-2 rounded-2xl border-2 p-2.5 transition ${
                hasWarning
                  ? 'border-amber-400 bg-amber-50/60'
                  : rankNum !== null
                    ? 'border-teal-400 bg-teal-50/40'
                    : isAbs
                      ? 'border-slate-200 bg-slate-100 opacity-60 grayscale'
                      : 'border-slate-200 bg-white'
              }`}
            >
              {/* 左側：點選捉人主按鈕 */}
              <button
                type="button"
                onClick={() => handleTapRunner(row)}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-left active:scale-[0.99]"
              >
                <div
                  className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl text-base font-black transition ${
                    rankNum === 1
                      ? 'bg-amber-400 text-slate-950 shadow-xs'
                      : rankNum === 2
                        ? 'bg-slate-300 text-slate-950'
                        : rankNum === 3
                          ? 'bg-orange-300 text-slate-950'
                          : rankNum !== null
                            ? 'bg-teal-600 text-white'
                            : 'bg-slate-100 text-slate-400 ring-1 ring-slate-200'
                  }`}
                >
                  {rankNum !== null ? rankNum : '捉'}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-slate-900 px-1.5 py-0.5 font-mono text-[11px] font-black text-white">
                      第 {row.laneNo} 線
                    </span>
                    <span className="truncate text-sm font-extrabold text-slate-900">
                      {row.cname}
                    </span>
                    <span className="text-xs font-semibold text-slate-500">
                      {row.className}
                      {row.classNo ? `(${row.classNo})` : ''}
                    </span>
                    {isAbs && (
                      <span className="rounded bg-slate-300 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                        缺席
                      </span>
                    )}
                  </div>
                  {isBlankShifted && (
                    <div className="mt-0.5 text-[11px] font-bold text-amber-800">
                      已騰空此名次時間（請點右側時間格手動補填後備時間）
                    </div>
                  )}
                </div>
              </button>

              {/* 右側：時間下移後備鈕 + 可點擊手動覆蓋的時間格 */}
              <div className="flex shrink-0 items-center gap-1.5">
                {rankIdx >= 0 && autoTimingRecord && (
                  <button
                    type="button"
                    onClick={() => handleShiftDownFromRank(rankIdx)}
                    className={`inline-flex items-center gap-0.5 rounded-xl px-2 py-2 text-[11px] font-bold transition ${
                      isBlankShifted
                        ? 'bg-amber-300 text-slate-950'
                        : 'bg-slate-100 text-slate-600 hover:bg-amber-100 hover:text-amber-900'
                    }`}
                    title="若 iPad 漏計此名跑手，按此將後續名次時間整體下移一格"
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                    {isBlankShifted ? '復原' : '下移'}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenManualKeypad(row)}
                  className={`inline-flex min-w-[82px] items-center justify-center gap-1 rounded-xl border-2 px-2.5 py-2 font-mono text-sm transition ${getScoreCellColorClass(
                    row
                  )}`}
                  title="點擊可手動修改時間"
                >
                  <span>{row.status === 'DQ' ? '犯規' : row.record || '—'}</span>
                  <Edit3 className="h-3 w-3 opacity-50" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
