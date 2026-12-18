import React, { useMemo, useState } from 'react';
import { BookOpen, Printer, Save, SlidersHorizontal } from 'lucide-react';
import type { BookletSettings, SportsDatabase } from '../types.ts';
import { computeStandings } from '../engine/sportsEngine.ts';

interface PrintCenterPageProps {
  db: SportsDatabase;
  isAdmin?: boolean;
  onUpdateDb: (updater: (prev: SportsDatabase) => SportsDatabase) => void;
  onNotify: (msg: string) => void;
}

type ReportKind =
  | 'master_list'
  | 'booklet'
  | 'programme'
  | 'track_sheet'
  | 'field_sheet'
  | 'id_tags'
  | 'class_entries'
  | 'absentees'
  | 'winners'
  | 'overall';

const LANE_ZH = ['線道一', '線道二', '線道三', '線道四', '線道五', '線道六', '線道七', '線道八', '線道九', '線道十'];

function formatSexGradeLabel(sex: string, grade: string): string {
  const gradeMap: Record<string, string> = { A: '甲', B: '乙', C: '丙', D: '丁', O: '公開', X: '特別' };
  const g = gradeMap[grade] || grade;
  if (sex === 'M') return `男子${g}`;
  if (sex === 'F') return `女子${g}`;
  return `${g}組`;
}

const DEFAULT_BOOKLET: BookletSettings = {
  themeSlogan: '團結拼搏 ・ 超越自我 ・ 享受運動',
  ceremonySchedule:
    '08:00 運動員入場及班主任點名\n08:15 開幕典禮（奏國歌、校長致歡迎辭、運動員宣誓）\n08:30 上午田徑賽事開始\n11:45 親子接力賽及舊生邀請賽\n12:15 頒獎典禮及閉幕禮\n12:45 禮成及解散',
  officialsText:
    '大會主席：校長\n總裁判長：體育科主任\n檢錄組：各級班主任及檢錄老師\n起點／發令組：發令員老師\n計時及終點裁判組：計時組老師及學生計時員\n田賽裁判組：跳遠組老師、擲球組老師\n紀錄及成績公佈組：電腦紀錄組老師\n救傷及秩序組：救傷隊、童軍及當值老師',
  rulesText:
    '1. 各參賽同學須佩戴清晰之運動員號碼布於胸前。\n2. 聽到檢錄廣播後，請立即到檢錄處報到，逾時作棄權論。\n3. 徑賽初賽按各組成績擇優取前 8 名晉級決賽。\n4. 田賽每位運動員享有 3 次試跳／試擲機會，取最佳一次成績計算名次。\n5. 比賽進行期間，非參賽同學請留在看台為同學打氣，切勿進入跑道範圍。',
  includeCover: true,
  includeOfficials: true,
  includeSchedule: true,
  includeStartLists: true,
  includeRecords: true,
  showAthleteNo: true,
  compactTwoColumn: false,
};

export const PrintCenterPage: React.FC<PrintCenterPageProps> = ({
  db,
  isAdmin = false,
  onUpdateDb,
  onNotify,
}) => {
  const [report, setReport] = useState<ReportKind>('master_list');
  const [dayBadge, setDayBadge] = useState('決賽日');
  const [hideEmptyEvents, setHideEmptyEvents] = useState(true);
  const [filterCode, setFilterCode] = useState('ALL');
  const [filterClass, setFilterClass] = useState('ALL');
  const [showBookletEditor, setShowBookletEditor] = useState(false);
  const [booklet, setBooklet] = useState<BookletSettings>(() => ({
    ...DEFAULT_BOOKLET,
    ...(db.config.booklet || {}),
  }));

  const handleSaveBooklet = () => {
    onUpdateDb((prev) => ({
      ...prev,
      config: { ...prev.config, booklet },
    }));
    onNotify('已儲存場刊設定與文案');
  };

  const eventMap = useMemo(() => new Map(db.events.map((e) => [e.code, e])), [db.events]);
  const sortedProgramme = useMemo(
    () => [...db.programme].sort((a, b) => a.eventNum - b.eventNum),
    [db.programme]
  );
  const allClasses = useMemo(
    () => [...new Set(db.students.map((s) => s.className))].sort(),
    [db.students]
  );
  const standings = useMemo(() => computeStandings(db), [db]);

  const trackEvents = useMemo(
    () => db.events.filter((e) => e.type === 'T'),
    [db.events]
  );
  const fieldEvents = useMemo(
    () => db.events.filter((e) => e.type === 'F'),
    [db.events]
  );

  const absentees = useMemo(
    () =>
      db.laneResults
        .filter((r) => r.status === 'ABS' || r.status === 'DNS')
        .sort((a, b) => a.className.localeCompare(b.className) || a.eventCode.localeCompare(b.eventCode)),
    [db.laneResults]
  );

  const printHeader = (subtitle: string) => (
    <div className="mb-4 border-b-2 border-slate-900 pb-2 text-center">
      <div className="text-lg font-extrabold tracking-wide">{db.config.schoolName}</div>
      <div className="text-base font-bold">
        {db.config.schoolYear} {db.config.meetTitle} — {subtitle}
      </div>
      <div className="mt-1 text-xs text-slate-600">
        日期：{db.config.heatsDate}　｜　地點：{db.config.venue}
      </div>
    </div>
  );

  return (
    <div className="space-y-5">
      {/* 控制列（列印時隱藏） */}
      <div className="no-print space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">場刊製作與 A4 報表列印中心 (REPORTS)</h1>
            <p className="text-sm text-slate-500">
              支援一鍵生成完整「運動會場刊」（含封面、典禮流程、工作人員、總賽程、分組線道名單及歷屆紀錄），以及全部裁判紙與報表
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {report === 'booklet' && (
              <button
                onClick={() => setShowBookletEditor(!showBookletEditor)}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                <SlidersHorizontal className="h-4 w-4" />
                {showBookletEditor ? '收合場刊編輯' : '編輯場刊內容與版面'}
              </button>
            )}
            <button
              onClick={() => window.print()}
              className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
            >
              <Printer className="h-4 w-4" /> 列印 / 另存 PDF
            </button>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'master_list', label: '📘 場刊（所有項目參賽者總表）' },
            { id: 'booklet', label: '完整場刊（含封面與流程）' },
            { id: 'programme', label: '1. 精簡賽程總表' },
            { id: 'track_sheet', label: '2. 徑賽裁判記錄紙' },
            { id: 'field_sheet', label: '3. 田賽裁判記錄紙' },
            { id: 'id_tags', label: '4. 運動員號碼布' },
            { id: 'class_entries', label: '5. 各班報名核對表' },
            { id: 'absentees', label: '6. 缺席名單' },
            { id: 'winners', label: '7. 獲獎名單' },
            { id: 'overall', label: '8. 班際及個人總成績' },
          ].map((item) => (
            <button
              key={item.id}
              onClick={() => {
                setReport(item.id as ReportKind);
                setFilterCode('ALL');
              }}
              className={`rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
                report === item.id
                  ? item.id === 'master_list'
                    ? 'bg-blue-700 text-white shadow-sm'
                    : 'bg-slate-900 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {/* 所有項目參賽者總表設定列 */}
        {report === 'master_list' && (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-blue-200 bg-blue-50/50 p-3 text-xs">
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              右上角標籤：
              <input
                value={dayBadge}
                onChange={(e) => setDayBadge(e.target.value)}
                placeholder="例：決賽日 / 初賽日"
                className="w-28 rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
              />
            </label>
            <label className="inline-flex cursor-pointer items-center gap-1.5 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={hideEmptyEvents}
                onChange={(e) => setHideEmptyEvents(e.target.checked)}
                className="h-3.5 w-3.5 rounded text-blue-600"
              />
              隱藏尚未編道之空項目（如未跑初賽之決賽）
            </label>
            <span className="ml-auto text-slate-500">
              提示：按右上角「列印 / 另存 PDF」即可印出與原 CAPS 完全相同的黑白九欄線道方格表
            </span>
          </div>
        )}

        {/* 場刊快速開關與編輯面板 */}
        {report === 'booklet' && (
          <div className="space-y-4 rounded-2xl border border-blue-200 bg-blue-50/50 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
                <span className="inline-flex items-center gap-1 text-blue-800">
                  <BookOpen className="h-4 w-4" /> 場刊章節：
                </span>
                {(
                  [
                    ['includeCover', '封面頁'],
                    ['includeOfficials', '典禮流程與工作人員'],
                    ['includeSchedule', '賽程時間表'],
                    ['includeStartLists', '逐項分組線道名單'],
                    ['includeRecords', '歷屆大會紀錄表'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="inline-flex cursor-pointer items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={booklet[key]}
                      onChange={(e) => setBooklet({ ...booklet, [key]: e.target.checked })}
                      className="h-3.5 w-3.5 rounded text-blue-600"
                    />
                    {label}
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-700">
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={booklet.showAthleteNo}
                    onChange={(e) => setBooklet({ ...booklet, showAthleteNo: e.target.checked })}
                    className="h-3.5 w-3.5 rounded text-blue-600"
                  />
                  顯示運動員編號
                </label>
                <label className="inline-flex cursor-pointer items-center gap-1.5">
                  <input
                    type="checkbox"
                    checked={booklet.compactTwoColumn}
                    onChange={(e) => setBooklet({ ...booklet, compactTwoColumn: e.target.checked })}
                    className="h-3.5 w-3.5 rounded text-blue-600"
                  />
                  省紙雙欄排版
                </label>
              </div>
            </div>

            {showBookletEditor && (
              <div className="space-y-3 border-t border-blue-200 pt-4">
                <div>
                  <label className="mb-1 block text-xs font-bold text-slate-700">場刊封面主題口號</label>
                  <input
                    value={booklet.themeSlogan}
                    onChange={(e) => setBooklet({ ...booklet, themeSlogan: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">典禮及當日流程</label>
                    <textarea
                      rows={6}
                      value={booklet.ceremonySchedule}
                      onChange={(e) => setBooklet({ ...booklet, ceremonySchedule: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs leading-relaxed"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">大會工作人員名單</label>
                    <textarea
                      rows={6}
                      value={booklet.officialsText}
                      onChange={(e) => setBooklet({ ...booklet, officialsText: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs leading-relaxed"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">比賽規則與注意事項</label>
                    <textarea
                      rows={6}
                      value={booklet.rulesText}
                      onChange={(e) => setBooklet({ ...booklet, rulesText: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 bg-white p-2 text-xs leading-relaxed"
                    />
                  </div>
                </div>
                {isAdmin && (
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={handleSaveBooklet}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700"
                    >
                      <Save className="h-3.5 w-3.5" /> 儲存場刊內容至資料庫
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* 依報表類型提供篩選 */}
        {(report === 'track_sheet' || report === 'field_sheet') && (
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <span className="text-xs font-semibold text-slate-600">選擇列印項目：</span>
            <select
              value={filterCode}
              onChange={(e) => setFilterCode(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="ALL">全部項目（每組獨立分頁）</option>
              {(report === 'track_sheet' ? trackEvents : fieldEvents).map((ev) => (
                <option key={ev.code} value={ev.code}>
                  {ev.code} - {ev.name}
                </option>
              ))}
            </select>
            {report === 'track_sheet' && (
              <span className="text-[11px] text-slate-500">
                （決賽晉級後，決賽裁判紙的「計時成績」與「名次」會保持空白供裁判手寫記錄）
              </span>
            )}
          </div>
        )}

        {(report === 'id_tags' || report === 'class_entries') && (
          <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
            <span className="text-xs font-semibold text-slate-600">選擇列印班別：</span>
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
            >
              <option value="ALL">全部班別 ({allClasses.length})</option>
              {allClasses.map((c) => (
                <option key={c} value={c}>
                  {c} 班
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {/* 可列印 A4 預覽區 */}
      <div className="print-sheet mx-auto max-w-[210mm] rounded-2xl border border-slate-200 bg-white p-8 shadow-sm">
        {/* 場刊：所有項目參賽者總表（100% 還原原始 CAPS PDF 九欄黑白印刷版面） */}
        {report === 'master_list' && (
          <div className="space-y-4 text-black">
            {/* 頂部表頭（僅首頁頂端出現，對標原 PDF 第 1 頁） */}
            <div className="relative pb-2 text-center">
              {dayBadge.trim() && (
                <div className="absolute right-0 top-0 border-[2px] border-black px-8 py-1 text-[14px] font-extrabold tracking-widest">
                  {dayBadge}
                </div>
              )}
              <div className="pt-7 text-[15px] font-extrabold tracking-wide">
                {db.config.schoolName}
              </div>
              <div className="mt-0.5 text-[15px] font-extrabold">
                {db.config.meetTitle} ({db.config.schoolYear})
              </div>
              <div className="mt-0.5 text-[15px] font-extrabold">所有項目參賽者總表</div>
            </div>

            {/* 逐項輸出九欄方格表 */}
            {sortedProgramme.map((p) => {
              const ev = eventMap.get(p.eventCode);
              if (!ev) return null;
              const rows = db.laneResults
                .filter((r) => r.eventCode === ev.code)
                .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo);

              if (hideEmptyEvents && rows.length === 0) return null;

              const numLanes = Math.min(10, Math.max(4, db.config.numLanes || 8));
              const laneHeaders = LANE_ZH.slice(0, numLanes);
              const roundLabel = ev.round === 'HEAT' ? '初賽' : '決賽';
              const typeLabel = ev.type === 'F' ? '田項' : '徑項';
              const sexGradeLabel = formatSexGradeLabel(ev.sex, ev.grade);

              // 田賽：每 8 人（或 numLanes 人）一列，組別標示 1-8, 9-16, 17-24...
              const fieldChunks: Array<{ label: string; cells: Array<(typeof rows)[number] | null> }> = [];
              if (ev.type === 'F') {
                for (let i = 0; i < rows.length; i += numLanes) {
                  const slice = rows.slice(i, i + numLanes);
                  const cells: Array<(typeof rows)[number] | null> = Array.from(
                    { length: numLanes },
                    (_, idx) => slice[idx] || null
                  );
                  fieldChunks.push({
                    label: `${i + 1}-${i + numLanes}`,
                    cells,
                  });
                }
              }

              // 徑賽（非接力）：按組別 (heatNum) 分列，每個學生精準放回對應的線道欄位 (laneNo - 1)
              const trackHeats: Array<{ heatNum: number; cells: Array<(typeof rows)[number] | null> }> = [];
              if (ev.type === 'T' && !ev.isRelay) {
                const map = new Map<number, typeof rows>();
                rows.forEach((r) => {
                  if (!map.has(r.heatNum)) map.set(r.heatNum, []);
                  map.get(r.heatNum)!.push(r);
                });
                for (const [hNum, hRows] of [...map.entries()].sort((a, b) => a[0] - b[0])) {
                  const cells: Array<(typeof rows)[number] | null> = Array.from(
                    { length: numLanes },
                    () => null
                  );
                  for (const r of hRows) {
                    const idx = r.laneNo - 1;
                    if (idx >= 0 && idx < numLanes && !cells[idx]) {
                      cells[idx] = r;
                    } else {
                      const emptyIdx = cells.findIndex((c) => c === null);
                      if (emptyIdx !== -1) cells[emptyIdx] = r;
                    }
                  }
                  trackHeats.push({ heatNum: hNum, cells });
                }
              }

              const renderPersonCell = (
                cname: string,
                className: string,
                classNo?: number
              ) => {
                const clsText = classNo ? `${className}(${classNo})` : className;
                return (
                  <div
                    className="leading-[1.22]"
                    style={{ fontFamily: '"PMingLiU", "MingLiU", "Noto Serif TC", serif' }}
                  >
                    <div className="text-[11.5px] text-black">{cname}</div>
                    {clsText && <div className="text-[10.5px] text-black">{clsText}</div>}
                  </div>
                );
              };

              return (
                <div key={p.id} className="avoid-break space-y-1.5 pt-1">
                  {/* 項目標題列（完全對標原 PDF 樣式） */}
                  <div className="flex items-center justify-between gap-2 text-[12px] font-bold">
                    <div className="flex items-center gap-4">
                      <span className="inline-block min-w-[82px] border-[2px] border-black px-2 py-0.5 text-center font-extrabold">
                        項目 ({p.eventNum})
                      </span>
                      <span className="font-bold">時間 :{p.time}</span>
                    </div>
                    <div className="flex-1 text-center text-[13px] font-extrabold">
                      {ev.name.replace(/\(初賽\)|\(決賽\)|\(初\)|\(決\)/g, '')}
                    </div>
                    <div className="flex items-center gap-5">
                      <span>{typeLabel}</span>
                      <span>{sexGradeLabel}</span>
                      <span className="inline-block min-w-[60px] border-[2px] border-black px-2 py-0.5 text-center font-extrabold">
                        {roundLabel}
                      </span>
                    </div>
                  </div>

                  {/* 接力賽專屬九欄格線（完全對標原 PDF 第 6 頁 項目 33/34/35） */}
                  {ev.isRelay ? (
                    <table className="w-full table-fixed border-collapse border-[2px] border-black text-[11px]">
                      <thead>
                        <tr className="h-5 border-b-[2px] border-black bg-white">
                          <th colSpan={numLanes + 1} className="p-0" />
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => {
                          const laneName = LANE_ZH[r.laneNo - 1] || `線道${r.laneNo}`;
                          const runners =
                            r.runners && r.runners.length > 0
                              ? r.runners
                              : [{ cname: r.cname, className: r.className, classNo: r.classNo }];
                          // 依原 PDF 第 6 頁：第 1、2 欄留空，第 3~6 欄放置 4 位接力隊員（超過 4 位順排）
                          const cells: Array<{ cname: string; className: string; classNo?: number } | null> =
                            Array.from({ length: numLanes }, () => null);
                          const startCol = numLanes >= 6 ? 2 : 0;
                          runners.forEach((rn, idx) => {
                            const col = startCol + idx;
                            if (col < numLanes) cells[col] = rn;
                          });
                          return (
                            <tr key={r.id}>
                              <td className="w-[54px] border-b border-r border-black px-1 py-1 text-center text-[11px] font-extrabold">
                                {laneName}
                              </td>
                              {cells.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border border-black/80 px-1.5 py-0.5 align-top"
                                >
                                  {cell
                                    ? renderPersonCell(cell.cname, cell.className, cell.classNo)
                                    : null}
                                </td>
                              ))}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  ) : (
                    /* 一般田徑九欄格線（標題列無內直線＋粗底線，完全對標原 PDF 第 1~5 頁） */
                    <table className="w-full table-fixed border-collapse border-[2px] border-black text-[11px]">
                      <thead>
                        <tr className="border-b-[2px] border-black bg-white">
                          <th className="w-[54px] px-1 py-1 text-center text-[12px] font-extrabold">
                            組別
                          </th>
                          {laneHeaders.map((lh) => (
                            <th
                              key={lh}
                              className="px-1 py-1 text-center text-[12px] font-extrabold"
                            >
                              {lh}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {ev.type === 'F' &&
                          fieldChunks.map((chunk) => (
                            <tr key={chunk.label}>
                              <td className="border-b border-r border-black/80 px-1.5 py-0.5 text-right text-[11px] font-extrabold">
                                {chunk.label}
                              </td>
                              {chunk.cells.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border border-black/80 px-1.5 py-0.5 align-top"
                                >
                                  {cell
                                    ? renderPersonCell(cell.cname, cell.className, cell.classNo)
                                    : null}
                                </td>
                              ))}
                            </tr>
                          ))}

                        {ev.type === 'T' &&
                          trackHeats.map((heat) => (
                            <tr key={heat.heatNum}>
                              <td className="border-b border-r border-black/80 px-2 py-0.5 text-right text-[11px] font-extrabold">
                                {heat.heatNum}
                              </td>
                              {heat.cells.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="border border-black/80 px-1.5 py-0.5 align-top"
                                >
                                  {cell
                                    ? renderPersonCell(cell.cname, cell.className, cell.classNo)
                                    : null}
                                </td>
                              ))}
                            </tr>
                          ))}

                        {rows.length === 0 && (
                          <tr>
                            <td
                              colSpan={numLanes + 1}
                              className="border border-black/80 px-2 py-2 text-center text-slate-500"
                            >
                              （尚未編排參賽名單）
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* 0. 完整運動會場刊 (對標 CAPS PROGRAMMEA4 + MASTERLANETRACK + RECORDS) */}
        {report === 'booklet' && (
          <div className="space-y-10">
            {/* 場刊封面頁 */}
            {booklet.includeCover && (
              <div className="print-page-break flex min-h-[250mm] flex-col items-center justify-between rounded-xl border-4 border-double border-slate-900 p-10 text-center">
                <div className="mt-8 space-y-3">
                  <div className="text-sm font-bold tracking-[0.25em] text-slate-500">
                    {db.config.schoolYear} 學年度
                  </div>
                  <h1 className="text-3xl font-black tracking-wide text-slate-950">
                    {db.config.schoolName}
                  </h1>
                  <div className="mx-auto h-1 w-24 bg-slate-900" />
                </div>

                <div className="my-10 space-y-5">
                  <div className="text-4xl font-black tracking-wider text-slate-900">
                    {db.config.meetTitle}
                  </div>
                  <div className="inline-block rounded-full border-2 border-slate-900 px-8 py-2 text-2xl font-extrabold tracking-[0.4em] text-slate-900">
                    場　刊
                  </div>
                  {booklet.themeSlogan && (
                    <div className="pt-4 text-base font-semibold tracking-widest text-slate-600">
                      「 {booklet.themeSlogan} 」
                    </div>
                  )}
                </div>

                <div className="mb-6 w-full max-w-md space-y-2 border-t-2 border-slate-200 pt-6 text-sm text-slate-700">
                  <div>
                    <strong>比賽日期：</strong>
                    {db.config.heatsDate}
                    {db.config.finalsDate &&
                      db.config.finalsDate !== db.config.heatsDate &&
                      ` 及 ${db.config.finalsDate}`}
                  </div>
                  <div>
                    <strong>比賽場地：</strong>
                    {db.config.venue}
                  </div>
                  <div className="pt-3 text-xs text-slate-500">
                    參賽學生人數：{db.students.filter((s) => (s.status || 'ACTIVE') === 'ACTIVE').length} 人　｜　比賽項目：{db.events.length} 項
                  </div>
                </div>
              </div>
            )}

            {/* 典禮流程、工作人員與競賽規程 */}
            {booklet.includeOfficials && (
              <div className="print-page-break space-y-6">
                {printHeader('大會流程、工作人員及競賽規程')}

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <div className="avoid-break rounded-lg border border-slate-400 p-4">
                    <h3 className="mb-2 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
                      一、當日典禮及大會流程
                    </h3>
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-6 text-slate-800">
                      {booklet.ceremonySchedule}
                    </pre>
                  </div>

                  <div className="avoid-break rounded-lg border border-slate-400 p-4">
                    <h3 className="mb-2 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
                      二、大會工作人員名單
                    </h3>
                    <pre className="whitespace-pre-wrap font-sans text-xs leading-6 text-slate-800">
                      {booklet.officialsText}
                    </pre>
                  </div>
                </div>

                <div className="avoid-break rounded-lg border border-slate-400 p-4">
                  <h3 className="mb-2 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
                    三、計分辦法及組別劃分
                  </h3>
                  <div className="grid grid-cols-1 gap-3 text-xs text-slate-800 md:grid-cols-2">
                    <div>
                      <strong>名次計分（第 1 至 8 名）：</strong>
                      {db.config.positionScores.slice(0, 8).join('、')} 分
                      {db.config.relayDoublePoints && '（接力賽雙倍積分）'}
                    </div>
                    <div>
                      <strong>額外加分：</strong>破紀錄 +{db.config.newRecordBonus} 分、平紀錄 +
                      {db.config.equalRecordBonus} 分、參與 +{db.config.participationBonus} 分
                    </div>
                    <div className="md:col-span-2">
                      <strong>組別劃分：</strong>
                      {db.config.gradeDefinitions.map((g) => `${g.code}組＝${g.label}`).join('；')}
                    </div>
                  </div>
                </div>

                <div className="avoid-break rounded-lg border border-slate-400 p-4">
                  <h3 className="mb-2 border-b border-slate-300 pb-1 text-sm font-extrabold text-slate-900">
                    四、比賽規則及運動員須知
                  </h3>
                  <pre className="whitespace-pre-wrap font-sans text-xs leading-6 text-slate-800">
                    {booklet.rulesText}
                  </pre>
                </div>
              </div>
            )}

            {/* 總賽程時間表 */}
            {booklet.includeSchedule && (
              <div className="print-page-break">
                {printHeader('比賽賽程總表')}
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-400 px-2 py-1.5 text-center">項次</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">時間</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-left">比賽項目</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">類型</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">賽制</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">組數</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">大會紀錄</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedProgramme.map((p) => {
                      const ev = eventMap.get(p.eventCode);
                      return (
                        <tr key={p.id}>
                          <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">
                            {p.eventNum}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">
                            {p.time}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 font-semibold">
                            {ev?.name || p.eventCode}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center">
                            {ev?.type === 'F' ? '田賽' : '徑賽'}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center">
                            {ev?.round === 'HEAT' ? '初賽' : '決賽'}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center">
                            {p.totalHeats}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">
                            {ev?.record || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* 逐項詳細分組線道與出場名單（場刊核心！） */}
            {booklet.includeStartLists && (
              <div className="print-page-break">
                {printHeader('各項分組線道及出場名單')}
                <div
                  className={
                    booklet.compactTwoColumn ? 'grid grid-cols-2 gap-4' : 'space-y-4'
                  }
                >
                  {sortedProgramme.map((p) => {
                    const ev = eventMap.get(p.eventCode);
                    if (!ev) return null;
                    const rows = db.laneResults
                      .filter((r) => r.eventCode === ev.code)
                      .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo);

                    const heats = new Map<number, typeof rows>();
                    rows.forEach((r) => {
                      if (!heats.has(r.heatNum)) heats.set(r.heatNum, []);
                      heats.get(r.heatNum)!.push(r);
                    });

                    return (
                      <div
                        key={p.id}
                        className="avoid-break rounded-lg border border-slate-400 p-3 text-xs"
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-1 border-b border-slate-300 pb-1.5">
                          <div className="font-extrabold text-slate-900">
                            <span className="mr-1.5 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-white">
                              #{p.eventNum}
                            </span>
                            <span className="mr-1.5 font-mono text-slate-600">{p.time}</span>
                            {ev.name}
                          </div>
                          <div className="text-[11px] text-slate-600">
                            {ev.record ? (
                              <span>
                                紀錄：<strong>{ev.record}</strong>
                                {ev.recordHolder && ` (${ev.recordHolder}${ev.recordYear ? ` ${ev.recordYear}` : ''})`}
                              </span>
                            ) : (
                              <span>{ev.type === 'F' ? '田賽' : '徑賽'}</span>
                            )}
                          </div>
                        </div>

                        {rows.length === 0 ? (
                          ev.round === 'FINAL' ? (
                            <div className="space-y-1 text-[11px] text-slate-600">
                              <div className="italic">由初賽最佳成績前 {db.config.numLanes} 名晉級決賽：</div>
                              <div className="grid grid-cols-2 gap-x-4 gap-y-1 pt-1">
                                {Array.from({ length: db.config.numLanes }, (_, i) => (
                                  <div key={i} className="border-b border-dotted border-slate-400 pb-0.5">
                                    第 {i + 1} 道：________________
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : (
                            <div className="py-1 text-[11px] italic text-slate-400">
                              （現場報名或尚未編排出場名單）
                            </div>
                          )
                        ) : ev.type === 'T' ? (
                          <div className="space-y-2">
                            {[...heats.entries()].map(([hNum, hRows]) => (
                              <div key={hNum}>
                                {heats.size > 1 && (
                                  <div className="mb-1 text-[11px] font-bold text-slate-700">
                                    ▸ 第 {hNum} 組
                                  </div>
                                )}
                                <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 text-[11px]">
                                  {hRows.map((r) => (
                                    <div key={r.id} className="flex items-center gap-1.5">
                                      <span className="inline-block w-5 text-center font-mono font-bold text-slate-700">
                                        ({r.laneNo})
                                      </span>
                                      <span className="font-semibold text-slate-800">{r.className}</span>
                                      <span className="truncate text-slate-900">{r.cname}</span>
                                      {booklet.showAthleteNo && r.athleteNo && (
                                        <span className="font-mono text-[10px] text-slate-400">
                                          {r.athleteNo}
                                        </span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          /* 田賽出場名單 */
                          <div className="grid grid-cols-3 gap-x-2 gap-y-0.5 text-[11px]">
                            {rows.map((r) => (
                              <div key={r.id} className="flex items-center gap-1">
                                <span className="font-mono text-slate-500">{r.laneNo}.</span>
                                <span className="font-semibold">{r.className}</span>
                                <span className="truncate">{r.cname}</span>
                                {booklet.showAthleteNo && r.athleteNo && (
                                  <span className="font-mono text-[10px] text-slate-400">
                                    ({r.athleteNo})
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* 歷屆大會紀錄總表 */}
            {booklet.includeRecords && (
              <div>
                {printHeader('歷屆大會紀錄總表')}
                <table className="w-full border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-100">
                      <th className="border border-slate-400 px-2 py-1.5 text-center">組別</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-left">比賽項目</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">大會紀錄</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-left">紀錄保持者</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">班別 / 社別</th>
                      <th className="border border-slate-400 px-2 py-1.5 text-center">年份</th>
                    </tr>
                  </thead>
                  <tbody>
                    {db.events
                      .filter((ev) => ev.round !== 'HEAT' && ev.record)
                      .map((ev) => (
                        <tr key={ev.code}>
                          <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">
                            {ev.grade}組
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 font-medium">
                            {ev.name.replace(/\(決賽\)|\(決\)/g, '')}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center font-mono font-bold text-slate-900">
                            {ev.record}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5">
                            {ev.recordHolder || '—'}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center">
                            {ev.recordHouseOrClass || '—'}
                          </td>
                          <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">
                            {ev.recordYear || '—'}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}

        {/* 1. 秩序冊 */}
        {report === 'programme' && (
          <div>
            {printHeader('賽程秩序總表')}
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 px-2 py-1.5 text-center">項次</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">時間</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">項目編號</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">比賽項目名稱</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">賽制</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">組數</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">大會紀錄</th>
                </tr>
              </thead>
              <tbody>
                {sortedProgramme.map((p) => {
                  const ev = eventMap.get(p.eventCode);
                  return (
                    <tr key={p.id}>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">{p.eventNum}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">{p.time}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-mono">{p.eventCode}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-semibold">{ev?.name || p.eventCode}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        {ev?.round === 'HEAT' ? '初賽' : '決賽'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">{p.totalHeats}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">
                        {ev?.record || '—'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* 2. 徑賽裁判記錄紙 (RECSHEET_TRACK) */}
        {report === 'track_sheet' && (
          <div className="space-y-8">
            {trackEvents
              .filter((ev) => filterCode === 'ALL' || ev.code === filterCode)
              .map((ev) => {
                const rows = db.laneResults
                  .filter((r) => r.eventCode === ev.code)
                  .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo);
                if (rows.length === 0) return null;
                const heats = new Map<number, typeof rows>();
                rows.forEach((r) => {
                  if (!heats.has(r.heatNum)) heats.set(r.heatNum, []);
                  heats.get(r.heatNum)!.push(r);
                });
                return [...heats.entries()].map(([hNum, hRows]) => (
                  <div key={`${ev.code}_${hNum}`} className="print-page-break">
                    {printHeader('徑賽成績記錄表')}
                    <div className="mb-3 flex flex-wrap justify-between rounded border border-slate-400 bg-slate-50 px-3 py-2 text-xs">
                      <span>
                        <strong>項目：</strong>
                        {ev.name} ({ev.code})
                      </span>
                      <span>
                        <strong>組別：</strong>第 {hNum} 組 / 共 {heats.size} 組
                      </span>
                      <span>
                        <strong>大會紀錄：</strong>
                        {ev.record || '無'} {ev.recordHolder && `(${ev.recordHolder})`}
                      </span>
                    </div>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="w-14 border border-slate-400 px-2 py-2 text-center">線道</th>
                          <th className="w-20 border border-slate-400 px-2 py-2 text-center">編號</th>
                          <th className="w-16 border border-slate-400 px-2 py-2 text-center">班別</th>
                          <th className="border border-slate-400 px-2 py-2 text-left">運動員姓名 / 隊伍</th>
                          <th className="w-28 border border-slate-400 px-2 py-2 text-center">計時成績</th>
                          <th className="w-16 border border-slate-400 px-2 py-2 text-center">名次</th>
                          <th className="w-24 border border-slate-400 px-2 py-2 text-center">備註 (ABS/DQ)</th>
                        </tr>
                      </thead>
                      <tbody>
                        {hRows.map((r) => (
                          <tr key={r.id}>
                            <td className="border border-slate-400 px-2 py-3 text-center text-sm font-bold">
                              {r.laneNo}
                            </td>
                            <td className="border border-slate-400 px-2 py-3 text-center font-mono">
                              {r.athleteNo}
                            </td>
                            <td className="border border-slate-400 px-2 py-3 text-center font-semibold">
                              {r.className}
                            </td>
                            <td className="border border-slate-400 px-2 py-3 font-medium">
                              {r.cname} {r.ename && <span className="text-slate-500">({r.ename})</span>}
                            </td>
                            <td className="border border-slate-400 px-2 py-3 text-center font-mono">
                              {ev.round === 'FINAL' && r.status === '' ? '' : r.record || ''}
                            </td>
                            <td className="border border-slate-400 px-2 py-3 text-center font-bold">
                              {ev.round === 'FINAL' && r.status === '' ? '' : r.heatPos || ''}
                            </td>
                            <td className="border border-slate-400 px-2 py-3 text-center">{r.remarks}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="mt-8 flex justify-between text-xs text-slate-700">
                      <span>終點裁判簽署：______________________</span>
                      <span>主計時員簽署：______________________</span>
                      <span>輸入員核對：______________________</span>
                    </div>
                  </div>
                ));
              })}
          </div>
        )}

        {/* 3. 田賽裁判記錄紙 (RECSHEET_FIELD) */}
        {report === 'field_sheet' && (
          <div className="space-y-8">
            {fieldEvents
              .filter((ev) => filterCode === 'ALL' || ev.code === filterCode)
              .map((ev) => {
                const rows = db.laneResults
                  .filter((r) => r.eventCode === ev.code)
                  .sort((a, b) => a.laneNo - b.laneNo);
                if (rows.length === 0) return null;
                return (
                  <div key={ev.code} className="print-page-break">
                    {printHeader('田賽成績記錄表')}
                    <div className="mb-3 flex flex-wrap justify-between rounded border border-slate-400 bg-slate-50 px-3 py-2 text-xs">
                      <span>
                        <strong>項目：</strong>
                        {ev.name} ({ev.code})
                      </span>
                      <span>
                        <strong>參賽人數：</strong>
                        {rows.length} 人
                      </span>
                      <span>
                        <strong>大會紀錄：</strong>
                        {ev.record || '無'} {ev.recordHolder && `(${ev.recordHolder})`}
                      </span>
                    </div>
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="w-10 border border-slate-400 px-1.5 py-2 text-center">序</th>
                          <th className="w-16 border border-slate-400 px-1.5 py-2 text-center">班別</th>
                          <th className="border border-slate-400 px-2 py-2 text-left">姓名 (編號)</th>
                          <th className="w-20 border border-slate-400 px-1.5 py-2 text-center">第一次</th>
                          <th className="w-20 border border-slate-400 px-1.5 py-2 text-center">第二次</th>
                          <th className="w-20 border border-slate-400 px-1.5 py-2 text-center">第三次</th>
                          <th className="w-20 border border-slate-400 px-1.5 py-2 text-center">最佳成績</th>
                          <th className="w-12 border border-slate-400 px-1.5 py-2 text-center">名次</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((r) => (
                          <tr key={r.id}>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-bold">
                              {r.laneNo}
                            </td>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-semibold">
                              {r.className}
                            </td>
                            <td className="border border-slate-400 px-2 py-2.5 font-medium">
                              {r.cname} <span className="font-mono text-[10px] text-slate-500">{r.athleteNo}</span>
                            </td>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-mono">
                              {r.attempts?.[0] || ''}
                            </td>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-mono">
                              {r.attempts?.[1] || ''}
                            </td>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-mono">
                              {r.attempts?.[2] || ''}
                            </td>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-mono font-bold">
                              {r.record}
                            </td>
                            <td className="border border-slate-400 px-1.5 py-2.5 text-center font-bold">
                              {r.finalPos || ''}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="mt-8 flex justify-between text-xs text-slate-700">
                      <span>田賽主裁判簽署：______________________</span>
                      <span>記錄員簽署：______________________</span>
                    </div>
                  </div>
                );
              })}
          </div>
        )}

        {/* 4. 運動員號碼布 / 參賽證 (IDTAG) */}
        {report === 'id_tags' && (
          <div>
            <div className="grid grid-cols-2 gap-4">
              {db.students
                .filter((s) => filterClass === 'ALL' || s.className === filterClass)
                .sort((a, b) => a.className.localeCompare(b.className) || a.classNo - b.classNo)
                .map((s) => {
                  const stuEntries = db.entries.filter((e) => e.studentId === s.id);
                  return (
                    <div
                      key={s.id}
                      className="avoid-break rounded-xl border-2 border-slate-900 p-4 text-center"
                    >
                      <div className="text-[11px] font-bold text-slate-600">
                        {db.config.schoolName} · {db.config.meetTitle}
                      </div>
                      <div className="my-2 font-mono text-4xl font-black tracking-widest text-slate-950">
                        {s.athleteNo}
                      </div>
                      <div className="text-lg font-extrabold text-slate-900">
                        {s.className} ({s.classNo}號) {s.cname}
                      </div>
                      <div className="mt-1 text-xs text-slate-600">
                        組別：{s.grade}組 · {s.sex === 'M' ? '男子' : '女子'}
                        {s.house && ` · 社別：${s.house}`}
                      </div>
                      <div className="mt-2 border-t border-dashed border-slate-300 pt-1.5 text-[11px] text-slate-700">
                        參賽項目：{stuEntries.map((e) => e.eventCode).join('、') || '（暫未報名）'}
                      </div>
                    </div>
                  );
                })}
            </div>
          </div>
        )}

        {/* 5. 各班報名核對表 */}
        {report === 'class_entries' && (
          <div className="space-y-8">
            {allClasses
              .filter((c) => filterClass === 'ALL' || c === filterClass)
              .map((cls) => {
                const stus = db.students
                  .filter((s) => s.className === cls)
                  .sort((a, b) => a.classNo - b.classNo);
                return (
                  <div key={cls} className="print-page-break">
                    {printHeader(`${cls} 班學生報名核對表`)}
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-100">
                          <th className="w-12 border border-slate-400 px-2 py-1.5 text-center">號數</th>
                          <th className="w-20 border border-slate-400 px-2 py-1.5 text-center">編號</th>
                          <th className="w-24 border border-slate-400 px-2 py-1.5 text-left">姓名</th>
                          <th className="w-12 border border-slate-400 px-2 py-1.5 text-center">性別</th>
                          <th className="border border-slate-400 px-2 py-1.5 text-left">已報項目</th>
                        </tr>
                      </thead>
                      <tbody>
                        {stus.map((s) => {
                          const ents = db.entries.filter((e) => e.studentId === s.id);
                          return (
                            <tr key={s.id}>
                              <td className="border border-slate-300 px-2 py-1.5 text-center">{s.classNo}</td>
                              <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">
                                {s.athleteNo}
                              </td>
                              <td className="border border-slate-300 px-2 py-1.5 font-semibold">{s.cname}</td>
                              <td className="border border-slate-300 px-2 py-1.5 text-center">
                                {s.sex === 'M' ? '男' : '女'}
                              </td>
                              <td className="border border-slate-300 px-2 py-1.5">
                                {ents.map((e) => e.eventCode).join('、') || '—'}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                );
              })}
          </div>
        )}

        {/* 6. 缺席名單 */}
        {report === 'absentees' && (
          <div>
            {printHeader('運動員缺席名單 (ABSENTEELIST)')}
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 px-2 py-1.5">班別</th>
                  <th className="border border-slate-400 px-2 py-1.5">編號</th>
                  <th className="border border-slate-400 px-2 py-1.5">姓名</th>
                  <th className="border border-slate-400 px-2 py-1.5">缺席項目</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-right">扣分</th>
                </tr>
              </thead>
              <tbody>
                {absentees.map((a) => (
                  <tr key={a.id}>
                    <td className="border border-slate-300 px-2 py-1.5 font-semibold">{a.className}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-mono">{a.athleteNo}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{a.cname}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{a.eventCode}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-right font-mono">{a.absScore}</td>
                  </tr>
                ))}
                {absentees.length === 0 && (
                  <tr>
                    <td colSpan={5} className="border border-slate-300 px-4 py-8 text-center text-slate-500">
                      目前沒有任何缺席記錄。
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* 7. 獲獎名單 */}
        {report === 'winners' && (
          <div>
            {printHeader('各項決賽前三名獲獎名單')}
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100">
                  <th className="border border-slate-400 px-2 py-1.5 text-left">比賽項目</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">名次</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">班別</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">得獎學生 / 隊伍</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-center">成績</th>
                  <th className="border border-slate-400 px-2 py-1.5 text-left">備註</th>
                </tr>
              </thead>
              <tbody>
                {standings.winnersList.map((w) => (
                  <tr key={w.id}>
                    <td className="border border-slate-300 px-2 py-1.5 font-semibold">{w.eventName}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">
                      第 {w.finalPos} 名
                    </td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center">{w.className}</td>
                    <td className="border border-slate-300 px-2 py-1.5 font-medium">{w.cname}</td>
                    <td className="border border-slate-300 px-2 py-1.5 text-center font-mono">{w.record}</td>
                    <td className="border border-slate-300 px-2 py-1.5">{w.remarks}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 8. 總成績報告 */}
        {report === 'overall' && (
          <div className="space-y-6">
            {printHeader('班際與個人全場總成績報告')}
            <div>
              <h3 className="mb-2 text-sm font-bold">一、全校班際總成績排名</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2 py-1.5 text-center">排名</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-center">班別</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-center">冠軍數</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-center">亞軍數</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-center">季軍數</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-right">總分</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.classStandings.map((c, idx) => (
                    <tr key={c.className}>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">{idx + 1}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-semibold">
                        {c.className} 班
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">{c.gold}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">{c.silver}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">{c.bronze}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">
                        {c.totalScore}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div>
              <h3 className="mb-2 text-sm font-bold">二、個人積分前 15 名</h3>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100">
                    <th className="border border-slate-400 px-2 py-1.5 text-center">排名</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-center">班別</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-left">姓名</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-center">組別/性別</th>
                    <th className="border border-slate-400 px-2 py-1.5 text-right">個人總分</th>
                  </tr>
                </thead>
                <tbody>
                  {standings.individualStandings.slice(0, 15).map((ind, idx) => (
                    <tr key={ind.studentId}>
                      <td className="border border-slate-300 px-2 py-1.5 text-center font-bold">{idx + 1}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">{ind.className}</td>
                      <td className="border border-slate-300 px-2 py-1.5 font-semibold">{ind.cname}</td>
                      <td className="border border-slate-300 px-2 py-1.5 text-center">
                        {ind.grade}組 / {ind.sex === 'M' ? '男' : '女'}
                      </td>
                      <td className="border border-slate-300 px-2 py-1.5 text-right font-mono font-bold">
                        {ind.totalScore}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
