import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Flame,
  Megaphone,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import type { LaneResult, SportEvent, SportsDatabase } from '../types.ts';
import { getScoreCellColorClass, isFinalCancelledByRain } from '../utils/roleHelpers.ts';

interface CommandDeskViewProps {
  db: SportsDatabase;
  operatorName: string;
  liveSyncEnabled?: boolean;
  onToggleLiveSync?: () => void;
  onToggleHandled: (announcementKey: string, handled: boolean) => void;
  onRefreshAll?: () => void;
}

interface AnnouncementItem {
  key: string;
  kind: 'RESULT' | 'FINALISTS';
  isTimedFinal?: boolean;
  eventNum: number;
  time: string;
  event: SportEvent;
  isEventCompleted: boolean;
  rows: LaneResult[];
  newRecords: LaneResult[];
}

export const CommandDeskView: React.FC<CommandDeskViewProps> = ({
  db,
  liveSyncEnabled = true,
  onToggleLiveSync,
  onToggleHandled,
  onRefreshAll,
}) => {
  const [tab, setTab] = useState<'announcements' | 'overview'>('announcements');
  const [annFilter, setAnnFilter] = useState<'pending' | 'handled' | 'all'>('pending');
  const [search, setSearch] = useState('');
  const [expandedCode, setExpandedCode] = useState<string | null>(null);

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
  const rainyActive = Boolean(db.rainyPlan?.active);
  const rainyDecisions = db.rainyPlan?.decisions || {};

  // 自動彙整「成績公佈」與「決賽名單公佈」消息（支援雨天小王子介入審批分流）
  const announcements = useMemo<AnnouncementItem[]>(() => {
    const items: AnnouncementItem[] = [];
    const numLanes = db.config.numLanes || 8;

    for (const ev of db.events) {
      // 若該決賽已被雨天小王子取消（改由初賽計時決出名次），不重複出現在公佈清單
      if (isFinalCancelledByRain(ev, db.events, db.rainyPlan)) continue;

      const rows = rowsByEvent.get(ev.code) || [];
      if (rows.length === 0) continue;
      const validOk = rows
        .filter((r) => r.status === 'OK' && r.finalPos !== undefined)
        .sort((a, b) => (a.finalPos || 99) - (b.finalPos || 99));
      if (validOk.length === 0) continue;

      const prg = progMap.get(ev.code);
      const isEventCompleted = rows.some((r) => r.locked) || rows.every((r) => r.status !== '');
      const newRecords = validOk.filter((r) => r.isNewRecord);

      if (ev.round === 'HEAT') {
        const decision = rainyDecisions[ev.code];
        if (ev.type === 'T' && decision?.mode === 'TIMED_FINAL') {
          // 雨天小王子決定「以計時成績為決賽成績」：冠亞季軍直接作為成績公佈，並以藍色脈衝邊框標示！
          const top3 = validOk.filter((r) => (r.finalPos || 99) <= 3);
          items.push({
            key: `result__${ev.code}`,
            kind: 'RESULT',
            isTimedFinal: true,
            eventNum: prg?.eventNum ?? 999,
            time: prg?.time || '—',
            event: ev,
            isEventCompleted,
            rows: top3.length > 0 ? top3 : validOk.slice(0, 3),
            newRecords,
          });
          continue;
        }
        // 當「啟用雨天計時方案」開啟中，徑賽初賽須等「雨天小王子」按決定後才送來司令台
        if (ev.type === 'T' && rainyActive && decision?.mode !== 'FINAL') {
          continue;
        }
        // 初賽：產生「決賽名單公佈」消息（顯示晉級前 numLanes 名）
        const qualifiers = validOk.slice(0, numLanes);
        items.push({
          key: `finalists__${ev.code}`,
          kind: 'FINALISTS',
          eventNum: prg?.eventNum ?? 999,
          time: prg?.time || '—',
          event: ev,
          isEventCompleted,
          rows: qualifiers,
          newRecords,
        });
      } else {
        // 決賽／直接決賽：產生「成績公佈」消息（顯示前三名）
        const top3 = validOk.filter((r) => (r.finalPos || 99) <= 3);
        items.push({
          key: `result__${ev.code}`,
          kind: 'RESULT',
          eventNum: prg?.eventNum ?? 999,
          time: prg?.time || '—',
          event: ev,
          isEventCompleted,
          rows: top3.length > 0 ? top3 : validOk.slice(0, 3),
          newRecords,
        });
      }
    }

    return items.sort((a, b) => {
      // 已完成賽事優先排前面，再依項目號排序
      if (a.isEventCompleted !== b.isEventCompleted) return a.isEventCompleted ? -1 : 1;
      return a.eventNum - b.eventNum;
    });
  }, [db.config.numLanes, db.events, db.rainyPlan, progMap, rainyActive, rainyDecisions, rowsByEvent]);

  const pendingCount = announcements.filter((a) => !handledMap[a.key]).length;
  const handledCount = announcements.length - pendingCount;

  const visibleAnnouncements = announcements.filter((a) => {
    const isHandled = Boolean(handledMap[a.key]);
    if (annFilter === 'pending' && isHandled) return false;
    if (annFilter === 'handled' && !isHandled) return false;
    return true;
  });

  // 全場項目完成度統計
  const eventOverview = useMemo(() => {
    const q = search.trim().toLowerCase();
    return [...db.events]
      .map((ev) => {
        const rows = (rowsByEvent.get(ev.code) || []).sort(
          (a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo
        );
        const total = rows.length;
        const checkedIn = rows.filter(
          (r) => r.checkedIn || r.status === 'OK' || r.status === 'ABS' || r.status === 'DNS'
        ).length;
        const recorded = rows.filter((r) => r.status !== '').length;
        const absent = rows.filter((r) => r.status === 'ABS' || r.status === 'DNS').length;
        const completed = rows.some((r) => r.locked);
        const prg = progMap.get(ev.code);
        return {
          ev,
          rows,
          total,
          checkedIn,
          recorded,
          absent,
          completed,
          eventNum: prg?.eventNum ?? 999,
          time: prg?.time || '—',
        };
      })
      .filter((item) => {
        if (!q) return true;
        return `${item.ev.code} ${item.ev.name}`.toLowerCase().includes(q);
      })
      .sort((a, b) => a.eventNum - b.eventNum);
  }, [db.events, progMap, rowsByEvent, search]);

  const totalEventsWithLanes = eventOverview.filter((e) => e.total > 0).length;
  const completedEventsCount = eventOverview.filter(
    (e) => e.total > 0 && (e.completed || e.recorded === e.total)
  ).length;
  const totalLanes = db.laneResults.length;
  const doneLanes = db.laneResults.filter((r) => r.status !== '').length;
  const overallPct = totalLanes > 0 ? Math.round((doneLanes / totalLanes) * 100) : 0;

  return (
    <div className="space-y-4">
      {/* 雨天小王子介入提示：藍色方格 */}
      {rainyActive && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border-2 border-blue-500 bg-blue-600 px-4 py-3 text-white shadow-md">
          <div className="flex items-center gap-2.5">
            <CloudRain className="h-5 w-5 shrink-0 text-sky-200" />
            <span className="text-sm font-black tracking-wide">(雨天小王子介入)</span>
            <span className="text-xs text-blue-100">
              目前啟用雨天計時方案：徑賽初賽將先由雨天小王子決定「晉級決賽」或「計時決賽」後才送來司令台。
            </span>
          </div>
        </div>
      )}

      {/* 司令台頂部總覽卡 */}
      <div className="rounded-3xl bg-gradient-to-r from-teal-700 to-teal-600 p-5 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-0.5 text-xs font-bold">
              <Megaphone className="h-3.5 w-3.5" /> 司令台總控中心
            </div>
            <h2 className="mt-1.5 text-2xl font-extrabold">全場數據總覽 & 成績／決賽公佈消息</h2>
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
                title="司儀唸名單時可暫停自動更新，避免畫面跳動"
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

        <div className="mt-4 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-teal-100">待公佈消息</div>
            <div className="mt-0.5 text-2xl font-black text-amber-300">{pendingCount}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-teal-100">已完成項目</div>
            <div className="mt-0.5 text-2xl font-black">
              {completedEventsCount} / {totalEventsWithLanes}
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-teal-100">全場錄入進度</div>
            <div className="mt-0.5 text-2xl font-black">{overallPct}%</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-3">
            <div className="text-[11px] text-teal-100">已處理播報</div>
            <div className="mt-0.5 text-2xl font-black text-emerald-200">{handledCount}</div>
          </div>
        </div>

        {/* 分頁切換 */}
        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={() => setTab('announcements')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              tab === 'announcements'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <Megaphone className="h-3.5 w-3.5" />
            公佈消息中心
            {pendingCount > 0 && (
              <span className="rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-black text-slate-950">
                {pendingCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setTab('overview')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-extrabold transition ${
              tab === 'overview'
                ? 'bg-white text-teal-900 shadow-xs'
                : 'bg-white/15 text-white hover:bg-white/25'
            }`}
          >
            <Trophy className="h-3.5 w-3.5" /> 全場完成度與所有數據
          </button>
        </div>
      </div>

      {tab === 'announcements' ? (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['pending', `待處理 (${pendingCount})`],
                ['handled', `已處理 (${handledCount})`],
                ['all', `全部 (${announcements.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setAnnFilter(key)}
                className={`rounded-full px-3.5 py-1.5 text-xs font-bold transition ${
                  annFilter === key
                    ? 'bg-teal-600 text-white'
                    : 'bg-white text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {visibleAnnouncements.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
              {annFilter === 'pending'
                ? '目前沒有待處理的成績或決賽公佈消息 🎉'
                : '尚無符合條件的公佈消息'}
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {visibleAnnouncements.map((item) => {
                const handled = handledMap[item.key];
                return (
                  <div
                    key={item.key}
                    className={`rounded-2xl border-2 bg-white p-4 shadow-xs transition ${
                      handled
                        ? 'border-slate-200 opacity-70'
                        : item.isTimedFinal
                          ? 'blue-pulse-card bg-blue-50/20'
                          : item.kind === 'RESULT'
                            ? 'border-teal-300'
                            : 'border-sky-300'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`rounded-md px-2 py-0.5 text-[11px] font-extrabold ${
                              item.isTimedFinal
                                ? 'bg-blue-600 text-white'
                                : item.kind === 'RESULT'
                                  ? 'bg-teal-100 text-teal-900'
                                  : 'bg-sky-100 text-sky-900'
                            }`}
                          >
                            {item.isTimedFinal
                              ? '🔵 計時賽成績公佈（決賽取消）'
                              : item.kind === 'RESULT'
                                ? '🏆 成績公佈'
                                : '📣 決賽名單公佈'}
                          </span>
                          <span className="font-mono text-xs text-slate-500">
                            #{item.eventNum} {item.time}
                          </span>
                          {item.isEventCompleted ? (
                            <span className="rounded-md bg-emerald-100 px-1.5 py-0.5 text-[10px] font-bold text-emerald-800">
                              已完成賽事
                            </span>
                          ) : (
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">
                              進行中（部分成績）
                            </span>
                          )}
                        </div>
                        <h3 className="mt-1.5 text-base font-extrabold text-slate-900">
                          {item.event.name}
                        </h3>
                      </div>

                      <button
                        type="button"
                        onClick={() => onToggleHandled(item.key, !handled)}
                        className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                          handled
                            ? 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                            : 'bg-teal-600 text-white hover:bg-teal-700'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {handled ? '已處理（復原）' : '標記已處理'}
                      </button>
                    </div>

                    {item.newRecords.length > 0 && (
                      <div className="mt-2 flex items-center gap-1.5 rounded-xl bg-amber-200 px-3 py-1.5 text-xs font-black text-black">
                        <Flame className="h-4 w-4 text-amber-700" />
                        破大會紀錄！原紀錄 {item.event.record || '—'}
                      </div>
                    )}

                    <div className="mt-3 space-y-1.5">
                      {item.rows.map((r, idx) => (
                        <div
                          key={r.id}
                          className={`flex items-center justify-between rounded-xl px-3 py-1.5 text-xs ${
                            r.isNewRecord
                              ? 'bg-amber-200 text-black font-bold'
                              : 'bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="flex items-center gap-2">
                            <span className="font-black text-teal-800">
                              {item.kind === 'RESULT'
                                ? r.finalPos === 1
                                  ? '🥇 第1名'
                                  : r.finalPos === 2
                                    ? '🥈 第2名'
                                    : r.finalPos === 3
                                      ? '🥉 第3名'
                                      : `第${r.finalPos}名`
                                : `晉級 #${idx + 1}`}
                            </span>
                            <span className="font-bold">
                              {r.className}
                              {r.classNo ? `(${r.classNo})` : ''} {r.cname}
                            </span>
                          </div>
                          <span className="font-mono font-bold text-black">{r.record}</span>
                        </div>
                      ))}
                    </div>

                    {handled && (
                      <div className="mt-2 text-right text-[11px] text-slate-400">
                        已由 {handled.handledBy} 標記處理
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : (
        /* ================= 分頁二：全場完成度與所有數據總覽 ================= */
        <div className="space-y-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="搜尋任何項目以檢視完整點名與成績數據..."
              className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>

          <div className="space-y-2">
            {eventOverview.map((item) => {
              const isOpen = expandedCode === item.ev.code;
              const pct = item.total > 0 ? Math.round((item.recorded / item.total) * 100) : 0;
              return (
                <div
                  key={item.ev.code}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xs"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedCode(isOpen ? null : item.ev.code)}
                    className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left hover:bg-slate-50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded bg-teal-50 px-1.5 py-0.5 font-mono text-xs font-bold text-teal-800">
                          #{item.eventNum} {item.time}
                        </span>
                        <span className="font-extrabold text-slate-900">{item.ev.name}</span>
                        {item.completed && (
                          <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                            已完成賽事
                          </span>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-500">
                        <span>點名：{item.checkedIn}/{item.total}</span>
                        <span>錄入：{item.recorded}/{item.total} ({pct}%)</span>
                        {item.absent > 0 && <span className="text-rose-600">缺席：{item.absent}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <div className="hidden h-2 w-24 overflow-hidden rounded-full bg-slate-100 sm:block">
                        <div className="h-full bg-teal-500" style={{ width: `${pct}%` }} />
                      </div>
                      {isOpen ? (
                        <ChevronUp className="h-4 w-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="border-t border-slate-100 bg-slate-50/50 p-3">
                      {item.rows.length === 0 ? (
                        <div className="text-center text-xs text-slate-400">尚未編排線道</div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500">
                                <th className="px-2 py-1.5">組/道</th>
                                <th className="px-2 py-1.5">班別</th>
                                <th className="px-2 py-1.5">姓名</th>
                                <th className="px-2 py-1.5">報到</th>
                                <th className="px-2 py-1.5">成績</th>
                                <th className="px-2 py-1.5">名次</th>
                                <th className="px-2 py-1.5">得分</th>
                                <th className="px-2 py-1.5">備註</th>
                              </tr>
                            </thead>
                            <tbody>
                              {item.rows.map((r) => (
                                <tr
                                  key={r.id}
                                  className={`border-b border-slate-100 ${
                                    r.status === 'ABS' || r.status === 'DNS'
                                      ? 'bg-slate-100 text-slate-400 grayscale'
                                      : 'bg-white'
                                  }`}
                                >
                                  <td className="px-2 py-1.5 font-mono">
                                    H{r.heatNum}-L{r.laneNo}
                                  </td>
                                  <td className="px-2 py-1.5">
                                    {r.className}
                                    {r.classNo ? `(${r.classNo})` : ''}
                                  </td>
                                  <td className="px-2 py-1.5 font-bold">{r.cname}</td>
                                  <td className="px-2 py-1.5">
                                    {r.status === 'ABS' || r.status === 'DNS'
                                      ? '缺席'
                                      : r.checkedIn || r.status === 'OK'
                                        ? '✓'
                                        : '—'}
                                  </td>
                                  <td className="px-2 py-1.5">
                                    <span
                                      className={`inline-block rounded border px-2 py-0.5 font-mono ${getScoreCellColorClass(
                                        r
                                      )}`}
                                    >
                                      {r.status === 'DQ' ? '犯規' : r.record || '—'}
                                    </span>
                                  </td>
                                  <td className="px-2 py-1.5 font-bold">
                                    {r.finalPos ? `第 ${r.finalPos} 名` : '—'}
                                  </td>
                                  <td className="px-2 py-1.5 font-mono">{r.totalScore || 0}</td>
                                  <td className="px-2 py-1.5 text-slate-500">{r.remarks || ''}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
