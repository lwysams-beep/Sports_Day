import React, { useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Award, Flame, Trophy, Users, X } from 'lucide-react';
import type { LaneResult, SportEvent, SportsDatabase } from '../types.ts';
import { recalculateEventResults } from '../engine/sportsEngine.ts';
import { getEffectiveScoringEvent } from '../utils/roleHelpers.ts';

interface ClassScoreBreakdownModalProps {
  open: boolean;
  className: string | null;
  db: SportsDatabase;
  onClose: () => void;
}

interface ScoreEntryItem {
  id: string;
  studentLabel: string;
  runnersText?: string;
  eventCode: string;
  eventName: string;
  isRelay: boolean;
  isTimedFinal: boolean;
  isFinal: boolean;
  finalPos?: number;
  record: string;
  status: LaneResult['status'];
  isNewRecord?: boolean;
  posScore: number;
  recScore: number;
  stdScore: number;
  partScore: number;
  absScore: number;
  totalScore: number;
}

interface ServiceEntryItem {
  id: string;
  studentLabel: string;
  teamName: string;
  bonusScore: number;
}

function getRankBadge(finalPos?: number, isFinal?: boolean): string {
  if (!finalPos || !isFinal) return '';
  if (finalPos === 1) return '🥇 冠軍';
  if (finalPos === 2) return '🥈 亞軍';
  if (finalPos === 3) return '🥉 季軍';
  return `第 ${finalPos} 名`;
}

export const ClassScoreBreakdownModal: React.FC<ClassScoreBreakdownModalProps> = ({
  open,
  className,
  db,
  onClose,
}) => {
  // 鎖定背景捲動並支援 ESC 關閉
  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onClose]);

  const breakdown = useMemo(() => {
    if (!open || !className) return null;

    const timedFinalHeatCodes = new Set<string>();
    const cancelledFinalCodes = new Set<string>();
    const eventMap = new Map<string, SportEvent>();

    for (const ev of db.events) {
      if (ev.round === 'HEAT' && db.rainyPlan?.decisions?.[ev.code]?.mode === 'TIMED_FINAL') {
        timedFinalHeatCodes.add(ev.code);
        if (ev.linkedFinalCode) cancelledFinalCodes.add(ev.linkedFinalCode);
        eventMap.set(ev.code, getEffectiveScoringEvent(ev, db.events, db.rainyPlan));
      } else {
        eventMap.set(ev.code, ev);
      }
    }

    let effectiveLaneResults = db.laneResults;
    if (timedFinalHeatCodes.size > 0) {
      const byTimedEv = new Map<string, LaneResult[]>();
      const others: LaneResult[] = [];
      for (const r of db.laneResults) {
        if (cancelledFinalCodes.has(r.eventCode)) continue;
        if (timedFinalHeatCodes.has(r.eventCode)) {
          if (!byTimedEv.has(r.eventCode)) byTimedEv.set(r.eventCode, []);
          byTimedEv.get(r.eventCode)!.push(r);
        } else {
          others.push(r);
        }
      }
      const recalculatedTimed: LaneResult[] = [];
      for (const [code, rows] of byTimedEv.entries()) {
        const effEv = eventMap.get(code)!;
        recalculatedTimed.push(...recalculateEventResults(effEv, rows, db.config));
      }
      effectiveLaneResults = [...others, ...recalculatedTimed];
    }

    const eventItems: ScoreEntryItem[] = [];
    let posScore = 0;
    let bonusScore = 0;
    let gold = 0;
    let silver = 0;
    let bronze = 0;
    let newRecords = 0;

    for (const r of effectiveLaneResults) {
      if (r.className !== className) continue;
      const ev = eventMap.get(r.eventCode);
      if (!ev || !ev.classScore) continue;

      const isFinal = ev.round === 'FINAL' || ev.round === 'DIRECT_FINAL';
      const isTimedFinal = timedFinalHeatCodes.has(ev.code);

      posScore += r.posScore;
      bonusScore += r.recScore + r.stdScore + r.partScore + r.absScore;
      if (isFinal && r.finalPos === 1) gold++;
      if (isFinal && r.finalPos === 2) silver++;
      if (isFinal && r.finalPos === 3) bronze++;
      if (r.isNewRecord) newRecords++;

      // 顯示所有有分數變動或進入決賽前三名的項目
      const shouldShow =
        r.totalScore !== 0 ||
        r.isNewRecord ||
        (isFinal && r.status === 'OK' && r.finalPos !== undefined && r.finalPos <= 3);

      if (!shouldShow) continue;

      const studentLabel = ev.isRelay
        ? r.teamLabel || r.cname || `${r.className}班代表隊`
        : `${r.classNo ? `(${r.classNo}) ` : ''}${r.cname}`;

      const runnersText =
        ev.isRelay && r.runners && r.runners.length > 0
          ? r.runners.map((rn) => `${rn.cname}${rn.classNo ? `(${rn.classNo})` : ''}`).join('、')
          : undefined;

      eventItems.push({
        id: r.id,
        studentLabel,
        runnersText,
        eventCode: ev.code,
        eventName: ev.name,
        isRelay: ev.isRelay,
        isTimedFinal,
        isFinal,
        finalPos: r.finalPos,
        record: r.record,
        status: r.status,
        isNewRecord: r.isNewRecord,
        posScore: r.posScore,
        recScore: r.recScore,
        stdScore: r.stdScore,
        partScore: r.partScore,
        absScore: r.absScore,
        totalScore: r.totalScore,
      });
    }

    eventItems.sort(
      (a, b) =>
        b.totalScore - a.totalScore ||
        (a.finalPos ?? 99) - (b.finalPos ?? 99) ||
        a.eventCode.localeCompare(b.eventCode)
    );

    const studentMap = new Map(db.students.map((s) => [s.id, s]));
    const serviceItems: ServiceEntryItem[] = [];
    let serviceScore = 0;

    for (const team of db.serviceTeams || []) {
      if (!team.classScore || !team.bonusScore) continue;
      for (const sid of team.memberIds || []) {
        const stu = studentMap.get(sid);
        if (!stu || stu.className !== className) continue;
        serviceScore += team.bonusScore;
        serviceItems.push({
          id: `${team.code}_${sid}`,
          studentLabel: `${stu.classNo ? `(${stu.classNo}) ` : ''}${stu.cname}`,
          teamName: team.name,
          bonusScore: team.bonusScore,
        });
      }
    }

    const totalScore = posScore + bonusScore + serviceScore;

    return {
      eventItems,
      serviceItems,
      posScore,
      bonusScore,
      serviceScore,
      totalScore,
      gold,
      silver,
      bronze,
      newRecords,
    };
  }, [open, className, db]);

  if (!open || !className || !breakdown) return null;

  const modalNode = (
    <div
      className="fixed inset-0 z-[9999] flex h-[100dvh] w-screen items-end justify-center bg-slate-950/60 p-0 backdrop-blur-[2px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl sm:max-w-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 頂部標題欄 */}
        <div className="bg-gradient-to-r from-teal-700 to-teal-600 px-5 py-4 text-white">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-bold">
                <Trophy className="h-3 w-3 text-amber-300" /> 班際得分明細
              </div>
              <h2 className="mt-1 text-xl font-black tracking-tight">{className} 班 — 得分來源總覽</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-white/15 p-2 text-white hover:bg-white/25"
              aria-label="關閉"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* 總分摘要卡 */}
          <div className="mt-3 grid grid-cols-4 gap-2 text-center">
            <div className="rounded-xl bg-white/15 px-2 py-2">
              <div className="text-[10px] text-teal-100">班際總分</div>
              <div className="font-mono text-lg font-black text-amber-200">{breakdown.totalScore}</div>
            </div>
            <div className="rounded-xl bg-white/15 px-2 py-2">
              <div className="text-[10px] text-teal-100">名次分</div>
              <div className="font-mono text-lg font-black">{breakdown.posScore}</div>
            </div>
            <div className="rounded-xl bg-white/15 px-2 py-2">
              <div className="text-[10px] text-teal-100">破紀/參與</div>
              <div className="font-mono text-lg font-black">{breakdown.bonusScore}</div>
            </div>
            <div className="rounded-xl bg-white/15 px-2 py-2">
              <div className="text-[10px] text-teal-100">服務加分</div>
              <div className="font-mono text-lg font-black">{breakdown.serviceScore}</div>
            </div>
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs font-bold text-teal-50">
            <span>🥇 冠軍 ×{breakdown.gold}</span>
            <span>🥈 亞軍 ×{breakdown.silver}</span>
            <span>🥉 季軍 ×{breakdown.bronze}</span>
            {breakdown.newRecords > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-300 px-2 py-0.5 text-[11px] font-black text-slate-950">
                <Flame className="h-3 w-3" /> 破紀錄 ×{breakdown.newRecords}
              </span>
            )}
          </div>
        </div>

        {/* 滾動內容區 */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
          {/* 比賽項目得分明細 */}
          <div>
            <div className="mb-2 flex items-center justify-between">
              <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-slate-800">
                <Award className="h-4 w-4 text-teal-600" />
                比賽項目得分明細（共 {breakdown.eventItems.length} 筆）
              </h3>
            </div>

            {breakdown.eventItems.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-xs text-slate-500">
                此班暫未有比賽項目得分紀錄
              </div>
            ) : (
              <div className="space-y-2">
                {breakdown.eventItems.map((item) => {
                  const rankLabel = getRankBadge(item.finalPos, item.isFinal);
                  const parts: string[] = [];
                  if (item.posScore !== 0) parts.push(`名次 ${item.posScore > 0 ? `+${item.posScore}` : item.posScore}`);
                  if (item.recScore !== 0) parts.push(`破紀錄 +${item.recScore}`);
                  if (item.stdScore !== 0) parts.push(`達標 +${item.stdScore}`);
                  if (item.partScore !== 0) parts.push(`參與 +${item.partScore}`);
                  if (item.absScore !== 0) parts.push(`缺席 ${item.absScore}`);

                  return (
                    <div
                      key={item.id}
                      className={`rounded-2xl border p-3 ${
                        item.isNewRecord
                          ? 'border-amber-300 bg-amber-50/70'
                          : item.isFinal && (item.finalPos ?? 99) <= 3
                            ? 'border-teal-200 bg-teal-50/40'
                            : 'border-slate-200 bg-white'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="text-sm font-extrabold text-slate-900">
                              {item.studentLabel}
                            </span>
                            {rankLabel && (
                              <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[11px] font-extrabold text-amber-900">
                                {rankLabel}
                              </span>
                            )}
                            {item.isNewRecord && (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-300 px-1.5 py-0.5 text-[10px] font-black text-black">
                                <Flame className="h-3 w-3" /> 破紀錄
                              </span>
                            )}
                            {item.isTimedFinal && (
                              <span className="rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                計時決賽
                              </span>
                            )}
                          </div>

                          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-600">
                            <span className="font-semibold text-teal-800">{item.eventName}</span>
                            {item.record && (
                              <span className="font-mono font-bold text-slate-800">
                                成績：{item.record}
                              </span>
                            )}
                            {item.status === 'ABS' && (
                              <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold text-slate-600">
                                缺席
                              </span>
                            )}
                          </div>

                          {item.runnersText && (
                            <div className="mt-1 text-[11px] text-slate-500">
                              跑手：{item.runnersText}
                            </div>
                          )}

                          {parts.length > 0 && (
                            <div className="mt-1.5 flex flex-wrap gap-1">
                              {parts.map((p) => (
                                <span
                                  key={p}
                                  className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600"
                                >
                                  {p}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        <div
                          className={`shrink-0 rounded-xl px-2.5 py-1.5 font-mono text-sm font-black ${
                            item.totalScore > 0
                              ? 'bg-emerald-100 text-emerald-800'
                              : item.totalScore < 0
                                ? 'bg-red-100 text-red-700'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {item.totalScore > 0 ? `+${item.totalScore}` : item.totalScore} 分
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* 服務團隊加分明細 */}
          {breakdown.serviceItems.length > 0 && (
            <div>
              <h3 className="mb-2 flex items-center gap-1.5 text-sm font-extrabold text-slate-800">
                <Users className="h-4 w-4 text-teal-600" />
                服務團隊加分明細（共 {breakdown.serviceItems.length} 筆）
              </h3>
              <div className="space-y-1.5">
                {breakdown.serviceItems.map((s) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-extrabold text-slate-900">{s.studentLabel}</span>
                      <span className="ml-2 text-slate-600">{s.teamName}</span>
                    </div>
                    <span className="font-mono font-black text-emerald-700">+{s.bonusScore} 分</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* 底部關閉按鈕 */}
        <div className="border-t border-slate-200 bg-slate-50 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="w-full rounded-xl bg-teal-600 py-2.5 text-sm font-extrabold text-white hover:bg-teal-700"
          >
            關閉明細
          </button>
        </div>
      </div>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(modalNode, document.body) : modalNode;
};
