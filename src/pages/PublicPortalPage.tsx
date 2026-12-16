import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  CheckCircle2,
  Flame,
  RefreshCw,
  Search,
  Trophy,
} from 'lucide-react';
import { fetchPublicMeet, type PublicMeetPayload } from '../api.ts';
import { isFirebaseEnabled } from '../firebase/config.ts';
import { subscribePublicMeet } from '../firebase/rtdb.ts';

export const PublicPortalPage: React.FC = () => {
  const [data, setData] = useState<PublicMeetPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<'lookup' | 'schedule' | 'standings'>('lookup');
  const [classFilter, setClassFilter] = useState('');
  const [nameQuery, setNameQuery] = useState('');
  const [selectedEventCode, setSelectedEventCode] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetchPublicMeet();
    setData(res);
    setLoading(false);
  }, []);

  useEffect(() => {
    if (isFirebaseEnabled()) {
      const unsub = subscribePublicMeet(
        (payload) => {
          setData(payload);
          setLoading(false);
        },
        () => {
          setLoading(false);
        }
      );
      return () => unsub();
    }
    void load();
    const timer = window.setInterval(() => {
      void load();
    }, 15000);
    return () => window.clearInterval(timer);
  }, [load]);

  const eventMap = useMemo(
    () => new Map((data?.events || []).map((e) => [e.code, e])),
    [data?.events]
  );

  const progMap = useMemo(
    () => new Map((data?.programme || []).map((p) => [p.eventCode, p])),
    [data?.programme]
  );

  const sortedProgramme = useMemo(
    () => [...(data?.programme || [])].sort((a, b) => a.eventNum - b.eventNum),
    [data?.programme]
  );

  const allClasses = useMemo(() => {
    const set = new Set<string>();
    for (const r of data?.laneResults || []) {
      if (r.className) set.add(r.className);
    }
    return [...set].sort();
  }, [data?.laneResults]);

  // 查詢子女賽程與線道（同時支援個人賽與接力賽跑手姓名搜尋！）
  const matchedEntries = useMemo(() => {
    const q = nameQuery.trim().toLowerCase();
    if (!classFilter && !q) return [];
    const results: Array<{
      id: string;
      eventNum: number;
      time: string;
      eventName: string;
      eventType: 'T' | 'F';
      round: string;
      heatNum: number;
      laneNo: number;
      cname: string;
      className: string;
      classNo?: number;
      checkedIn: boolean;
      status: string;
      record: string;
      finalPos?: number;
      isNewRecord: boolean;
      isRelay: boolean;
    }> = [];

    for (const r of data?.laneResults || []) {
      const ev = eventMap.get(r.eventCode);
      const prg = progMap.get(r.eventCode);
      if (!ev) continue;

      if (ev.isRelay && r.runners && r.runners.length > 0) {
        const matchedRunners = r.runners.filter((rn) => {
          const clsOk = !classFilter || rn.className === classFilter;
          const nameOk = !q || rn.cname.toLowerCase().includes(q);
          return clsOk && nameOk;
        });
        for (const rn of matchedRunners) {
          results.push({
            id: `${r.id}_${rn.cname}`,
            eventNum: prg?.eventNum ?? 999,
            time: prg?.time || '—',
            eventName: ev.name,
            eventType: ev.type,
            round: ev.round === 'HEAT' ? '初賽' : '決賽',
            heatNum: r.heatNum,
            laneNo: r.laneNo,
            cname: rn.cname,
            className: rn.className,
            classNo: rn.classNo,
            checkedIn: r.checkedIn,
            status: r.status,
            record: r.record,
            finalPos: r.finalPos,
            isNewRecord: r.isNewRecord,
            isRelay: true,
          });
        }
      } else {
        const clsOk = !classFilter || r.className === classFilter;
        const nameOk =
          !q ||
          r.cname.toLowerCase().includes(q) ||
          `${r.className}(${r.classNo || ''})`.toLowerCase().includes(q);
        if (!clsOk || !nameOk) continue;
        results.push({
          id: r.id,
          eventNum: prg?.eventNum ?? 999,
          time: prg?.time || '—',
          eventName: ev.name,
          eventType: ev.type,
          round: ev.round === 'HEAT' ? '初賽' : '決賽',
          heatNum: r.heatNum,
          laneNo: r.laneNo,
          cname: r.cname,
          className: r.className,
          classNo: r.classNo,
          checkedIn: r.checkedIn,
          status: r.status,
          record: r.record,
          finalPos: r.finalPos,
          isNewRecord: r.isNewRecord,
          isRelay: false,
        });
      }
    }
    return results.sort((a, b) => a.eventNum - b.eventNum || a.className.localeCompare(b.className));
  }, [data?.laneResults, classFilter, nameQuery, eventMap, progMap]);

  // 即時班際總分計算
  const classStandings = useMemo(() => {
    const map = new Map<
      string,
      { className: string; totalScore: number; gold: number; silver: number; bronze: number }
    >();
    for (const r of data?.laneResults || []) {
      const ev = eventMap.get(r.eventCode);
      if (!ev || !ev.classScore || !r.className) continue;
      if (!map.has(r.className)) {
        map.set(r.className, { className: r.className, totalScore: 0, gold: 0, silver: 0, bronze: 0 });
      }
      const c = map.get(r.className)!;
      c.totalScore += r.totalScore || 0;
      const isFinal = ev.round !== 'HEAT';
      if (isFinal && r.finalPos === 1) c.gold++;
      if (isFinal && r.finalPos === 2) c.silver++;
      if (isFinal && r.finalPos === 3) c.bronze++;
    }
    return [...map.values()].sort(
      (a, b) => b.totalScore - a.totalScore || b.gold - a.gold || b.silver - a.silver
    );
  }, [data?.laneResults, eventMap]);

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-sm text-slate-500">
        正在載入運動會即時資訊...
      </div>
    );
  }

  if (!data || !data.enabled || !data.config) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6 text-center">
        <div className="max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h1 className="text-lg font-bold text-slate-900">
            {data?.schoolName || '陸運會即時查詢'}
          </h1>
          <p className="mt-2 text-sm text-slate-500">
            家長公開查詢頁面目前尚未開放，請稍後再試。
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 pb-10">
      {/* 頂部學校橫幅 */}
      <header className="bg-gradient-to-br from-blue-700 via-blue-800 to-slate-900 px-4 py-6 text-white shadow-md">
        <div className="mx-auto max-w-2xl">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-blue-200">
                {data.config.schoolName} · {data.config.schoolYear}
              </div>
              <h1 className="mt-1 text-xl font-extrabold">{data.config.meetTitle}</h1>
              <div className="mt-1 text-xs text-blue-100">
                日期：{data.config.heatsDate}　｜　地點：{data.config.venue}
              </div>
            </div>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex items-center gap-1 rounded-xl bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
            >
              <RefreshCw className="h-3.5 w-3.5" /> 更新
            </button>
          </div>

          {/* 三大導覽分頁 */}
          <div className="mt-4 grid grid-cols-3 gap-2">
            {[
              { id: 'lookup', label: '查子女線道', icon: Search },
              { id: 'schedule', label: '賽程與成績', icon: Calendar },
              { id: 'standings', label: '班際總分榜', icon: Trophy },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id as typeof tab)}
                  className={`flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold transition ${
                    tab === item.id
                      ? 'bg-white text-blue-900 shadow-sm'
                      : 'bg-white/10 text-blue-100 hover:bg-white/20'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-2xl space-y-4 p-4">
        {/* 分頁一：查子女賽程與線道 */}
        {tab === 'lookup' && (
          <div className="space-y-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="mb-2 text-sm font-bold text-slate-900">
                快速查詢子女比賽時間、組別、線道與即時成績
              </div>
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <select
                  value={classFilter}
                  onChange={(e) => setClassFilter(e.target.value)}
                  className="rounded-xl border border-slate-300 px-3 py-2.5 text-sm font-semibold"
                >
                  <option value="">選擇班別（全部）</option>
                  {allClasses.map((c) => (
                    <option key={c} value={c}>
                      {c} 班
                    </option>
                  ))}
                </select>
                <div className="relative sm:col-span-2">
                  <Search className="absolute left-3 top-3 h-4 w-4 text-slate-400" />
                  <input
                    placeholder="輸入學生中文姓名（例如：李明澤）"
                    value={nameQuery}
                    onChange={(e) => setNameQuery(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 py-2.5 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>
              </div>
            </div>

            {!classFilter && !nameQuery.trim() ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-400">
                請選擇班別或輸入學生姓名，系統將即時顯示所有參賽項目、組別、線道與最新成績。
              </div>
            ) : matchedEntries.length === 0 ? (
              <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-400">
                未找到符合條件的參賽紀錄，請確認班別或姓名是否正確。
              </div>
            ) : (
              <div className="space-y-2.5">
                {matchedEntries.map((item) => (
                  <div
                    key={item.id}
                    className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="rounded bg-blue-100 px-2 py-0.5 font-mono text-xs font-bold text-blue-800">
                            {item.time}
                          </span>
                          <span className="text-sm font-extrabold text-slate-900">
                            {item.eventName}
                          </span>
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-slate-700">
                          <span className="font-bold text-slate-900">
                            {item.className}
                            {item.classNo ? `(${item.classNo})` : ''} {item.cname}
                          </span>
                          <span className="rounded-full bg-slate-100 px-2.5 py-0.5 font-bold text-blue-700">
                            {item.eventType === 'F'
                              ? `出場次序 #${item.laneNo}`
                              : item.isRelay
                                ? `第 ${item.laneNo} 線道`
                                : `第 ${item.heatNum} 組 · 第 ${item.laneNo} 線道`}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        {item.record ? (
                          <div>
                            <div className="font-mono text-base font-black text-emerald-700">
                              {item.record}
                            </div>
                            {item.finalPos && (
                              <div className="text-xs font-bold text-amber-700">
                                第 {item.finalPos} 名
                              </div>
                            )}
                            {item.isNewRecord && (
                              <span className="mt-0.5 inline-flex items-center gap-0.5 rounded bg-amber-500 px-1.5 py-0.5 text-[10px] font-bold text-white">
                                <Flame className="h-3 w-3" /> 破紀錄
                              </span>
                            )}
                          </div>
                        ) : item.status === 'ABS' ? (
                          <span className="rounded-full bg-rose-100 px-2.5 py-1 text-xs font-bold text-rose-700">
                            缺席
                          </span>
                        ) : item.checkedIn ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-xs font-bold text-emerald-700">
                            <CheckCircle2 className="h-3.5 w-3.5" /> 已檢錄報到
                          </span>
                        ) : (
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-500">
                            即將比賽
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* 分頁二：賽程時間表與各項名單 */}
        {tab === 'schedule' && (
          <div className="space-y-2.5">
            {sortedProgramme.map((p) => {
              const ev = eventMap.get(p.eventCode);
              if (!ev) return null;
              const rows = (data.laneResults || [])
                .filter((r) => r.eventCode === ev.code)
                .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo);
              const open = selectedEventCode === ev.code;
              return (
                <div
                  key={p.id}
                  className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs"
                >
                  <button
                    type="button"
                    onClick={() => setSelectedEventCode(open ? null : ev.code)}
                    className="flex w-full items-center justify-between px-4 py-3 text-left"
                  >
                    <div>
                      <div className="text-xs font-mono font-bold text-blue-700">
                        #{p.eventNum} · {p.time}
                      </div>
                      <div className="text-sm font-bold text-slate-900">{ev.name}</div>
                    </div>
                    <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                      {rows.length > 0 ? `${rows.length} 人/隊` : '待晉級'}
                    </span>
                  </button>
                  {open && rows.length > 0 && (
                    <div className="border-t border-slate-100 bg-slate-50/70 px-4 py-3 text-xs">
                      <div className="space-y-1.5">
                        {rows.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between rounded-lg bg-white px-3 py-1.5"
                          >
                            <div>
                              <span className="mr-2 font-mono font-bold text-blue-700">
                                {ev.type === 'F' ? `#${r.laneNo}` : `組${r.heatNum}·道${r.laneNo}`}
                              </span>
                              <span className="font-semibold text-slate-900">
                                {r.className} {r.cname}
                              </span>
                            </div>
                            <div className="font-mono font-bold text-emerald-700">
                              {r.record
                                ? `${r.record}${r.finalPos ? ` (第${r.finalPos}名)` : ''}`
                                : r.checkedIn
                                  ? '已報到'
                                  : '—'}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 分頁三：即時班際總分榜 */}
        {tab === 'standings' && (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-base font-bold text-slate-900">即時班際總分排行榜</h2>
            <div className="space-y-2">
              {classStandings.map((c, idx) => (
                <div
                  key={c.className}
                  className={`flex items-center justify-between rounded-xl px-4 py-3 text-sm ${
                    idx === 0
                      ? 'bg-amber-50 font-bold text-amber-950'
                      : 'bg-slate-50 text-slate-800'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 font-black text-amber-600">#{idx + 1}</span>
                    <span className="font-bold">{c.className} 班</span>
                    <span className="text-xs text-slate-500">
                      🥇{c.gold} 🥈{c.silver} 🥉{c.bronze}
                    </span>
                  </div>
                  <span className="font-mono text-base font-black text-blue-700">
                    {c.totalScore} 分
                  </span>
                </div>
              ))}
              {classStandings.length === 0 && (
                <div className="py-8 text-center text-xs text-slate-400">
                  賽事進行中，決賽成績公佈後將即時顯示班際總分！
                </div>
              )}
            </div>
          </div>
        )}

        <p className="pt-2 text-center text-[11px] text-slate-400">
          唯讀即時查詢頁 · 每 15 秒自動更新
        </p>
      </main>
    </div>
  );
};
