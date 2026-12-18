import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  Eye,
  EyeOff,
  Flame,
  Medal,
  RefreshCw,
  Trophy,
  Users,
} from 'lucide-react';
import type { LaneResult, SportEvent, SportsDatabase } from '../types.ts';
import { computeStandings } from '../engine/sportsEngine.ts';
import { isFinalCancelledByRain } from '../utils/roleHelpers.ts';

interface AwardsViewProps {
  db: SportsDatabase;
  operatorName: string;
  liveSyncEnabled?: boolean;
  onToggleLiveSync?: () => void;
  onToggleAwarded: (awardKey: string, awarded: boolean) => void;
  onRefreshAll?: () => void;
}

interface EventAwardCard {
  awardKey: string;
  commandKey: string;
  isTimedFinal?: boolean;
  eventNum: number;
  time: string;
  event: SportEvent;
  isEventCompleted: boolean;
  isCommandHandled: boolean;
  winners: LaneResult[];
  newRecords: LaneResult[];
  medals: { gold: number; silver: number; bronze: number };
}

interface GroupAwardCard {
  awardKey: string;
  category: 'LEVEL_CLASS' | 'OVERALL_CLASS' | 'HOUSE' | 'INDIVIDUAL';
  badge: string;
  title: string;
  rows: Array<{
    rankLabel: string;
    name: string;
    detail: string;
    scoreLabel: string;
  }>;
}

export const AwardsView: React.FC<AwardsViewProps> = ({
  db,
  liveSyncEnabled = true,
  onToggleLiveSync,
  onToggleAwarded,
  onRefreshAll,
}) => {
  const [tab, setTab] = useState<'events' | 'class'>('events');
  const [statusFilter, setStatusFilter] = useState<'pending' | 'awarded' | 'all'>('pending');
  const [showUnreleased, setShowUnreleased] = useState(false);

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

  const handledMap = db.handledAnnouncements || {};
  const awardedMap = db.awardedItems || {};

  // ================= Tab 1：項目頒獎卡片（含決賽／直接決賽，以及雨天小王子定為「計時決賽」的初賽） =================
  const allEventAwardCards = useMemo<EventAwardCard[]>(() => {
    const cards: EventAwardCard[] = [];
    const rainyDecisions = db.rainyPlan?.decisions || {};
    for (const ev of db.events) {
      const isTimedFinal = ev.round === 'HEAT' && rainyDecisions[ev.code]?.mode === 'TIMED_FINAL';
      if (ev.round === 'HEAT' && !isTimedFinal) continue; // 一般初賽不頒獎
      if (isFinalCancelledByRain(ev, db.events, db.rainyPlan)) continue; // 已被雨天取消的決賽不頒獎
      const rows = rowsByEvent.get(ev.code) || [];
      if (rows.length === 0) continue;
      const validOk = rows
        .filter((r) => r.status === 'OK' && r.finalPos !== undefined)
        .sort((a, b) => (a.finalPos || 99) - (b.finalPos || 99));
      if (validOk.length === 0) continue;

      const winners = validOk.filter((r) => (r.finalPos || 99) <= 3);
      if (winners.length === 0) continue;

      const prg = progMap.get(ev.code);
      const isEventCompleted = rows.some((r) => r.locked) || rows.every((r) => r.status !== '');
      const commandKey = `result__${ev.code}`;
      const isCommandHandled = Boolean(handledMap[commandKey]);
      const newRecords = winners.filter((r) => r.isNewRecord);

      // 計算需準備獎牌數（接力賽依跑手人數計算，個人賽為 1）
      const medals = { gold: 0, silver: 0, bronze: 0 };
      for (const w of winners) {
        const qty = ev.isRelay ? Math.max(1, w.runners?.length || 4) : 1;
        if (w.finalPos === 1) medals.gold += qty;
        else if (w.finalPos === 2) medals.silver += qty;
        else if (w.finalPos === 3) medals.bronze += qty;
      }

      cards.push({
        awardKey: `award_event__${ev.code}`,
        commandKey,
        isTimedFinal,
        eventNum: prg?.eventNum ?? 999,
        time: prg?.time || '—',
        event: ev,
        isEventCompleted,
        isCommandHandled,
        winners,
        newRecords,
        medals,
      });
    }
    return cards.sort((a, b) => {
      if (a.isCommandHandled !== b.isCommandHandled) return a.isCommandHandled ? -1 : 1;
      if (a.isEventCompleted !== b.isEventCompleted) return a.isEventCompleted ? -1 : 1;
      return a.eventNum - b.eventNum;
    });
  }, [db.events, db.rainyPlan, handledMap, progMap, rowsByEvent]);

  const releasedEventCards = allEventAwardCards.filter((c) => c.isCommandHandled);
  const unreleasedEventCount = allEventAwardCards.length - releasedEventCards.length;

  const activeEventPool = showUnreleased ? allEventAwardCards : releasedEventCards;
  const eventPendingCount = activeEventPool.filter((c) => !awardedMap[c.awardKey]).length;
  const eventAwardedCount = activeEventPool.filter((c) => Boolean(awardedMap[c.awardKey])).length;

  const visibleEventCards = activeEventPool.filter((c) => {
    const isAwarded = Boolean(awardedMap[c.awardKey]);
    if (statusFilter === 'pending' && isAwarded) return false;
    if (statusFilter === 'awarded' && !isAwarded) return false;
    return true;
  });

  // ================= Tab 2：班際／全場總冠軍頒獎卡片（參考冠軍總榜） =================
  const standings = useMemo(() => computeStandings(db), [db]);

  const groupAwardCards = useMemo<GroupAwardCard[]>(() => {
    const list: GroupAwardCard[] = [];

    // 1. 各年級班際前三名
    const levels = Object.keys(standings.classByLevel).sort();
    for (const lvl of levels) {
      const top3 = (standings.classByLevel[lvl] || [])
        .filter((c) => c.totalScore > 0 || c.gold > 0 || c.silver > 0 || c.bronze > 0)
        .slice(0, 3);
      if (top3.length === 0) continue;
      list.push({
        awardKey: `award_class_level__${lvl}`,
        category: 'LEVEL_CLASS',
        badge: '🏫 班際級別獎',
        title: `${lvl} 班際總冠軍`,
        rows: top3.map((c, i) => ({
          rankLabel: i === 0 ? '🥇 冠軍' : i === 1 ? '🥈 亞軍' : '🥉 季軍',
          name: `${c.className} 班`,
          detail: `🥇${c.gold} 🥈${c.silver} 🥉${c.bronze}`,
          scoreLabel: `${c.totalScore} 分`,
        })),
      });
    }

    // 2. 全場班際總冠軍
    const overallClassTop3 = standings.classStandings
      .filter((c) => c.totalScore > 0)
      .slice(0, 3);
    if (overallClassTop3.length > 0) {
      list.push({
        awardKey: 'award_class_overall',
        category: 'OVERALL_CLASS',
        badge: '🏆 全場總冠軍',
        title: '全場班際總冠軍',
        rows: overallClassTop3.map((c, i) => ({
          rankLabel: i === 0 ? '🥇 總冠軍' : i === 1 ? '🥈 總亞軍' : '🥉 總季軍',
          name: `${c.className} 班`,
          detail: `🥇${c.gold} 🥈${c.silver} 🥉${c.bronze}`,
          scoreLabel: `${c.totalScore} 分`,
        })),
      });
    }

    // 3. 社際總冠軍（若系統有啟用社際計分）
    if (db.config.championshipMode !== 'class') {
      const houseTop = standings.houseStandings.filter((h) => h.totalScore > 0);
      if (houseTop.length > 0) {
        list.push({
          awardKey: 'award_house_overall',
          category: 'HOUSE',
          badge: '🚩 社際總冠軍',
          title: '全場社際總冠軍',
          rows: houseTop.map((h, i) => ({
            rankLabel: i === 0 ? '🥇 冠軍' : i === 1 ? '🥈 亞軍' : i === 2 ? '🥉 季軍' : `第${i + 1}名`,
            name: h.houseName,
            detail: `男 ${h.boysScore} / 女 ${h.girlsScore} · 🥇${h.gold}`,
            scoreLabel: `${h.totalScore} 分`,
          })),
        });
      }
    }

    // 4. 各組男女個人全場冠軍
    const gradeLabels = new Map(db.config.gradeDefinitions.map((g) => [g.code, g.label]));
    const indGroups = new Map<string, typeof standings.individualStandings>();
    for (const ind of standings.individualStandings) {
      if (ind.sex !== 'M' && ind.sex !== 'F') continue;
      const gKey = `${ind.grade}_${ind.sex}`;
      if (!indGroups.has(gKey)) indGroups.set(gKey, []);
      indGroups.get(gKey)!.push(ind);
    }
    for (const [gKey, arr] of [...indGroups.entries()].sort()) {
      const [grade, sex] = gKey.split('_');
      const top3 = arr.slice(0, 3);
      if (top3.length === 0) continue;
      const gLabel = gradeLabels.get(grade) || `${grade}組`;
      list.push({
        awardKey: `award_ind__${gKey}`,
        category: 'INDIVIDUAL',
        badge: '⭐ 個人全場獎',
        title: `${sex === 'M' ? '男子' : '女子'}${gLabel} 個人全場冠軍`,
        rows: top3.map((ind, i) => ({
          rankLabel: i === 0 ? '🥇 冠軍' : i === 1 ? '🥈 亞軍' : '🥉 季軍',
          name: `${ind.className}${ind.classNo ? `(${ind.classNo})` : ''} ${ind.cname}`,
          detail: `🥇${ind.gold} 🥈${ind.silver} 🥉${ind.bronze}`,
          scoreLabel: `${ind.totalScore} 分`,
        })),
      });
    }

    return list;
  }, [db.config.championshipMode, db.config.gradeDefinitions, standings]);

  const groupPendingCount = groupAwardCards.filter((c) => !awardedMap[c.awardKey]).length;
  const groupAwardedCount = groupAwardCards.filter((c) => Boolean(awardedMap[c.awardKey])).length;

  const visibleGroupCards = groupAwardCards.filter((c) => {
    const isAwarded = Boolean(awardedMap[c.awardKey]);
    if (statusFilter === 'pending' && isAwarded) return false;
    if (statusFilter === 'awarded' && !isAwarded) return false;
    return true;
  });

  // 全場頒獎與賽事完成度統計（固定分母：全場所有單項決賽＋班際／總冠軍獎項，並完美相容雨天計時決賽）
  const totalEventAwards = useMemo(() => {
    let count = 0;
    const rainyDecisions = db.rainyPlan?.decisions || {};
    for (const ev of db.events) {
      if (ev.round === 'FINAL') {
        // 每個有對應初賽的決賽（無論走正常決賽或雨天改初賽計時）固定計為 1 個獎項
        const hasLinkedHeatWithRows = db.events.some(
          (h) =>
            h.round === 'HEAT' &&
            h.linkedFinalCode === ev.code &&
            (rowsByEvent.get(h.code)?.length || 0) > 0
        );
        if (hasLinkedHeatWithRows || (rowsByEvent.get(ev.code)?.length || 0) > 0) {
          count += 1;
        }
      } else if (ev.round === 'DIRECT_FINAL') {
        if ((rowsByEvent.get(ev.code)?.length || 0) > 0) {
          count += 1;
        }
      } else if (
        ev.round === 'HEAT' &&
        !ev.linkedFinalCode &&
        rainyDecisions[ev.code]?.mode === 'TIMED_FINAL'
      ) {
        count += 1;
      }
    }
    return count;
  }, [db.events, db.rainyPlan, rowsByEvent]);

  // 班際／總冠軍預期獎項數（開賽前即可依現有年級班別算出，不隨分數尚未錄入而變 0）
  const expectedClassGroupAwards = useMemo(() => {
    const levelSet = new Set<string>();
    for (const s of db.students) {
      if ((s.status || 'ACTIVE') !== 'ACTIVE') continue;
      const lvl = s.clsLvl || (s.className?.match(/^\d/) ? `P${s.className[0]}` : '');
      if (lvl) levelSet.add(lvl);
    }
    let total = levelSet.size; // 各年級班際冠軍
    if (levelSet.size > 0) total += 1; // 全場班際總冠軍
    if (db.config.championshipMode !== 'class' && (db.config.houses?.length || 0) > 0) {
      total += 1; // 社際總冠軍
    }
    return Math.max(total, groupAwardCards.length);
  }, [db.config.championshipMode, db.config.houses, db.students, groupAwardCards.length]);

  const totalAwardedEvents = allEventAwardCards.filter((c) => Boolean(awardedMap[c.awardKey])).length;
  const totalAllAwards = totalEventAwards + expectedClassGroupAwards;
  const totalAllAwarded = totalAwardedEvents + groupAwardedCount;
  const awardCompletionPct =
    totalAllAwards > 0 ? Math.min(100, Math.round((totalAllAwarded / totalAllAwards) * 100)) : 0;

  const totalLanes = db.laneResults.length;
  const doneLanes = db.laneResults.filter((r) => r.status !== '').length;
  const meetProgressPct = totalLanes > 0 ? Math.round((doneLanes / totalLanes) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* 頒獎台頂部完成度總覽卡 */}
      <div className="rounded-3xl bg-gradient-to-r from-teal-700 via-teal-600 to-amber-600 p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-bold">
              <Award className="h-3.5 w-3.5" /> 頒獎組即時指揮台
            </div>
            <h2 className="mt-1.5 text-2xl font-extrabold">頒獎名單 News Feed & 完成度</h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onToggleLiveSync && (
              <button
                type="button"
                onClick={onToggleLiveSync}
                className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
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
                {liveSyncEnabled ? '即時更新中（點此暫停）' : '已暫停更新（點此恢復）'}
              </button>
            )}
            {onRefreshAll && (
              <button
                type="button"
                onClick={onRefreshAll}
                className="inline-flex items-center gap-1.5 rounded-xl bg-white/15 px-3.5 py-2 text-xs font-bold text-white hover:bg-white/25"
              >
                <RefreshCw className="h-3.5 w-3.5" /> 立即刷新
              </button>
            )}
          </div>
        </div>

        {/* 頂部關鍵指標：完成度、已頒獎、待頒獎 */}
        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl bg-white/15 p-3 backdrop-blur-xs">
            <div className="text-[11px] text-teal-50">頒獎完成度</div>
            <div className="mt-0.5 text-2xl font-black text-amber-200">{awardCompletionPct}%</div>
          </div>
          <div className="rounded-2xl bg-white/15 p-3 backdrop-blur-xs">
            <div className="text-[11px] text-teal-50">已頒獎（項目＋班際）</div>
            <div className="mt-0.5 text-2xl font-black text-emerald-200">
              {totalAllAwarded} / {totalAllAwards}
            </div>
            <div className="mt-0.5 text-[10px] text-teal-100">
              項目 {totalAwardedEvents}/{totalEventAwards} · 班際 {groupAwardedCount}/{expectedClassGroupAwards}
            </div>
          </div>
          <div className="rounded-2xl bg-white/15 p-3 backdrop-blur-xs">
            <div className="text-[11px] text-teal-50">待頒獎（司令台已放行）</div>
            <div className="mt-0.5 text-2xl font-black text-white">
              {releasedEventCards.filter((c) => !awardedMap[c.awardKey]).length}
            </div>
          </div>
          <div className="rounded-2xl bg-white/15 p-3 backdrop-blur-xs">
            <div className="text-[11px] text-teal-50">全場賽事錄入進度</div>
            <div className="mt-0.5 text-2xl font-black">{meetProgressPct}%</div>
          </div>
        </div>

        {/* 進度條 */}
        <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-amber-300 transition-all"
            style={{ width: `${awardCompletionPct}%` }}
          />
        </div>

        {/* 兩大 Tab：項目（首頁） / 班際 */}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setTab('events')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              tab === 'events'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <Medal className="h-3.5 w-3.5" />
            項目頒獎
            {eventPendingCount > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                {eventPendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('class')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              tab === 'class'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" />
            班際／總冠軍
            {groupPendingCount > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                {groupPendingCount}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* ================= Tab 1：單項成績頒獎 News Feed ================= */}
      {tab === 'events' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['pending', `待頒獎 (${eventPendingCount})`],
                  ['awarded', `已頒獎 (${eventAwardedCount})`],
                  ['all', `全部 (${activeEventPool.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    statusFilter === key
                      ? 'bg-teal-600 text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {unreleasedEventCount > 0 && (
              <button
                type="button"
                onClick={() => setShowUnreleased((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition ${
                  showUnreleased
                    ? 'border-amber-400 bg-amber-50 text-amber-900'
                    : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
                }`}
              >
                {showUnreleased ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                {showUnreleased
                  ? `隱藏司令台未處理項目 (${unreleasedEventCount})`
                  : `查看司令台尚未處理項目 (${unreleasedEventCount})`}
              </button>
            )}
          </div>

          {visibleEventCards.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              {statusFilter === 'pending'
                ? unreleasedEventCount > 0 && !showUnreleased
                  ? `目前司令台已放行的項目均已頒獎（另有 ${unreleasedEventCount} 項等待司令台確認公佈）`
                  : '目前沒有待頒獎的項目 🎉'
                : '尚無符合條件的項目頒獎記錄'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {visibleEventCards.map((card) => {
                const awarded = awardedMap[card.awardKey];
                return (
                  <div
                    key={card.awardKey}
                    className={`rounded-2xl border-2 bg-white p-4 shadow-xs transition ${
                      awarded
                        ? 'border-slate-200 opacity-70'
                        : card.isCommandHandled
                          ? 'border-amber-300'
                          : 'border-dashed border-amber-400 bg-amber-50/20'
                    }`}
                  >
                    {/* 卡片頂部：標題 + 「已頒獎」按鈕 */}
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-bold text-teal-800">
                            #{card.eventNum} {card.time}
                          </span>
                          {card.isTimedFinal && (
                            <span className="rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] font-extrabold text-white">
                              🔵 計時決賽
                            </span>
                          )}
                          {card.isCommandHandled ? (
                            <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              ✓ 司令台已確認
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold text-black">
                              <AlertTriangle className="h-3 w-3" /> 司令台未按已處理
                            </span>
                          )}
                          {card.isEventCompleted ? (
                            <span className="rounded-md bg-teal-50 px-1.5 py-0.5 text-[10px] font-bold text-teal-800">
                              已完成賽事
                            </span>
                          ) : (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              ⏳ 錄入中
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
                          {card.event.name}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleAwarded(card.awardKey, !awarded)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                          awarded
                            ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                            : 'bg-teal-600 text-white shadow-xs hover:bg-teal-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {awarded ? '已頒獎（復原）' : '已頒獎'}
                      </button>
                    </div>

                    {/* 需準備獎牌數量提示 */}
                    <div className="mt-2 flex flex-wrap items-center gap-2 rounded-xl bg-amber-50/80 px-3 py-1.5 text-xs font-bold text-amber-950">
                      <span>需準備獎牌：</span>
                      {card.medals.gold > 0 && <span>🥇×{card.medals.gold}</span>}
                      {card.medals.silver > 0 && <span>🥈×{card.medals.silver}</span>}
                      {card.medals.bronze > 0 && <span>🥉×{card.medals.bronze}</span>}
                      {card.event.isRelay && (
                        <span className="text-[11px] font-normal text-amber-800">（接力賽依跑手人數）</span>
                      )}
                    </div>

                    {card.newRecords.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-300 px-3 py-1.5 text-xs font-black text-black">
                        <Flame className="h-4 w-4 text-amber-800" />
                        破大會紀錄！（原紀錄 {card.event.record || '—'}）
                      </div>
                    )}

                    {/* 得獎名單 */}
                    <div className="mt-2.5 space-y-1.5">
                      {card.winners.map((w) => (
                        <div
                          key={w.id}
                          className={`rounded-xl px-3 py-2 text-xs ${
                            w.isNewRecord
                              ? 'bg-amber-200 font-bold text-black'
                              : 'bg-slate-50 text-slate-900'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <span className="font-black text-teal-800">
                                {w.finalPos === 1
                                  ? '🥇 冠軍'
                                  : w.finalPos === 2
                                    ? '🥈 亞軍'
                                    : '🥉 季軍'}
                              </span>
                              <span className="font-extrabold">
                                {w.className}
                                {w.classNo ? `(${w.classNo})` : ''} {w.cname}
                              </span>
                            </div>
                            <span className="font-mono font-bold text-black">{w.record}</span>
                          </div>
                          {card.event.isRelay && w.runners && w.runners.length > 0 && (
                            <div className="mt-1 flex flex-wrap items-center gap-1 text-[11px] text-slate-600">
                              <Users className="h-3 w-3 text-teal-600" />
                              {w.runners.map((rn, idx) => (
                                <span
                                  key={`${rn.cname}_${idx}`}
                                  className="rounded bg-white px-1.5 py-0.5 font-semibold ring-1 ring-slate-200"
                                >
                                  {rn.cname}
                                  {rn.classNo ? `(${rn.classNo})` : ''}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>

                    {awarded && (
                      <div className="mt-2 text-right text-[11px] text-slate-400">
                        已由 {awarded.awardedBy} 標記已頒獎
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ================= Tab 2：班際／社際／全場總冠軍頒獎 ================= */
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  ['pending', `待頒獎 (${groupPendingCount})`],
                  ['awarded', `已頒獎 (${groupAwardedCount})`],
                  ['all', `全部 (${groupAwardCards.length})`],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setStatusFilter(key)}
                  className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                    statusFilter === key
                      ? 'bg-teal-600 text-white'
                      : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-xs font-semibold text-slate-500">
              全場賽事完成度：<strong className="text-teal-700">{meetProgressPct}%</strong>
              {meetProgressPct < 100 && '（建議達 100% 後再頒發班際總冠軍）'}
            </span>
          </div>

          {visibleGroupCards.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              {statusFilter === 'pending'
                ? '目前沒有待頒發的班際／總冠軍項目 🎉'
                : '尚無符合條件的班際頒獎記錄'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {visibleGroupCards.map((card) => {
                const awarded = awardedMap[card.awardKey];
                return (
                  <div
                    key={card.awardKey}
                    className={`rounded-2xl border-2 bg-white p-4 shadow-xs transition ${
                      awarded ? 'border-slate-200 opacity-70' : 'border-teal-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="rounded-md bg-teal-50 px-2 py-0.5 text-[11px] font-extrabold text-teal-800">
                          {card.badge}
                        </span>
                        <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
                          {card.title}
                        </h3>
                      </div>
                      <button
                        type="button"
                        onClick={() => onToggleAwarded(card.awardKey, !awarded)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3.5 py-2 text-xs font-extrabold transition ${
                          awarded
                            ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                            : 'bg-teal-600 text-white shadow-xs hover:bg-teal-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {awarded ? '已頒獎（復原）' : '已頒獎'}
                      </button>
                    </div>

                    <div className="mt-3 space-y-1.5">
                      {card.rows.map((r, idx) => (
                        <div
                          key={`${card.awardKey}_${idx}`}
                          className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2 text-xs"
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-black text-teal-800">{r.rankLabel}</span>
                            <span className="font-extrabold text-slate-900">{r.name}</span>
                            <span className="text-[11px] text-slate-500">{r.detail}</span>
                          </div>
                          <span className="font-mono font-extrabold text-teal-800">
                            {r.scoreLabel}
                          </span>
                        </div>
                      ))}
                    </div>

                    {awarded && (
                      <div className="mt-2 text-right text-[11px] text-slate-400">
                        已由 {awarded.awardedBy} 標記已頒獎
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
