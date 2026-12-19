import React, { useState } from 'react';
import {
  Archive,
  CheckCircle2,
  Download,
  FolderInput,
  Plus,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import type { SchoolConfig, ServiceTeam, SportsDatabase } from '../types.ts';
import {
  createServerBackup,
  downloadTextFile,
  importCapsFolderFiles,
  restoreServerBackup,
  type CapsFolderImportSummary,
  type ServerInfo,
} from '../api.ts';
import { createBlankDatabase, createDemoDatabase } from '../data/demoSeed.ts';
import { generateHeatsForEvent } from '../engine/sportsEngine.ts';

interface SetupPageProps {
  db: SportsDatabase;
  serverInfo: ServerInfo | null;
  isAdmin?: boolean;
  currentUserEmail?: string | null;
  onUpdateDb: (updater: (prev: SportsDatabase) => SportsDatabase) => void;
  onRefreshServerInfo: () => void;
  onNotify: (msg: string) => void;
}

export const SetupPage: React.FC<SetupPageProps> = ({
  db,
  serverInfo,
  isAdmin = false,
  currentUserEmail,
  onUpdateDb,
  onRefreshServerInfo,
  onNotify,
}) => {
  const [cfg, setCfg] = useState<SchoolConfig>(db.config);
  const [newHouse, setNewHouse] = useState({ code: '', name: '', color: '#6366f1' });
  const [newTeam, setNewTeam] = useState({ code: '', name: '', bonusScore: 1 });
  const [capsPreview, setCapsPreview] = useState<CapsFolderImportSummary | null>(null);
  const [capsLoading, setCapsLoading] = useState(false);

  const handleCapsFolderSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setCapsLoading(true);
    try {
      const res = await importCapsFolderFiles(files);
      if (!res.ok || !res.summary) {
        onNotify(res.error || '解析舊 CAPS 資料夾失敗');
      } else {
        setCapsPreview(res.summary);
      }
    } finally {
      setCapsLoading(false);
      e.target.value = '';
    }
  };

  const handleApplyCapsMigration = (laneMode: 'keepOriginal' | 'autoGenerate' | 'none') => {
    if (!capsPreview) return;
    const nextConfig: SchoolConfig = {
      ...cfg,
      schoolName: capsPreview.schoolName || cfg.schoolName,
      meetTitle: capsPreview.meetTitle || cfg.meetTitle,
      laneOrder: capsPreview.laneOrder.length >= 4 ? capsPreview.laneOrder : cfg.laneOrder,
      positionScores:
        capsPreview.positionScores.length >= 4 ? capsPreview.positionScores : cfg.positionScores,
      houses: capsPreview.houses.length > 0 ? capsPreview.houses : cfg.houses,
    };

    onUpdateDb((prev) => {
      const nextEvents = capsPreview.events.length > 0 ? capsPreview.events : prev.events;
      const nextStudents = capsPreview.students.length > 0 ? capsPreview.students : prev.students;
      const nextEntries = capsPreview.entries.length > 0 ? capsPreview.entries : prev.entries;
      const nextProgramme =
        capsPreview.programme.length > 0 ? capsPreview.programme : prev.programme;

      const nextLaneResults =
        laneMode === 'keepOriginal' && capsPreview.laneResults?.length > 0
          ? capsPreview.laneResults
          : laneMode === 'autoGenerate'
            ? nextEvents
                .filter((ev) => ev.round !== 'FINAL')
                .flatMap((ev) => generateHeatsForEvent(ev, nextEntries, nextStudents, nextConfig))
            : [];

      return {
        ...prev,
        config: nextConfig,
        students: nextStudents,
        events: nextEvents,
        entries: nextEntries,
        programme: nextProgramme,
        laneResults: nextLaneResults,
      };
    });

    setCfg(nextConfig);
    setCapsPreview(null);
    onNotify(
      laneMode === 'keepOriginal'
        ? '已完成舊 CAPS 一鍵遷移，並完整保留原 PDF 線道編排！'
        : laneMode === 'autoGenerate'
          ? '已完成舊 CAPS 資料夾一鍵遷移，並自動產生全體項目分組編道！'
          : '已完成舊 CAPS 資料夾一鍵遷移！'
    );
  };

  const handleSaveConfig = () => {
    const fmt = cfg.parentChildRelayFormat || '4x100';
    onUpdateDb((prev) => ({
      ...prev,
      config: { ...cfg, parentChildRelayFormat: fmt },
      events: prev.events.map((ev) => {
        if (ev.code === '親子接力' || ev.name.includes('親子接力')) {
          return { ...ev, name: `親子接力賽${fmt}米` };
        }
        return ev;
      }),
    }));
    onNotify(`已儲存系統設定（親子接力賽制：${fmt}米）`);
  };

  const handleBackup = async () => {
    const res = await createServerBackup();
    if (res.ok) {
      onRefreshServerInfo();
      onNotify(`已建立備份：${res.filename}`);
    } else {
      onNotify(res.error || '備份失敗');
    }
  };

  const handleRestore = async (filename: string) => {
    if (!window.confirm(`確定要還原備份「${filename}」嗎？目前的資料將被取代。`)) return;
    const res = await restoreServerBackup(filename);
    if (res.ok && res.data) {
      onUpdateDb(() => res.data!);
      setCfg(res.data.config);
      onNotify(`已還原備份：${filename}`);
    } else {
      onNotify(res.error || '還原失敗');
    }
  };

  const handleExportJson = () => {
    downloadTextFile(
      `陸運會完整資料_${db.config.schoolYear}.json`,
      JSON.stringify(db, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as SportsDatabase;
        if (!parsed.config || !Array.isArray(parsed.students)) {
          throw new Error('JSON 格式不符');
        }
        onUpdateDb(() => parsed);
        setCfg(parsed.config);
        onNotify('已匯入完整 JSON 資料庫');
      } catch (err) {
        onNotify(`匯入失敗：${(err as Error).message}`);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const addHouse = () => {
    if (!newHouse.code.trim() || !newHouse.name.trim()) return;
    setCfg((c) => ({
      ...c,
      houses: [
        ...c.houses,
        { code: newHouse.code.trim().toUpperCase(), name: newHouse.name.trim(), color: newHouse.color },
      ],
    }));
    setNewHouse({ code: '', name: '', color: '#6366f1' });
  };

  const addServiceTeam = () => {
    if (!newTeam.code.trim() || !newTeam.name.trim()) return;
    const team: ServiceTeam = {
      code: newTeam.code.trim().toUpperCase(),
      name: newTeam.name.trim(),
      classScore: true,
      houseScore: true,
      bonusScore: newTeam.bonusScore,
      memberIds: [],
    };
    onUpdateDb((prev) => ({ ...prev, serviceTeams: [...(prev.serviceTeams || []), team] }));
    setNewTeam({ code: '', name: '', bonusScore: 1 });
    onNotify(`已新增服務團隊「${team.name}」`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">系統設定與備份管理</h1>
          <p className="text-sm text-slate-500">設定學校資料、線道編排次序、計分標準、組別與社別（對應原 CAPS 系統設定）</p>
        </div>
        <button
          onClick={handleSaveConfig}
          className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
        >
          <Save className="h-4 w-4" /> 儲存所有設定
        </button>
      </div>

      {/* 一鍵無痛遷移舊 CAPS 資料夾 */}
      <section className="rounded-2xl border-2 border-indigo-200 bg-gradient-to-r from-indigo-50 via-blue-50 to-white p-6 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-indigo-100 px-2.5 py-0.5 text-xs font-bold text-indigo-800">
              無痛升級精靈
            </div>
            <h2 className="mt-1.5 flex items-center gap-2 text-lg font-bold text-slate-900">
              <FolderInput className="h-5 w-5 text-indigo-600" />
              一鍵匯入舊 CAPS 整個資料夾
            </h2>
            <p className="mt-1 text-xs text-slate-600">
              直接選取您原有的舊 CAPS 資料夾（例如 <code className="rounded bg-white px-1">2025-12-20運動會CAPS</code>），系統會自動一次讀取校名、屆數、學生名單、項目與歷屆紀錄、報名資料及賽程表，免逐一上傳！
            </p>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700">
            <FolderInput className="h-4 w-4" />
            {capsLoading ? '正在掃描解析...' : '選擇舊 CAPS 資料夾'}
            <input
              type="file"
              webkitdirectory=""
              multiple
              onChange={handleCapsFolderSelect}
              className="hidden"
            />
          </label>
        </div>

        {capsPreview && (
          <div className="mt-4 rounded-xl border border-indigo-200 bg-white p-4 shadow-sm">
            <div className="mb-2 text-sm font-bold text-indigo-900">
              ✅ 已成功掃描舊 CAPS 資料夾（偵測到：{capsPreview.detectedFiles.join('、')}）
            </div>
            <div className="grid grid-cols-2 gap-3 text-xs md:grid-cols-5">
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-slate-500">學校與運動會</div>
                <div className="mt-0.5 font-bold text-slate-900">
                  {capsPreview.schoolName || '（維持現有）'}
                </div>
                <div className="text-slate-600">{capsPreview.meetTitle}</div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-slate-500">學生名單</div>
                <div className="mt-0.5 text-lg font-black text-blue-700">
                  {capsPreview.students.length} 人
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-slate-500">比賽項目與紀錄</div>
                <div className="mt-0.5 text-lg font-black text-emerald-700">
                  {capsPreview.events.length} 項
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-slate-500">報名人次</div>
                <div className="mt-0.5 text-lg font-black text-indigo-700">
                  {capsPreview.entries.length} 筆
                </div>
              </div>
              <div className="rounded-lg bg-slate-50 p-2.5">
                <div className="text-slate-500">賽程表項目</div>
                <div className="mt-0.5 text-lg font-black text-amber-700">
                  {capsPreview.programme.length} 場
                </div>
              </div>
            </div>
            <div className="mt-4 flex flex-wrap gap-2">
              {capsPreview.laneResults && capsPreview.laneResults.length > 0 && (
                <button
                  type="button"
                  onClick={() => handleApplyCapsMigration('keepOriginal')}
                  className="rounded-xl bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                >
                  確認匯入並保留原有 CAPS 線道編排（{capsPreview.laneResults.length} 條，與原 PDF 一致）
                </button>
              )}
              <button
                type="button"
                onClick={() => handleApplyCapsMigration('autoGenerate')}
                className="rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
              >
                確認匯入並重新自動編道
              </button>
              <button
                type="button"
                onClick={() => handleApplyCapsMigration('none')}
                className="rounded-xl border border-indigo-300 bg-indigo-50 px-4 py-2 text-xs font-semibold text-indigo-800 hover:bg-indigo-100"
              >
                僅匯入資料（稍後手動編道）
              </button>
              <button
                type="button"
                onClick={() => setCapsPreview(null)}
                className="rounded-xl border border-slate-300 bg-white px-4 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
              >
                取消
              </button>
            </div>
          </div>
        )}
      </section>

      {/* 基本資料 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-800">1. 學校及運動會基本資料</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">學校名稱</label>
            <input
              value={cfg.schoolName}
              onChange={(e) => setCfg({ ...cfg, schoolName: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">運動會名稱 / 屆數</label>
            <input
              value={cfg.meetTitle}
              onChange={(e) => setCfg({ ...cfg, meetTitle: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">學年</label>
            <input
              value={cfg.schoolYear}
              onChange={(e) => setCfg({ ...cfg, schoolYear: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">初賽 / 比賽日期</label>
            <input
              type="date"
              value={cfg.heatsDate}
              onChange={(e) => setCfg({ ...cfg, heatsDate: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">決賽日期（單日填相同日期）</label>
            <input
              type="date"
              value={cfg.finalsDate}
              onChange={(e) => setCfg({ ...cfg, finalsDate: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">比賽場地</label>
            <input
              value={cfg.venue}
              onChange={(e) => setCfg({ ...cfg, venue: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>
          <div className="md:col-span-3">
            <label className="mb-1 block text-xs font-semibold text-slate-600">
              學校校徽 / Logo 圖片網址（Cloudinary，留空則使用預設校徽）
            </label>
            <input
              type="url"
              placeholder="https://res.cloudinary.com/..."
              value={cfg.schoolLogoUrl || ''}
              onChange={(e) => setCfg({ ...cfg, schoolLogoUrl: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>
      </section>

      {/* 計分與線道規則 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-800">2. 線道編排與計分標準 (SYSLANE)</h2>
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">跑道總數</label>
            <input
              type="number"
              min={4}
              max={10}
              value={cfg.numLanes}
              onChange={(e) => setCfg({ ...cfg, numLanes: Number(e.target.value) || 8 })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">每生個人限報項數</label>
            <input
              type="number"
              min={1}
              max={8}
              value={cfg.maxEventsPerStudent}
              onChange={(e) => setCfg({ ...cfg, maxEventsPerStudent: Number(e.target.value) || 3 })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">破紀錄加分</label>
            <input
              type="number"
              value={cfg.newRecordBonus}
              onChange={(e) => setCfg({ ...cfg, newRecordBonus: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">平紀錄加分</label>
            <input
              type="number"
              value={cfg.equalRecordBonus}
              onChange={(e) => setCfg({ ...cfg, equalRecordBonus: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">達標加分</label>
            <input
              type="number"
              value={cfg.standardBonus}
              onChange={(e) => setCfg({ ...cfg, standardBonus: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">參與分 (出賽即獲)</label>
            <input
              type="number"
              value={cfg.participationBonus}
              onChange={(e) => setCfg({ ...cfg, participationBonus: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">缺席扣分 (例: 0 或 -1)</label>
            <input
              type="number"
              value={cfg.absentPenalty}
              onChange={(e) => setCfg({ ...cfg, absentPenalty: Number(e.target.value) })}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">主要錦標賽制</label>
            <select
              value={cfg.championshipMode}
              onChange={(e) =>
                setCfg({ ...cfg, championshipMode: e.target.value as SchoolConfig['championshipMode'] })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            >
              <option value="class">只設班際錦標</option>
              <option value="house">只設社際錦標</option>
              <option value="both">班際 + 社際並行</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">親子接力賽制格式</label>
            <select
              value={cfg.parentChildRelayFormat || '4x100'}
              onChange={(e) =>
                setCfg({
                  ...cfg,
                  parentChildRelayFormat: e.target.value as '2x100' | '2x200' | '4x100',
                })
              }
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold text-blue-800"
            >
              <option value="2x100">2×100 米 (2x100)</option>
              <option value="2x200">2×200 米 (2x200)</option>
              <option value="4x100">4×100 米 (4x100)</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-6">
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={cfg.relayDoublePoints}
              onChange={(e) => setCfg({ ...cfg, relayDoublePoints: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            接力賽名次雙倍計分
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={cfg.enforceTrackFieldRule}
              onChange={(e) => setCfg({ ...cfg, enforceTrackFieldRule: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            報滿 3 項時強制檢查「兩田一徑 / 兩徑一田」
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={cfg.onlineEntryEnabled}
              onChange={(e) => setCfg({ ...cfg, onlineEntryEnabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            啟用網上自助報名模式
          </label>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input
              type="checkbox"
              checked={cfg.publicPortalEnabled !== false}
              onChange={(e) => setCfg({ ...cfg, publicPortalEnabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300 text-blue-600"
            />
            開放家長 QR Code 唯讀查詢頁（免登入查子女線道與成績）
          </label>
        </div>

        <div className="mt-5 overflow-x-auto">
          <table className="w-full border-collapse text-center text-sm">
            <thead>
              <tr className="bg-slate-100 text-slate-700">
                <th className="border border-slate-200 px-3 py-2 text-left">名次 / 種子序</th>
                {Array.from({ length: 8 }, (_, i) => (
                  <th key={i} className="border border-slate-200 px-2 py-2">
                    第 {i + 1} 名
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr>
                <td className="border border-slate-200 bg-slate-50 px-3 py-2 text-left font-medium">
                  名次得分
                </td>
                {Array.from({ length: 8 }, (_, i) => (
                  <td key={i} className="border border-slate-200 p-1">
                    <input
                      type="number"
                      value={cfg.positionScores[i] ?? 0}
                      onChange={(e) => {
                        const next = [...cfg.positionScores];
                        next[i] = Number(e.target.value);
                        setCfg({ ...cfg, positionScores: next });
                      }}
                      className="w-14 rounded border border-slate-300 px-1 py-1 text-center text-sm"
                    />
                  </td>
                ))}
              </tr>
              <tr>
                <td className="border border-slate-200 bg-slate-50 px-3 py-2 text-left font-medium">
                  決賽編配線道
                </td>
                {Array.from({ length: 8 }, (_, i) => (
                  <td key={i} className="border border-slate-200 p-1">
                    <input
                      type="number"
                      min={1}
                      max={10}
                      value={cfg.laneOrder[i] ?? i + 1}
                      onChange={(e) => {
                        const next = [...cfg.laneOrder];
                        next[i] = Number(e.target.value);
                        setCfg({ ...cfg, laneOrder: next });
                      }}
                      className="w-14 rounded border border-slate-300 px-1 py-1 text-center text-sm"
                    />
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      {/* 社別與服務隊伍 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-bold text-slate-800">3. 社別設定 (SYSHOUSE)</h2>
          <p className="mb-4 text-xs text-slate-500">如貴校只採用「班際」賽制，可留空學生的社別欄位。</p>
          <div className="space-y-2">
            {cfg.houses.map((h, idx) => (
              <div key={h.code + idx} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                <div className="flex items-center gap-3">
                  <span className="h-4 w-4 rounded-full" style={{ backgroundColor: h.color }} />
                  <span className="font-mono text-xs font-bold text-slate-500">{h.code}</span>
                  <span className="text-sm font-medium text-slate-800">{h.name}</span>
                </div>
                <button
                  onClick={() => setCfg({ ...cfg, houses: cfg.houses.filter((_, i) => i !== idx) })}
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              placeholder="代碼(如R)"
              value={newHouse.code}
              onChange={(e) => setNewHouse({ ...newHouse, code: e.target.value })}
              className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              placeholder="社名(如紅社)"
              value={newHouse.name}
              onChange={(e) => setNewHouse({ ...newHouse, name: e.target.value })}
              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              type="color"
              value={newHouse.color}
              onChange={(e) => setNewHouse({ ...newHouse, color: e.target.value })}
              className="h-9 w-10 cursor-pointer rounded border border-slate-300"
            />
            <button
              onClick={addHouse}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-sm text-white hover:bg-slate-700"
            >
              <Plus className="h-4 w-4" /> 新增
            </button>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
          <h2 className="mb-3 text-lg font-bold text-slate-800">4. 服務團隊與工作人員加分 (TEAMS)</h2>
          <p className="mb-4 text-xs text-slate-500">如計時組、童軍、救傷服務等，可設定服務同學為所屬班別或社別加分。</p>
          <div className="space-y-2">
            {(db.serviceTeams || []).map((t) => (
              <div key={t.code} className="flex items-center justify-between rounded-lg border border-slate-200 px-3 py-2">
                <div>
                  <span className="font-medium text-slate-800">{t.name}</span>
                  <span className="ml-2 font-mono text-xs text-slate-400">{t.code}</span>
                  <span className="ml-2 rounded bg-emerald-50 px-2 py-0.5 text-xs text-emerald-700">
                    每人 +{t.bonusScore} 分
                  </span>
                </div>
                <button
                  onClick={() =>
                    onUpdateDb((prev) => ({
                      ...prev,
                      serviceTeams: prev.serviceTeams.filter((x) => x.code !== t.code),
                    }))
                  }
                  className="text-slate-400 hover:text-red-600"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-2">
            <input
              placeholder="代碼"
              value={newTeam.code}
              onChange={(e) => setNewTeam({ ...newTeam, code: e.target.value })}
              className="w-24 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              placeholder="團隊名稱"
              value={newTeam.name}
              onChange={(e) => setNewTeam({ ...newTeam, name: e.target.value })}
              className="flex-1 rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
            />
            <input
              type="number"
              value={newTeam.bonusScore}
              onChange={(e) => setNewTeam({ ...newTeam, bonusScore: Number(e.target.value) })}
              className="w-16 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
            />
            <button
              onClick={addServiceTeam}
              className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-sm text-white hover:bg-slate-700"
            >
              <Plus className="h-4 w-4" /> 新增
            </button>
          </div>
        </section>
      </div>

      {/* 備份與資料重置 */}
      <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-lg font-bold text-slate-800">5. 資料備份、還原與初始化</h2>
        <div className="flex flex-wrap gap-3">
          <button
            onClick={handleBackup}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-700"
          >
            <Archive className="h-4 w-4" /> 建立伺服器即時備份
          </button>
          <button
            onClick={handleExportJson}
            className="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> 匯出完整 JSON 檔案
          </button>
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50">
            <Upload className="h-4 w-4" /> 匯入 JSON 備份檔
            <input type="file" accept=".json" onChange={handleImportJson} className="hidden" />
          </label>
          <button
            onClick={() => {
              if (!window.confirm('確定要載入內建「小學示範資料」嗎？現有資料將被取代。')) return;
              const demo = createDemoDatabase();
              onUpdateDb(() => demo);
              setCfg(demo.config);
              onNotify('已載入小學示範資料庫');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100"
          >
            <RotateCcw className="h-4 w-4" /> 重置為示範資料
          </button>
          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                if (
                  !window.confirm(
                    '⚠️ 管理員測試重置：\n\n確定要「重設所有成績記錄及點名」嗎？\n\n• 會保留：全部學生名單、比賽項目、報名、賽程與分組線道\n• 會清空：所有成績、田賽試跳、檢錄報到、缺席/犯規、名次分數、組別完成狀態、完成賽事鎖定及司令台已處理消息'
                  )
                ) {
                  return;
                }
                onUpdateDb((prev) => {
                  const eventMap = new Map(prev.events.map((e) => [e.code, e]));
                  return {
                    ...prev,
                    // 清空所有初賽晉級產生的「決賽 (FINAL)」名單（同步消除紫色脈衝邊框），保留初賽與直接決賽編道並清空成績點名
                    laneResults: prev.laneResults
                      .filter((r) => eventMap.get(r.eventCode)?.round !== 'FINAL')
                      .map((r) => {
                        const ev = eventMap.get(r.eventCode);
                        const isField = ev?.type === 'F' || Boolean(r.attempts);
                        return {
                          ...r,
                          attempts: isField ? ['', '', ''] : undefined,
                          record: '',
                          status: '',
                          checkedIn: false,
                          heatPos: undefined,
                          finalPos: undefined,
                          isNewRecord: false,
                          isEqualRecord: false,
                          isStandard: false,
                          posScore: 0,
                          recScore: 0,
                          stdScore: 0,
                          partScore: 0,
                          absScore: 0,
                          totalScore: 0,
                          remarks: '',
                          locked: false,
                          heatDone: false,
                          updatedBy: undefined,
                          updatedAt: undefined,
                        };
                      }),
                    brokenRecords: [],
                    handledAnnouncements: {},
                    awardedItems: {},
                    rainyPlan: { active: false, decisions: {} },
                    autoTiming: {},
                    auditLogs: [],
                  };
                });
                onNotify('已重設所有成績記錄、點名與決賽晉級名單（學生、報名與初賽編道均保留）！');
              }}
              className="inline-flex items-center gap-2 rounded-xl border-2 border-rose-500 bg-rose-600 px-4 py-2 text-sm font-bold text-white shadow-xs hover:bg-rose-700"
            >
              <RotateCcw className="h-4 w-4" /> 重設所有成績記錄及點名（僅限管理員）
            </button>
          )}
          <button
            onClick={() => {
              if (!window.confirm('確定要清空學生、報名與成績資料，開始新一屆運動會嗎？（會保留預設項目清單）'))
                return;
              const blank = createBlankDatabase(cfg.schoolName);
              onUpdateDb(() => blank);
              setCfg(blank.config);
              onNotify('已清空資料，準備開始新一屆運動會');
            }}
            className="inline-flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
          >
            <Trash2 className="h-4 w-4" /> 清空資料（開新學年）
          </button>
        </div>
        {currentUserEmail && (
          <div className="mt-3 text-xs text-slate-500">
            目前登入帳號：<span className="font-mono font-semibold text-slate-700">{currentUserEmail}</span>
            {isAdmin ? (
              <span className="ml-2 rounded-full bg-teal-100 px-2 py-0.5 font-bold text-teal-800">
                管理員權限
              </span>
            ) : (
              <span className="ml-2 rounded-full bg-slate-100 px-2 py-0.5 text-slate-600">
                一般老師權限（重設成績按鈕僅限管理員顯示）
              </span>
            )}
          </div>
        )}

        {serverInfo && serverInfo.backups.length > 0 && (
          <div className="mt-5">
            <h3 className="mb-2 text-sm font-semibold text-slate-700">伺服器備份歷史</h3>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {serverInfo.backups.map((b) => (
                <div
                  key={b}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <span className="flex items-center gap-2 font-mono text-slate-700">
                    <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                    {b}
                  </span>
                  <button
                    onClick={() => handleRestore(b)}
                    className="font-semibold text-blue-600 hover:underline"
                  >
                    還原
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
