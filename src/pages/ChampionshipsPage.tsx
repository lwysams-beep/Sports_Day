import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  ChevronRight,
  Flame,
  Maximize2,
  Medal,
  Minimize2,
  Trophy,
  Users,
} from 'lucide-react';
import type { SportsDatabase } from '../types.ts';
import { computeStandings } from '../engine/sportsEngine.ts';
import { downloadTextFile } from '../api.ts';
import { ClassScoreBreakdownModal } from '../components/ClassScoreBreakdownModal.tsx';

interface ChampionshipsPageProps {
  db: SportsDatabase;
}

export const ChampionshipsPage: React.FC<ChampionshipsPageProps> = ({ db }) => {
  const [tab, setTab] = useState<'class' | 'house' | 'individual' | 'winners' | 'records'>('class');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [sexFilter, setSexFilter] = useState('ALL');
  const [kioskMode, setKioskMode] = useState(false);
  const [kioskSlide, setKioskSlide] = useState(0);
  const [inspectClassName, setInspectClassName] = useState<string | null>(null);

  const standings = useMemo(() => computeStandings(db), [db]);

  // 大螢幕展示自動輪播
  useEffect(() => {
    if (!kioskMode) return;
    const timer = setInterval(() => {
      setKioskSlide((s) => (s + 1) % 3);
    }, 8000);
    return () => clearInterval(timer);
  }, [kioskMode]);

  const filteredIndividuals = useMemo(
    () =>
      standings.individualStandings.filter((ind) => {
        if (gradeFilter !== 'ALL' && ind.grade !== gradeFilter) return false;
        if (sexFilter !== 'ALL' && ind.sex !== sexFilter) return false;
        return true;
      }),
    [standings.individualStandings, gradeFilter, sexFilter]
  );

  const handleExportWinnersCsv = () => {
    const header = '項目編號,項目名稱,名次,班別,姓名,運動員編號,成績,總分,備註';
    const lines = standings.winnersList.map(
      (w) =>
        `${w.eventCode},"${w.eventName}",${w.finalPos},${w.className},"${w.cname}",${w.athleteNo},${w.record},${w.totalScore},"${w.remarks}"`
    );
    downloadTextFile(`陸運會得獎名單_${db.config.schoolYear}.csv`, [header, ...lines].join('\n'));
  };

  if (kioskMode) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col bg-slate-950 p-8 text-white">
        <div className="mb-6 flex items-center justify-between border-b border-slate-800 pb-4">
          <div>
            <div className="text-sm font-semibold text-amber-400">{db.config.schoolName}</div>
            <h1 className="text-3xl font-extrabold tracking-tight">
              {db.config.meetTitle} — 即時成績公佈大螢幕
            </h1>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex gap-1.5">
              {['班際總積分', '各年級冠軍與個人榜', '破紀錄榮譽榜'].map((label, idx) => (
                <button
                  key={label}
                  onClick={() => setKioskSlide(idx)}
                  className={`rounded-lg px-3 py-1.5 text-xs font-bold ${
                    kioskSlide === idx ? 'bg-amber-400 text-slate-950' : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <button
              onClick={() => setKioskMode(false)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-slate-800 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
            >
              <Minimize2 className="h-4 w-4" /> 離開大螢幕
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto">
          {kioskSlide === 0 && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
              {standings.classStandings.slice(0, 12).map((c, idx) => (
                <div
                  key={c.className}
                  className={`rounded-2xl border p-5 ${
                    idx === 0
                      ? 'border-amber-400 bg-amber-500/15'
                      : idx === 1
                        ? 'border-slate-400 bg-slate-800'
                        : idx === 2
                          ? 'border-orange-400/70 bg-orange-500/10'
                          : 'border-slate-800 bg-slate-900'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-2xl font-black text-amber-400">#{idx + 1}</span>
                    <span className="rounded-full bg-slate-800 px-3 py-1 text-xs font-bold text-slate-300">
                      {c.clsLvl}
                    </span>
                  </div>
                  <div className="mt-2 text-3xl font-extrabold">{c.className} 班</div>
                  <div className="mt-3 text-4xl font-black text-emerald-400">
                    {c.totalScore} <span className="text-base font-medium text-slate-400">分</span>
                  </div>
                  <div className="mt-3 flex gap-3 text-xs text-slate-300">
                    <span>🥇 {c.gold}</span>
                    <span>🥈 {c.silver}</span>
                    <span>🥉 {c.bronze}</span>
                    {c.newRecords > 0 && <span className="text-amber-300">🔥 破紀錄 {c.newRecords}</span>}
                  </div>
                </div>
              ))}
            </div>
          )}

          {kioskSlide === 1 && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
                <h2 className="mb-4 text-xl font-bold text-amber-400">個人全場積分前 10 名</h2>
                <div className="space-y-2.5">
                  {standings.individualStandings.slice(0, 10).map((ind, i) => (
                    <div
                      key={ind.studentId}
                      className="flex items-center justify-between rounded-xl bg-slate-800/80 px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-7 text-lg font-black text-amber-400">#{i + 1}</span>
                        <div>
                          <div className="font-bold">
                            {ind.cname} <span className="text-sm text-slate-400">({ind.className})</span>
                          </div>
                          <div className="text-xs text-slate-400">
                            {ind.grade}組 · {ind.sex === 'M' ? '男' : '女'} · 🥇{ind.gold} 🥈{ind.silver} 🥉{ind.bronze}
                          </div>
                        </div>
                      </div>
                      <div className="text-2xl font-black text-emerald-400">{ind.totalScore} 分</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="rounded-2xl border border-slate-800 bg-slate-900 p-6">
                <h2 className="mb-4 text-xl font-bold text-sky-400">最新決賽前三名</h2>
                <div className="space-y-2.5">
                  {standings.winnersList.slice(0, 10).map((w) => (
                    <div
                      key={w.id}
                      className="flex items-center justify-between rounded-xl bg-slate-800/80 px-4 py-2.5 text-sm"
                    >
                      <div>
                        <span className="mr-2 font-bold text-amber-400">第{w.finalPos}名</span>
                        <span className="font-semibold">{w.eventName}</span>
                      </div>
                      <div className="text-right">
                        <span className="font-bold text-white">
                          {w.className} {w.cname}
                        </span>
                        <span className="ml-2 font-mono text-emerald-400">{w.record}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {kioskSlide === 2 && (
            <div className="rounded-2xl border border-amber-500/40 bg-slate-900 p-8">
              <h2 className="mb-6 flex items-center gap-3 text-2xl font-extrabold text-amber-400">
                <Flame className="h-7 w-7" /> 本屆破大會紀錄榮譽榜
              </h2>
              {standings.newRecordResults.length === 0 ? (
                <div className="py-16 text-center text-lg text-slate-400">暫未有新破紀錄成績</div>
              ) : (
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {standings.newRecordResults.map((r) => (
                    <div
                      key={r.id}
                      className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-5"
                    >
                      <div className="text-sm font-bold text-amber-300">{r.eventName}</div>
                      <div className="mt-1 text-2xl font-black text-white">
                        {r.className} {r.cname}
                      </div>
                      <div className="mt-2 flex items-baseline gap-3">
                        <span className="text-3xl font-black text-amber-400">{r.record}</span>
                        <span className="text-xs text-slate-400">原紀錄：{r.oldRecord}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">冠軍榜與即時成績看板</h1>
          <p className="text-sm text-slate-500">
            即時統計班際總冠軍、各年級冠軍、社際總冠軍、男女個人冠軍及破紀錄名單（對標 CAPS CSPORTS_RESULT）
          </p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={handleExportWinnersCsv}
            className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            匯出得獎名單 CSV
          </button>
          <button
            onClick={() => setKioskMode(true)}
            className="inline-flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-slate-800"
          >
            <Maximize2 className="h-4 w-4" /> 啟動運動場大螢幕模式
          </button>
        </div>
      </div>

      {/* 分頁按鈕 */}
      <div className="flex flex-wrap gap-2">
        {[
          { id: 'class', label: '班際總冠軍與各級排名', icon: Trophy },
          { id: 'house', label: '社際總冠軍榜', icon: Users },
          { id: 'individual', label: '個人全場與各組冠軍', icon: Medal },
          { id: 'winners', label: '各項前三名得獎名單', icon: Award },
          { id: 'records', label: `破紀錄榜 (${standings.newRecordResults.length})`, icon: Flame },
        ].map((item) => {
          const Icon = item.icon;
          return (
            <button
              key={item.id}
              onClick={() => setTab(item.id as typeof tab)}
              className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-sm font-semibold transition ${
                tab === item.id
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'border border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>

      {tab === 'class' && (
        <div className="space-y-6">
          {/* 各年級班際分榜 */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            {Object.entries(standings.classByLevel)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([lvl, list]) => (
                <div key={lvl} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
                  <div className="mb-3 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-slate-800">{lvl} 年級班際榜</h3>
                    <span className="text-[11px] font-medium text-teal-700">點按班別查明細</span>
                  </div>
                  <div className="space-y-2">
                    {list.map((c, idx) => (
                      <button
                        key={c.className}
                        type="button"
                        onClick={() => setInspectClassName(c.className)}
                        className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition hover:ring-1 hover:ring-teal-400 active:scale-[0.99] ${
                          idx === 0
                            ? 'bg-amber-50 font-bold text-amber-950 hover:bg-amber-100/80'
                            : 'bg-slate-50 text-slate-700 hover:bg-teal-50/70'
                        }`}
                      >
                        <span>
                          {idx === 0 ? '🏆 ' : `${idx + 1}. `}
                          {c.className} 班
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-sm font-bold text-teal-700">
                          {c.totalScore} 分
                          <ChevronRight className="h-3.5 w-3.5 text-teal-600" />
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              ))}
          </div>

          {/* 全校班際總積分表 */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-3.5">
              <span className="text-sm font-bold text-slate-800">全校班際全場總成績排行榜</span>
              <span className="text-xs font-medium text-teal-700">點按任一班別列，即時查看得分明細</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="bg-slate-100 text-xs font-semibold text-slate-600">
                  <tr>
                    <th className="px-4 py-3">名次</th>
                    <th className="px-4 py-3">班別</th>
                    <th className="px-3 py-3">年級</th>
                    <th className="px-3 py-3 text-right">名次分</th>
                    <th className="px-3 py-3 text-right">破紀/參與分</th>
                    <th className="px-3 py-3 text-right">服務加分</th>
                    <th className="px-3 py-3 text-center">🥇 冠</th>
                    <th className="px-3 py-3 text-center">🥈 亞</th>
                    <th className="px-3 py-3 text-center">🥉 季</th>
                    <th className="px-4 py-3 text-right">總積分</th>
                    <th className="px-3 py-3 text-right">明細</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {standings.classStandings.map((c, idx) => (
                    <tr
                      key={c.className}
                      onClick={() => setInspectClassName(c.className)}
                      className={`cursor-pointer transition ${
                        idx < 3 ? 'bg-amber-50/40 hover:bg-teal-50/70' : 'hover:bg-teal-50/60'
                      }`}
                    >
                      <td className="px-4 py-2.5 font-bold text-slate-700">#{idx + 1}</td>
                      <td className="px-4 py-2.5 font-bold text-slate-900">{c.className} 班</td>
                      <td className="px-3 py-2.5 text-slate-500">{c.clsLvl}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{c.posScore}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{c.bonusScore}</td>
                      <td className="px-3 py-2.5 text-right font-mono">{c.serviceScore}</td>
                      <td className="px-3 py-2.5 text-center font-semibold text-amber-600">{c.gold}</td>
                      <td className="px-3 py-2.5 text-center font-semibold text-slate-500">{c.silver}</td>
                      <td className="px-3 py-2.5 text-center font-semibold text-orange-600">{c.bronze}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-base font-extrabold text-teal-700">
                        {c.totalScore}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <span className="inline-flex items-center gap-0.5 rounded-lg bg-teal-50 px-2 py-1 text-xs font-bold text-teal-700 ring-1 ring-teal-200">
                          查看 <ChevronRight className="h-3.5 w-3.5" />
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {tab === 'house' && (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          {standings.houseStandings.map((h, idx) => (
            <div key={h.houseCode} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-2 text-lg font-bold text-slate-900">
                  <span className="h-4 w-4 rounded-full" style={{ backgroundColor: h.color }} />
                  {h.houseName}
                </span>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                  第 {idx + 1} 名
                </span>
              </div>
              <div className="mt-4 text-3xl font-black text-blue-700">
                {h.totalScore} <span className="text-sm font-medium text-slate-400">分</span>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600">
                <div className="rounded-lg bg-sky-50 px-2.5 py-1.5">男子組：{h.boysScore} 分</div>
                <div className="rounded-lg bg-rose-50 px-2.5 py-1.5">女子組：{h.girlsScore} 分</div>
              </div>
              <div className="mt-3 flex gap-3 text-xs text-slate-500">
                <span>🥇 {h.gold}</span>
                <span>🥈 {h.silver}</span>
                <span>🥉 {h.bronze}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'individual' && (
        <div className="space-y-4">
          <div className="flex flex-wrap gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <select
              value={gradeFilter}
              onChange={(e) => setGradeFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="ALL">全部組別</option>
              <option value="A">甲組 (小六 A)</option>
              <option value="B">乙組 (小五 B)</option>
              <option value="C">丙組 (小四 C)</option>
              <option value="D">丁組 (小三 D)</option>
            </select>
            <select
              value={sexFilter}
              onChange={(e) => setSexFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="ALL">男女全部</option>
              <option value="M">男子組</option>
              <option value="F">女子組</option>
            </select>
          </div>
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-100 text-xs font-semibold text-slate-600">
                <tr>
                  <th className="px-4 py-3">排名</th>
                  <th className="px-3 py-3">班別</th>
                  <th className="px-4 py-3">姓名</th>
                  <th className="px-3 py-3">組別/性別</th>
                  <th className="px-3 py-3">獎牌</th>
                  <th className="px-4 py-3">得分項目明細</th>
                  <th className="px-4 py-3 text-right">個人總分</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredIndividuals.slice(0, 50).map((ind, idx) => (
                  <tr key={ind.studentId} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-bold text-slate-700">#{idx + 1}</td>
                    <td className="px-3 py-2.5 font-semibold">{ind.className}</td>
                    <td className="px-4 py-2.5 font-bold text-slate-900">{ind.cname}</td>
                    <td className="px-3 py-2.5 text-xs text-slate-600">
                      {ind.grade}組 · {ind.sex === 'M' ? '男' : '女'}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      🥇{ind.gold} 🥈{ind.silver} 🥉{ind.bronze}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">
                      {ind.events
                        .map((e) => `${e.eventCode}(${e.record}${e.finalPos ? ` 第${e.finalPos}名` : ''})`)
                        .join('、')}
                    </td>
                    <td className="px-4 py-2.5 text-right font-mono text-base font-extrabold text-emerald-700">
                      {ind.totalScore}
                    </td>
                  </tr>
                ))}
                {filteredIndividuals.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                      尚無符合條件的個人得分紀錄
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'winners' && (
        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-100 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">項目名稱</th>
                <th className="px-3 py-3 text-center">名次</th>
                <th className="px-3 py-3">班別</th>
                <th className="px-4 py-3">得獎學生 / 隊伍</th>
                <th className="px-3 py-3">成績</th>
                <th className="px-3 py-3 text-right">得分</th>
                <th className="px-4 py-3">備註</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {standings.winnersList.map((w) => (
                <tr key={w.id} className="hover:bg-slate-50">
                  <td className="px-4 py-2.5 font-medium text-slate-900">{w.eventName}</td>
                  <td className="px-3 py-2.5 text-center font-bold">
                    {w.finalPos === 1 ? '🥇 冠軍' : w.finalPos === 2 ? '🥈 亞軍' : '🥉 季軍'}
                  </td>
                  <td className="px-3 py-2.5 font-semibold">{w.className}</td>
                  <td className="px-4 py-2.5 font-bold text-slate-900">{w.cname}</td>
                  <td className="px-3 py-2.5 font-mono font-bold text-blue-700">{w.record}</td>
                  <td className="px-3 py-2.5 text-right font-mono text-emerald-700">+{w.totalScore}</td>
                  <td className="px-4 py-2.5 text-xs text-amber-700">{w.remarks}</td>
                </tr>
              ))}
              {standings.winnersList.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-400">
                    尚未有決賽前三名得獎紀錄
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'records' && (
        <div className="rounded-2xl border border-amber-200 bg-white p-6 shadow-sm">
          <h3 className="mb-4 flex items-center gap-2 text-lg font-bold text-amber-800">
            <Flame className="h-5 w-5" /> 本屆破紀錄成績名單 (NEWRECLIST)
          </h3>
          {standings.newRecordResults.length === 0 ? (
            <p className="py-10 text-center text-sm text-slate-400">暫未有破紀錄成績</p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {standings.newRecordResults.map((r) => (
                <div key={r.id} className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                  <div className="text-xs font-bold text-amber-700">{r.eventName}</div>
                  <div className="mt-1 text-lg font-extrabold text-slate-900">
                    {r.className} {r.cname}
                  </div>
                  <div className="mt-1 flex items-center gap-3 text-sm">
                    <span className="font-mono font-black text-red-600">新紀錄：{r.record}</span>
                    <span className="text-xs text-slate-500">舊紀錄：{r.oldRecord}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 班際得分明細彈窗（與頒獎崗位同步） */}
      <ClassScoreBreakdownModal
        open={Boolean(inspectClassName)}
        className={inspectClassName}
        db={db}
        onClose={() => setInspectClassName(null)}
      />
    </div>
  );
};
