import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  CloudRain,
  Flame,
  RefreshCw,
  RotateCcw,
  Timer,
} from 'lucide-react';
import type { LaneResult, RainyDecisionMode, SportEvent, SportsDatabase } from '../types.ts';
import { advanceHeatsToFinal, recalculateEventResults } from '../engine/sportsEngine.ts';
import { getEffectiveScoringEvent } from '../utils/roleHelpers.ts';

interface RainyPrinceViewProps {
  db: SportsDatabase;
  operatorName: string;
  liveSyncEnabled?: boolean;
  onToggleLiveSync?: () => void;
  onToggleRainyActive: (active: boolean) => void;
  onDecideRainyEvent: (
    heatEvent: SportEvent,
    mode: RainyDecisionMode,
    heatRowsScored: LaneResult[],
    finalCode: string | undefined,
    finalRows: LaneResult[] | null
  ) => void;
  onRefreshAll?: () => void;
  onNotify: (msg: string) => void;
}

export const RainyPrinceView: React.FC<RainyPrinceViewProps> = ({
  db,
  liveSyncEnabled = true,
  onToggleLiveSync,
  onToggleRainyActive,
  onDecideRainyEvent,
  onRefreshAll,
  onNotify,
}) => {
  const [filter, setFilter] = useState<'pending' | 'timed' | 'final' | 'all'>('all');

  const rainyActive = Boolean(db.rainyPlan?.active);
  const decisions = db.rainyPlan?.decisions || {};

  const progMap = useMemo(
    () => new Map(db.programme.map((p) => [p.eventCode, p])),
    [db.programme]
  );

  const eventMap = useMemo(() => new Map(db.events.map((e) => [e.code, e])), [db.events]);

  const rowsByEvent = useMemo(() => {
    const map = new Map<string, LaneResult[]>();
    for (const r of db.laneResults) {
      if (!map.has(r.eventCode)) map.set(r.eventCode, []);
      map.get(r.eventCode)!.push(r);
    }
    return map;
  }, [db.laneResults]);

  // 只針對「徑賽初賽 (type === 'T' && round === 'HEAT')」提供雨天決策（不影響田賽或直接決賽接力）
  const trackHeatItems = useMemo(() => {
    return db.events
      .filter((ev) => ev.type === 'T' && ev.round === 'HEAT')
      .map((ev) => {
        const rows = (rowsByEvent.get(ev.code) || []).sort(
          (a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo
        );
        const validOk = rows
          .filter((r) => r.status === 'OK' && r.finalPos !== undefined)
          .sort((a, b) => (a.finalPos || 99) - (b.finalPos || 99));
        const recorded = rows.filter((r) => r.status !== '').length;
        const isHeatCompleted =
          rows.length > 0 && (rows.some((r) => r.locked) || recorded === rows.length);
        const linkedFinalRows = ev.linkedFinalCode ? rowsByEvent.get(ev.linkedFinalCode) || [] : [];
        const hasPromotedFinal = linkedFinalRows.length > 0;
        const decision = decisions[ev.code];
        const prg = progMap.get(ev.code);

        return {
          ev,
          rows,
          validOk,
          recorded,
          total: rows.length,
          isHeatCompleted,
          hasPromotedFinal,
          linkedFinalRows,
          decision,
          eventNum: prg?.eventNum ?? 999,
          time: prg?.time || '—',
        };
      })
      .sort((a, b) => {
        // 有成績待決定的優先排在最上面
        const aPending = a.validOk.length > 0 && !a.decision ? 0 : 1;
        const bPending = b.validOk.length > 0 && !b.decision ? 0 : 1;
        if (aPending !== bPending) return aPending - bPending;
        return a.eventNum - b.eventNum;
      });
  }, [db.events, decisions, progMap, rowsByEvent]);

  const pendingCount = trackHeatItems.filter((i) => i.validOk.length > 0 && !i.decision).length;
  const timedCount = trackHeatItems.filter((i) => i.decision?.mode === 'TIMED_FINAL').length;
  const finalCount = trackHeatItems.filter(
    (i) => i.decision?.mode === 'FINAL' || (!i.decision && i.hasPromotedFinal)
  ).length;

  const visibleItems = trackHeatItems.filter((item) => {
    if (filter === 'pending') return item.validOk.length > 0 && !item.decision;
    if (filter === 'timed') return item.decision?.mode === 'TIMED_FINAL';
    if (filter === 'final') {
      return item.decision?.mode === 'FINAL' || (!item.decision && item.hasPromotedFinal);
    }
    return true;
  });

  const handleChoosePromoteFinal = (item: (typeof trackHeatItems)[number]) => {
    const finalCode = item.ev.linkedFinalCode;
    if (!finalCode) {
      onNotify(`項目「${item.ev.name}」未設定對應決賽編號`);
      return;
    }
    const finalEv = eventMap.get(finalCode);
    if (!finalEv) {
      onNotify(`找不到對應決賽項目：${finalCode}`);
      return;
    }
    const qualifiers = advanceHeatsToFinal(item.ev, finalEv, item.rows, db.config);
    if (qualifiers.length === 0) {
      onNotify('此初賽尚未錄入有效成績，無法晉級決賽');
      return;
    }
    if (
      item.decision?.mode === 'TIMED_FINAL' &&
      !window.confirm(
        `此項目目前為「以初賽計時決定名次」，確定改回正常晉級「${finalCode}」（共 ${qualifiers.length} 名選手）嗎？`
      )
    ) {
      return;
    }
    // 還原初賽本身的正常計分（不計決賽名次分），把名單寫入決賽項目
    const normalHeatRows = recalculateEventResults(item.ev, item.rows, db.config);
    onDecideRainyEvent(item.ev, 'FINAL', normalHeatRows, finalCode, qualifiers);
  };

  const handleChooseTimedFinal = (item: (typeof trackHeatItems)[number]) => {
    if (item.validOk.length === 0) {
      onNotify('此初賽尚未錄入任何有效成績，無法以計時決定名次');
      return;
    }
    const confirmMsg = item.hasPromotedFinal
      ? `⚠️ 項目「${item.ev.name}」目前已有決賽名單（${item.ev.linkedFinalCode}，${item.linkedFinalRows.length} 人）。\n\n確定「取回並取消決賽名單」，改以初賽計時直接決出 1–8 名成績與班際分數嗎？`
      : `確定將「${item.ev.name}」改為「以計時成績為決賽成績」？\n\n• 對應決賽（${item.ev.linkedFinalCode || '無'}）將標記為取消\n• 初賽成績將即時依 1–8 名計算班際／社際／個人分數，並以藍色脈衝邊框推送至司令台！`;
    if (!window.confirm(confirmMsg)) return;

    // 使用等效 DIRECT_FINAL 計分規則重算初賽 1–8 名分數
    const virtualPlan = {
      active: rainyActive,
      decisions: {
        ...decisions,
        [item.ev.code]: {
          eventCode: item.ev.code,
          mode: 'TIMED_FINAL' as const,
          decidedAt: new Date().toISOString(),
          decidedBy: '',
        },
      },
    };
    const effectiveEv = getEffectiveScoringEvent(item.ev, db.events, virtualPlan);
    const scoredHeatRows = recalculateEventResults(effectiveEv, item.rows, db.config);
    // 傳入 finalRows = [] 代表清空已產生的對應決賽名單（取回決賽名單！）
    onDecideRainyEvent(item.ev, 'TIMED_FINAL', scoredHeatRows, item.ev.linkedFinalCode, []);
  };

  return (
    <div className="space-y-4">
      {/* 頂部「雨天小王子」總控台與總開關 */}
      <div
        className={`rounded-3xl p-5 text-white shadow-md transition ${
          rainyActive
            ? 'bg-gradient-to-r from-blue-700 via-sky-700 to-indigo-800 ring-4 ring-blue-300/60'
            : 'bg-gradient-to-r from-slate-700 via-slate-800 to-teal-900'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-bold">
              <CloudRain className="h-3.5 w-3.5" /> 管理員專屬應變崗位 · 雨天小王子
            </div>
            <h2 className="mt-1.5 text-2xl font-extrabold">
              雨天計時方案總控台（只影響徑賽初決賽）
            </h2>
            <p className="mt-1 text-xs text-sky-100">
              {rainyActive
                ? '目前介入中：徑項終點錄入初賽後會先送到這裡，經你決定「晉級決賽」或「以計時決出名次」後才會送往司令台！'
                : '目前未介入：比賽按正常機制進行。隨時可開啟開關在比賽中途介入，或隨時關閉恢復正常流程。'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onToggleLiveSync && (
              <button
                type="button"
                onClick={onToggleLiveSync}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-extrabold transition ${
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
                {liveSyncEnabled ? '即時更新中' : '已暫停'}
              </button>
            )}
            {onRefreshAll && (
              <button
                type="button"
                onClick={onRefreshAll}
                className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-2 text-xs font-bold hover:bg-white/25"
              >
                <RefreshCw className="h-3.5 w-3.5" /> 立即刷新
              </button>
            )}
          </div>
        </div>

        {/* 顯眼的「啟用雨天計時方案」大開關按鈕 */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-black/20 p-4">
          <div>
            <div className="text-sm font-extrabold">
              {rainyActive ? '🔵 雨天計時方案：已啟用介入' : '⚪ 雨天計時方案：未啟用（正常模式）'}
            </div>
            <div className="mt-0.5 text-xs text-white/80">
              {rainyActive
                ? '司令台已顯示藍色「(雨天小王子介入)」提示，徑賽初賽需經由下方按鈕放行。'
                : '開啟後司令台會立即出現「(雨天小王子介入)」，可逐項決定取消決賽改計時或維持決賽。'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onToggleRainyActive(!rainyActive)}
            className={`inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-black shadow-lg transition active:scale-95 ${
              rainyActive
                ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                : 'bg-sky-400 text-slate-950 hover:bg-sky-300'
            }`}
          >
            <CloudRain className="h-5 w-5" />
            {rainyActive ? '關閉雨天計時方案（恢復正常）' : '啟用雨天計時方案'}
          </button>
        </div>

        {/* 狀態計數 */}
        <div className="mt-3 grid grid-cols-3 gap-2.5">
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-sky-100">待決定（已有初賽成績）</div>
            <div className="mt-0.5 text-2xl font-black text-amber-300">{pendingCount}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-sky-100">已定為計時決賽</div>
            <div className="mt-0.5 text-2xl font-black text-sky-200">{timedCount}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-sky-100">維持正常晉級決賽</div>
            <div className="mt-0.5 text-2xl font-black text-purple-200">{finalCount}</div>
          </div>
        </div>
      </div>

      {/* 篩選列 */}
      <div className="flex flex-wrap items-center gap-2">
        {(
          [
            ['all', `全部徑賽初賽 (${trackHeatItems.length})`],
            ['pending', `待決定 (${pendingCount})`],
            ['timed', `計時決賽 (${timedCount})`],
            ['final', `正常晉級決賽 (${finalCount})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setFilter(key)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
              filter === key
                ? 'bg-blue-600 text-white shadow-xs'
                : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* 下層：仿司令台 News Feed 逐項決策卡片 */}
      {visibleItems.length === 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          目前沒有符合篩選條件的徑賽初賽項目。
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {visibleItems.map((item) => {
            const isTimed = item.decision?.mode === 'TIMED_FINAL';
            const isFinal = item.decision?.mode === 'FINAL';
            return (
              <div
                key={item.ev.code}
                className={`rounded-2xl border-2 bg-white p-4 shadow-xs transition ${
                  isTimed
                    ? 'blue-pulse-card bg-blue-50/20'
                    : isFinal
                      ? 'border-purple-300'
                      : item.validOk.length > 0
                        ? 'border-amber-300'
                        : 'border-slate-200'
                }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-bold text-slate-700">
                        #{item.eventNum} {item.time}
                      </span>
                      {isTimed ? (
                        <span className="rounded-md bg-blue-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                          🔵 計時決賽（已取消決賽）
                        </span>
                      ) : isFinal || item.hasPromotedFinal ? (
                        <span className="rounded-md bg-purple-600 px-2 py-0.5 text-[11px] font-extrabold text-white">
                          🟣 已晉級決賽 ({item.ev.linkedFinalCode})
                        </span>
                      ) : item.validOk.length > 0 ? (
                        <span className="rounded-md bg-amber-300 px-2 py-0.5 text-[11px] font-black text-black">
                          ⏳ 待決定（終點已錄入 {item.recorded}/{item.total}）
                        </span>
                      ) : (
                        <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-500">
                          尚未錄入成績 ({item.recorded}/{item.total})
                        </span>
                      )}
                      {item.isHeatCompleted && (
                        <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                          初賽已完成
                        </span>
                      )}
                    </div>
                    <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
                      {item.ev.name}
                    </h3>
                  </div>
                </div>

                {/* 前 3 名預覽（有成績時顯示） */}
                {item.validOk.length > 0 && (
                  <div className="mt-2.5 space-y-1">
                    {item.validOk.slice(0, 3).map((r) => (
                      <div
                        key={r.id}
                        className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-2">
                          <span className="font-black text-blue-800">
                            {r.finalPos === 1
                              ? '🥇 第1名'
                              : r.finalPos === 2
                                ? '🥈 第2名'
                                : r.finalPos === 3
                                  ? '🥉 第3名'
                                  : `第${r.finalPos}名`}
                          </span>
                          <span className="font-bold text-slate-900">
                            {r.className}
                            {r.classNo ? `(${r.classNo})` : ''} {r.cname}
                          </span>
                          {r.isNewRecord && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-amber-300 px-1 text-[10px] font-black text-black">
                              <Flame className="h-3 w-3" /> 破紀錄
                            </span>
                          )}
                        </div>
                        <span className="font-mono font-bold text-black">{r.record}</span>
                      </div>
                    ))}
                    {item.validOk.length > 3 && (
                      <div className="text-right text-[11px] text-slate-400">
                        共 {item.validOk.length} 名有效計時成績（計時決賽將自動計入前 8 名分數）
                      </div>
                    )}
                  </div>
                )}

                {/* 雙決策按鈕（支援隨時反悔／取回決賽名單改計時） */}
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={item.validOk.length === 0}
                    onClick={() => handleChoosePromoteFinal(item)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-extrabold transition disabled:opacity-40 ${
                      isFinal
                        ? 'bg-purple-100 text-purple-900 ring-1 ring-purple-400 hover:bg-purple-200'
                        : 'bg-emerald-600 text-white hover:bg-emerald-700'
                    }`}
                  >
                    <ArrowRight className="h-3.5 w-3.5" />
                    {isFinal ? '重新一鍵晉級決賽' : '一鍵晉級決賽'}
                  </button>

                  <button
                    type="button"
                    disabled={item.validOk.length === 0}
                    onClick={() => handleChooseTimedFinal(item)}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-3 py-2.5 text-xs font-extrabold transition disabled:opacity-40 ${
                      isTimed
                        ? 'bg-blue-100 text-blue-900 ring-1 ring-blue-400 hover:bg-blue-200'
                        : item.hasPromotedFinal
                          ? 'bg-rose-600 text-white hover:bg-rose-700'
                          : 'bg-blue-600 text-white hover:bg-blue-700'
                    }`}
                  >
                    {item.hasPromotedFinal ? (
                      <>
                        <RotateCcw className="h-3.5 w-3.5" /> 取回決賽名單，改計時決名次
                      </>
                    ) : isTimed ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" /> 已定為計時決賽（重算更新）
                      </>
                    ) : (
                      <>
                        <Timer className="h-3.5 w-3.5" /> 以計時成績為決賽成績
                      </>
                    )}
                  </button>
                </div>

                {item.decision && (
                  <div className="mt-2 text-right text-[11px] text-slate-400">
                    已由 {item.decision.decidedBy} 決定（
                    {item.decision.mode === 'TIMED_FINAL' ? '計時決賽' : '晉級決賽'}）
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
