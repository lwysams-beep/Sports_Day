import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CheckCircle2,
  Layers,
  Pencil,
  Plus,
  Shuffle,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { LaneResult, ProgrammeItem, SportsDatabase } from '../types.ts';
import { importLanesFile } from '../api.ts';
import {
  advanceHeatsToFinal,
  detectScheduleConflicts,
  generateHeatsForEvent,
} from '../engine/sportsEngine.ts';

interface ProgrammePageProps {
  db: SportsDatabase;
  onUpdateDb: (updater: (prev: SportsDatabase) => SportsDatabase) => void;
  onNotify: (msg: string) => void;
}

export const ProgrammePage: React.FC<ProgrammePageProps> = ({ db, onUpdateDb, onNotify }) => {
  const [selectedEventCode, setSelectedEventCode] = useState<string>(
    db.programme[0]?.eventCode || db.events[0]?.code || ''
  );
  const [newTime, setNewTime] = useState('09:00');
  const [newCode, setNewCode] = useState(db.events[0]?.code || '');
  const [conflictBuffer, setConflictBuffer] = useState(10);
  const [showConflicts, setShowConflicts] = useState(false);

  // 晉級至決賽後的「已確定」Pop-up 視窗狀態
  const [promotedPopup, setPromotedPopup] = useState<{
    finalCode: string;
    finalName: string;
    rows: LaneResult[];
  } | null>(null);

  // 決賽「手動更改」編輯視窗狀態
  const [manualEditModal, setManualEditModal] = useState<{
    eventCode: string;
    eventName: string;
    rows: LaneResult[];
  } | null>(null);
  const [addStudentId, setAddStudentId] = useState('');

  const conflicts = useMemo(
    () => detectScheduleConflicts(db, conflictBuffer),
    [db, conflictBuffer]
  );

  const eventMap = useMemo(() => new Map(db.events.map((e) => [e.code, e])), [db.events]);

  const sortedProgramme = useMemo(
    () => [...db.programme].sort((a, b) => a.eventNum - b.eventNum),
    [db.programme]
  );

  const selectedEvent = eventMap.get(selectedEventCode);
  const selectedLanes = useMemo(
    () =>
      db.laneResults
        .filter((r) => r.eventCode === selectedEventCode)
        .sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo),
    [db.laneResults, selectedEventCode]
  );

  const groupedByHeat = useMemo(() => {
    const map = new Map<number, typeof selectedLanes>();
    for (const r of selectedLanes) {
      if (!map.has(r.heatNum)) map.set(r.heatNum, []);
      map.get(r.heatNum)!.push(r);
    }
    return [...map.entries()].sort((a, b) => a[0] - b[0]);
  }, [selectedLanes]);

  const handleGenerateAllHeats = () => {
    if (
      !window.confirm(
        '確定要根據最新報名名單，為全部「初賽」及「直接決賽」項目重新自動分組編道嗎？（已有成績的決賽項目不會被清空，但重編項目的未鎖定成績將重置）'
      )
    ) {
      return;
    }
    onUpdateDb((prev) => {
      const keptFinals = prev.laneResults.filter((r) => {
        const ev = prev.events.find((e) => e.code === r.eventCode);
        return ev?.round === 'FINAL';
      });
      const generated = prev.events
        .filter((ev) => ev.round !== 'FINAL')
        .flatMap((ev) => generateHeatsForEvent(ev, prev.entries, prev.students, prev.config));

      const allLanes = [...generated, ...keptFinals];

      // 同步更新賽程表的總組數
      const nextProgramme = prev.programme.map((p) => {
        const rows = allLanes.filter((r) => r.eventCode === p.eventCode);
        const maxHeat = rows.reduce((m, r) => Math.max(m, r.heatNum), 0);
        return { ...p, totalHeats: maxHeat || 1 };
      });

      return { ...prev, laneResults: allLanes, programme: nextProgramme };
    });
    onNotify('已完成全體項目自動分組與編配跑道（同班已自動分散組別）');
  };

  const handleGenerateSingleEvent = (code: string) => {
    const ev = eventMap.get(code);
    if (!ev) return;
    if (ev.round === 'FINAL') {
      onNotify('此為決賽項目，請在對應的「初賽」成績錄入完成後按「一鍵晉級決賽」。');
      return;
    }
    const generated = generateHeatsForEvent(ev, db.entries, db.students, db.config);
    onUpdateDb((prev) => ({
      ...prev,
      laneResults: [...prev.laneResults.filter((r) => r.eventCode !== code), ...generated],
      programme: prev.programme.map((p) =>
        p.eventCode === code
          ? { ...p, totalHeats: generated.reduce((m, r) => Math.max(m, r.heatNum), 1) }
          : p
      ),
    }));
    onNotify(`已為「${ev.name}」產生 ${generated.length} 名參賽者的分組編道`);
  };

  const handleAdvanceToFinal = (heatCode: string) => {
    const heatEv = eventMap.get(heatCode);
    if (!heatEv || !heatEv.linkedFinalCode) {
      onNotify('此項目未設定對應的決賽項目編號，請先於「比賽項目」設定。');
      return;
    }
    const finalEv = eventMap.get(heatEv.linkedFinalCode);
    if (!finalEv) {
      onNotify(`找不到對應決賽項目：${heatEv.linkedFinalCode}`);
      return;
    }
    const heatRows = db.laneResults.filter((r) => r.eventCode === heatCode);
    const finalRows = advanceHeatsToFinal(heatEv, finalEv, heatRows, db.config);
    if (finalRows.length === 0) {
      onNotify('此初賽尚未錄入任何有效成績，無法產生決賽名單！');
      return;
    }
    onUpdateDb((prev) => ({
      ...prev,
      laneResults: [...prev.laneResults.filter((r) => r.eventCode !== finalEv.code), ...finalRows],
    }));
    setSelectedEventCode(finalEv.code);
    setPromotedPopup({
      finalCode: finalEv.code,
      finalName: finalEv.name,
      rows: finalRows,
    });
    onNotify(`已取前 ${finalRows.length} 名自動晉級「${finalEv.name}」並按線道規則編位！`);
  };

  // 開啟決賽名單「手動更改」視窗
  const openManualEditFinal = (code: string, rowsOverride?: LaneResult[]) => {
    const ev = eventMap.get(code);
    if (!ev) return;
    const baseRows = (rowsOverride || db.laneResults.filter((r) => r.eventCode === code))
      .map((r) => ({ ...r }))
      .sort((a, b) => a.laneNo - b.laneNo);
    setAddStudentId('');
    setManualEditModal({
      eventCode: ev.code,
      eventName: ev.name,
      rows: baseRows,
    });
  };

  const handleSaveManualEditFinal = () => {
    if (!manualEditModal) return;
    const sorted = [...manualEditModal.rows].sort((a, b) => a.laneNo - b.laneNo);
    onUpdateDb((prev) => ({
      ...prev,
      laneResults: [
        ...prev.laneResults.filter((r) => r.eventCode !== manualEditModal.eventCode),
        ...sorted,
      ],
    }));
    setManualEditModal(null);
    onNotify(`已手動更新「${manualEditModal.eventCode}」決賽名單（共 ${sorted.length} 人）！`);
  };

  const handleAddStudentToManualFinal = () => {
    if (!manualEditModal || !addStudentId) return;
    const stu = db.students.find((s) => s.id === addStudentId);
    if (!stu) return;
    const usedLanes = new Set(manualEditModal.rows.map((r) => r.laneNo));
    let nextLane = 1;
    while (usedLanes.has(nextLane) && nextLane <= 12) nextLane++;
    const newRow: LaneResult = {
      id: `${manualEditModal.eventCode}_H1_L${nextLane}_${stu.id}_${Date.now()}`,
      eventCode: manualEditModal.eventCode,
      heatNum: 1,
      laneNo: nextLane,
      studentId: stu.id,
      className: stu.className,
      classNo: stu.classNo,
      cname: stu.cname,
      ename: stu.ename,
      athleteNo: stu.athleteNo,
      sex: stu.sex,
      house: stu.house,
      grade: stu.grade,
      record: '',
      status: '',
      posScore: 0,
      recScore: 0,
      stdScore: 0,
      partScore: 0,
      absScore: 0,
      totalScore: 0,
      remarks: '手動加入決賽',
      locked: false,
    };
    setManualEditModal((prev) => (prev ? { ...prev, rows: [...prev.rows, newRow] } : prev));
    setAddStudentId('');
  };

  const handleAddProgramme = () => {
    const ev = eventMap.get(newCode);
    if (!ev) return;
    const nextNum = sortedProgramme.reduce((m, p) => Math.max(m, p.eventNum), 0) + 1;
    const item: ProgrammeItem = {
      id: `prg_${Date.now()}`,
      eventNum: nextNum,
      time: newTime,
      day: 'HEAT_DAY',
      eventCode: ev.code,
      isFinal: ev.round !== 'HEAT',
      totalHeats: 1,
      partBonus: ev.round !== 'HEAT',
      stdBonus: ev.round !== 'HEAT',
      recBonus: true,
      bonusMultiplier: ev.doublePoints ? 2 : 1,
    };
    onUpdateDb((prev) => ({ ...prev, programme: [...prev.programme, item] }));
    onNotify(`已加入賽程項次 #${nextNum}：${ev.name}`);
  };

  const moveProgramme = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= sortedProgramme.length) return;
    const next = [...sortedProgramme];
    [next[idx], next[target]] = [next[target], next[idx]];
    const renumbered = next.map((p, i) => ({ ...p, eventNum: i + 1 }));
    onUpdateDb((prev) => ({ ...prev, programme: renumbered }));
  };

  const updateLaneField = (id: string, patch: { heatNum?: number; laneNo?: number }) => {
    onUpdateDb((prev) => ({
      ...prev,
      laneResults: prev.laneResults.map((r) => (r.id === id ? { ...r, ...patch } : r)),
    }));
  };

  // 接力賽專屬：隨機抽籤重新分配組別與線道（超過跑道數時自動均勻分多組）
  const handleRandomDrawRelayLanes = (code: string) => {
    const rows = db.laneResults.filter((r) => r.eventCode === code);
    if (rows.length <= 1) return;
    const lanes = Math.max(2, db.config.numLanes || 8);
    const laneOrder =
      db.config.laneOrder && db.config.laneOrder.length >= lanes
        ? db.config.laneOrder.slice(0, lanes)
        : [3, 4, 5, 6, 7, 2, 1, 8];

    // 先將所有隊伍隨機洗牌，再按組均勻分配線道
    const shuffledRows = [...rows];
    for (let i = shuffledRows.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledRows[i], shuffledRows[j]] = [shuffledRows[j], shuffledRows[i]];
    }

    const totalHeats = Math.max(1, Math.ceil(shuffledRows.length / lanes));
    const baseSize = Math.floor(shuffledRows.length / totalHeats);
    const extra = shuffledRows.length % totalHeats;

    const updated: typeof rows = [];
    let cursor = 0;
    for (let h = 1; h <= totalHeats; h++) {
      const count = baseSize + (h <= extra ? 1 : 0);
      const assignedLanes = laneOrder.slice(0, count).sort((a, b) => a - b);
      for (let i = 0; i < count; i++) {
        const r = shuffledRows[cursor++];
        updated.push({ ...r, heatNum: h, laneNo: assignedLanes[i] ?? i + 1 });
      }
    }

    onUpdateDb((prev) => ({
      ...prev,
      laneResults: [...prev.laneResults.filter((r) => r.eventCode !== code), ...updated],
    }));
    onNotify(`已完成隨機抽籤分組編道（共 ${totalHeats} 組）！`);
  };

  const LANE_NAMES = ['線道一', '線道二', '線道三', '線道四', '線道五', '線道六', '線道七', '線道八', '線道九', '線道十'];

  // 偵測舊資料是否仍有「同班接力被拆成多條線道」的情況
  const hasSplitRelayLanes = useMemo(() => {
    if (!selectedEvent?.isRelay || selectedEvent.isInvitation) return false;
    const seen = new Set<string>();
    for (const r of selectedLanes) {
      if (!r.className) continue;
      if (seen.has(r.className)) return true;
      seen.add(r.className);
    }
    return false;
  }, [selectedEvent, selectedLanes]);

  const handleImportCapsLanes = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await importLanesFile(file);
    e.target.value = '';
    if (!res.ok || !res.laneResults) {
      onNotify(res.error || '匯入線道檔失敗');
      return;
    }
    if (
      !window.confirm(
        `成功讀取 ${res.count} 筆 CAPS 線道編排（與您原 PDF 場刊一致）！\n按「確定」立即套用並取代現有分組線道。`
      )
    ) {
      return;
    }
    onUpdateDb((prev) => {
      const nextProgramme = prev.programme.map((p) => {
        const rows = res.laneResults!.filter((r) => r.eventCode === p.eventCode);
        const maxHeat = rows.reduce((m, r) => Math.max(m, r.heatNum), 0);
        return { ...p, totalHeats: maxHeat || p.totalHeats || 1 };
      });
      return { ...prev, laneResults: res.laneResults!, programme: nextProgramme };
    });
    onNotify(`已成功匯入原 CAPS 線道編排（共 ${res.count} 筆），現在場刊將與您的 PDF 100% 一致！`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">賽程編排與分組編道</h1>
          <p className="text-sm text-slate-500">
            編排運動會秩序時間表、一鍵自動分組編道，或直接匯入原 CAPS 的 <code className="rounded bg-slate-100 px-1">LANEHEAT.DBF</code> 沿用原 PDF 線道
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-emerald-700">
            <Upload className="h-4 w-4" /> 匯入 CAPS LANEHEAT.DBF（沿用原 PDF 線道）
            <input type="file" accept=".dbf,.DBF" onChange={handleImportCapsLanes} className="hidden" />
          </label>
          <button
            onClick={handleGenerateAllHeats}
            className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-blue-700"
          >
            <Shuffle className="h-4 w-4" /> 一鍵全部自動分組編道
          </button>
        </div>
      </div>

      {/* 賽程時間衝突自動偵測橫幅 */}
      <div
        className={`rounded-2xl border p-4 shadow-sm ${
          conflicts.length === 0
            ? 'border-emerald-200 bg-emerald-50/70'
            : 'border-amber-300 bg-amber-50/80'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            {conflicts.length === 0 ? (
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
            ) : (
              <AlertTriangle className="h-5 w-5 text-amber-600" />
            )}
            <div className="text-sm">
              {conflicts.length === 0 ? (
                <span className="font-bold text-emerald-900">
                  賽程時間衝突檢查通過：目前沒有學生在同一時段（{conflictBuffer} 分鐘內）撞期！
                </span>
              ) : (
                <span className="font-bold text-amber-900">
                  偵測到 {conflicts.length} 宗學生賽程撞期（相隔 ≤ {conflictBuffer} 分鐘），建議微調賽程時間或預先通知檢錄處！
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={conflictBuffer}
              onChange={(e) => setConflictBuffer(Number(e.target.value))}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs"
            >
              <option value={0}>僅檢查完全同時 (0 分鐘)</option>
              <option value={10}>檢查 10 分鐘內撞期</option>
              <option value={15}>檢查 15 分鐘內撞期</option>
              <option value={20}>檢查 20 分鐘內撞期</option>
            </select>
            {conflicts.length > 0 && (
              <button
                type="button"
                onClick={() => setShowConflicts(!showConflicts)}
                className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-semibold text-white hover:bg-amber-700"
              >
                {showConflicts ? '收合清單' : '查看撞期名單'}
              </button>
            )}
          </div>
        </div>

        {showConflicts && conflicts.length > 0 && (
          <div className="mt-3 max-h-60 overflow-auto rounded-xl border border-amber-200 bg-white">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-amber-100/80 text-amber-900">
                <tr>
                  <th className="px-3 py-2">學生</th>
                  <th className="px-3 py-2">衝突項目 A</th>
                  <th className="px-3 py-2">衝突項目 B</th>
                  <th className="px-3 py-2 text-center">時間差</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-amber-100">
                {conflicts.slice(0, 60).map((c, idx) => (
                  <tr key={`${c.studentId}_${idx}`} className="hover:bg-amber-50/50">
                    <td className="px-3 py-2 font-semibold text-slate-900">
                      {c.className} {c.cname}{' '}
                      <span className="font-mono text-[10px] text-slate-400">({c.athleteNo})</span>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setSelectedEventCode(c.eventA.code)}
                        className="text-left text-blue-700 hover:underline"
                      >
                        <span className="font-mono font-bold">{c.eventA.time}</span> #{c.eventA.eventNum}{' '}
                        {c.eventA.name}
                      </button>
                    </td>
                    <td className="px-3 py-2">
                      <button
                        type="button"
                        onClick={() => setSelectedEventCode(c.eventB.code)}
                        className="text-left text-blue-700 hover:underline"
                      >
                        <span className="font-mono font-bold">{c.eventB.time}</span> #{c.eventB.eventNum}{' '}
                        {c.eventB.name}
                      </button>
                    </td>
                    <td className="px-3 py-2 text-center font-bold text-red-600">
                      {c.diffMinutes === 0 ? '同時' : `${c.diffMinutes} 分鐘`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* 左側：賽程順序表 */}
        <div className="space-y-3 lg:col-span-5">
          <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
            <h2 className="mb-3 text-sm font-bold text-slate-800">賽程秩序表 (PRGMHEAT / PRGMFNL)</h2>
            <div className="mb-3 flex gap-2">
              <input
                type="time"
                value={newTime}
                onChange={(e) => setNewTime(e.target.value)}
                className="w-28 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              />
              <select
                value={newCode}
                onChange={(e) => setNewCode(e.target.value)}
                className="flex-1 rounded-lg border border-slate-300 px-2 py-1.5 text-xs"
              >
                {db.events.map((e) => (
                  <option key={e.code} value={e.code}>
                    {e.code} - {e.name}
                  </option>
                ))}
              </select>
              <button
                onClick={handleAddProgramme}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800"
              >
                <Plus className="h-3.5 w-3.5" /> 加入
              </button>
            </div>

            <div className="max-h-[540px] divide-y divide-slate-100 overflow-auto rounded-xl border border-slate-100">
              {sortedProgramme.map((item, idx) => {
                const ev = eventMap.get(item.eventCode);
                const count = db.laneResults.filter((r) => r.eventCode === item.eventCode).length;
                const active = selectedEventCode === item.eventCode;
                return (
                  <div
                    key={item.id}
                    onClick={() => setSelectedEventCode(item.eventCode)}
                    className={`flex cursor-pointer items-center gap-2 px-3 py-2.5 text-xs transition ${
                      active ? 'bg-blue-50' : 'hover:bg-slate-50'
                    }`}
                  >
                    <span className="w-6 font-mono font-bold text-slate-400">#{item.eventNum}</span>
                    <input
                      value={item.time}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) =>
                        onUpdateDb((prev) => ({
                          ...prev,
                          programme: prev.programme.map((p) =>
                            p.id === item.id ? { ...p, time: e.target.value } : p
                          ),
                        }))
                      }
                      className="w-14 rounded border border-transparent bg-transparent px-1 font-mono text-slate-600 hover:border-slate-300 focus:border-blue-500 focus:bg-white"
                    />
                    <div className="flex-1 min-w-0">
                      <div className="truncate font-semibold text-slate-900">
                        {ev?.name || item.eventCode}
                      </div>
                      <div className="text-[11px] text-slate-500">
                        {count > 0 ? `${count} 人/隊` : '尚未編道'} ·{' '}
                        {ev?.round === 'HEAT' ? '初賽' : ev?.round === 'FINAL' ? '決賽' : '直接決賽'}
                      </div>
                    </div>
                    <div className="flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        onClick={() => moveProgramme(idx, -1)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      >
                        <ArrowUp className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() => moveProgramme(idx, 1)}
                        className="rounded p-1 text-slate-400 hover:bg-slate-200 hover:text-slate-700"
                      >
                        <ArrowDown className="h-3.5 w-3.5" />
                      </button>
                      <button
                        onClick={() =>
                          onUpdateDb((prev) => ({
                            ...prev,
                            programme: prev.programme
                              .filter((p) => p.id !== item.id)
                              .map((p, i) => ({ ...p, eventNum: i + 1 })),
                          }))
                        }
                        className="rounded p-1 text-slate-400 hover:bg-red-100 hover:text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 右側：所選項目分組與線道詳情 */}
        <div className="space-y-4 lg:col-span-7">
          {selectedEvent ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-blue-100 px-2 py-0.5 font-mono text-xs font-bold text-blue-800">
                      {selectedEvent.code}
                    </span>
                    <h2 className="text-lg font-bold text-slate-900">{selectedEvent.name}</h2>
                  </div>
                  <p className="mt-1 text-xs text-slate-500">
                    報名人數：{db.entries.filter((e) => e.eventCode === selectedEvent.code).length} ·
                    已編道：{selectedLanes.length} 人 · 大會紀錄：{selectedEvent.record || '無'}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedEvent.round !== 'FINAL' && (
                    <button
                      onClick={() => handleGenerateSingleEvent(selectedEvent.code)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-blue-300 bg-blue-50 px-3.5 py-2 text-xs font-semibold text-blue-700 hover:bg-blue-100"
                    >
                      <Layers className="h-4 w-4" />
                      {selectedEvent.isRelay ? '按班別歸隊並居中排道' : '重新編組編道'}
                    </button>
                  )}
                  {selectedEvent.isRelay && selectedLanes.length > 1 && (
                    <button
                      onClick={() => handleRandomDrawRelayLanes(selectedEvent.code)}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-amber-300 bg-amber-50 px-3.5 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                    >
                      <Shuffle className="h-4 w-4" /> 隨機抽籤線道
                    </button>
                  )}
                  {selectedEvent.round === 'FINAL' && selectedLanes.length > 0 && (
                    <button
                      type="button"
                      onClick={() => openManualEditFinal(selectedEvent.code)}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-purple-700"
                    >
                      <Pencil className="h-3.5 w-3.5" /> 手動更改
                    </button>
                  )}
                  {selectedEvent.round === 'HEAT' && selectedEvent.linkedFinalCode && (
                    <>
                      <button
                        onClick={() => handleAdvanceToFinal(selectedEvent.code)}
                        className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-emerald-700"
                      >
                        晉級至 {selectedEvent.linkedFinalCode} <ArrowRight className="h-4 w-4" />
                      </button>
                      {db.laneResults.some((r) => r.eventCode === selectedEvent.linkedFinalCode) && (
                        <button
                          type="button"
                          onClick={() => openManualEditFinal(selectedEvent.linkedFinalCode!)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold text-white shadow-xs hover:bg-purple-700"
                        >
                          <Pencil className="h-3.5 w-3.5" /> 手動更改 {selectedEvent.linkedFinalCode}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              {hasSplitRelayLanes && (
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
                  <span>
                    偵測到此接力賽仍為舊版分散線道格式（同班跑手分散在多條線道），按右側按鈕即可一鍵合併為「每班 1 線道＋4 名隊員」！
                  </span>
                  <button
                    onClick={() => handleGenerateSingleEvent(selectedEvent.code)}
                    className="rounded-lg bg-amber-600 px-3 py-1 font-bold text-white hover:bg-amber-700"
                  >
                    一鍵合併修正
                  </button>
                </div>
              )}

              {groupedByHeat.length === 0 ? (
                <div className="rounded-xl border border-dashed border-slate-200 py-14 text-center text-sm text-slate-400">
                  {selectedEvent.round === 'FINAL'
                    ? '此決賽尚未有晉級名單，請於對應初賽錄入成績後按「晉級決賽」。'
                    : '尚未產生分組編道，請按上方「重新編組編道」或「一鍵全部自動分組編道」。'}
                </div>
              ) : (
                <div className="space-y-4">
                  {groupedByHeat.map(([heatNum, rows]) => (
                    <div key={heatNum} className="overflow-hidden rounded-xl border border-slate-200">
                      <div className="flex items-center justify-between bg-slate-100 px-4 py-2 text-xs font-bold text-slate-700">
                        <span>
                          {selectedEvent.type === 'F' ? '出場次序表' : `第 ${heatNum} 組 (Heat ${heatNum})`}
                        </span>
                        <span>{rows.length} 人 / 隊</span>
                      </div>
                      <table className="w-full text-left text-xs">
                        <thead className="bg-slate-50 text-slate-500">
                          <tr>
                            {(!selectedEvent.isRelay ||
                              selectedEvent.isInvitation ||
                              /親子|邀請|家長|舊生/i.test(selectedEvent.name + selectedEvent.code) ||
                              groupedByHeat.length > 1) && (
                              <th className="w-20 px-3 py-2">組別</th>
                            )}
                            <th className="w-28 px-3 py-2">
                              {selectedEvent.type === 'F' ? '出場序' : '線道'}
                            </th>
                            {!selectedEvent.isRelay && <th className="px-3 py-2">編號</th>}
                            <th className="px-3 py-2">班別</th>
                            <th className="px-3 py-2">
                              {selectedEvent.isRelay ? '代表隊與接力跑手名單' : '姓名 / 隊伍'}
                            </th>
                            <th className="px-3 py-2">備註 / 成績</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {rows.map((r) => (
                            <tr key={r.id} className="hover:bg-slate-50">
                              {(!selectedEvent.isRelay ||
                                selectedEvent.isInvitation ||
                                /親子|邀請|家長|舊生/i.test(selectedEvent.name + selectedEvent.code) ||
                                groupedByHeat.length > 1) && (
                                <td className="px-3 py-1.5">
                                  <input
                                    type="number"
                                    min={1}
                                    value={r.heatNum}
                                    onChange={(e) =>
                                      updateLaneField(r.id, { heatNum: Number(e.target.value) || 1 })
                                    }
                                    className="w-12 rounded border border-slate-200 px-1.5 py-0.5 text-center"
                                  />
                                </td>
                              )}
                              <td className="px-3 py-1.5">
                                {selectedEvent.isRelay ? (
                                  <select
                                    value={r.laneNo}
                                    onChange={(e) =>
                                      updateLaneField(r.id, { laneNo: Number(e.target.value) || 1 })
                                    }
                                    className="rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold text-blue-700"
                                  >
                                    {Array.from(
                                      { length: Math.max(8, db.config.numLanes || 8) },
                                      (_, i) => (
                                        <option key={i + 1} value={i + 1}>
                                          {LANE_NAMES[i] || `線道 ${i + 1}`}
                                        </option>
                                      )
                                    )}
                                  </select>
                                ) : (
                                  <input
                                    type="number"
                                    min={1}
                                    value={r.laneNo}
                                    onChange={(e) =>
                                      updateLaneField(r.id, { laneNo: Number(e.target.value) || 1 })
                                    }
                                    className="w-14 rounded border border-slate-200 px-1.5 py-0.5 text-center font-bold text-blue-700"
                                  />
                                )}
                              </td>
                              {!selectedEvent.isRelay && (
                                <td className="px-3 py-1.5 font-mono text-slate-500">
                                  {r.athleteNo || '—'}
                                </td>
                              )}
                              <td className="px-3 py-1.5 font-semibold text-slate-700">
                                {r.className}
                              </td>
                              <td className="px-3 py-1.5 font-medium text-slate-900">
                                {selectedEvent.isRelay && r.runners && r.runners.length > 0 ? (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {r.runners.map((rn, i) => (
                                      <span
                                        key={`${rn.studentId || rn.cname}_${i}`}
                                        className="rounded-md bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-900"
                                      >
                                        {rn.cname}
                                        {rn.classNo ? `(${rn.classNo})` : ''}
                                      </span>
                                    ))}
                                  </div>
                                ) : (
                                  r.cname
                                )}
                              </td>
                              <td className="px-3 py-1.5 text-slate-500">
                                {r.record ? `${r.record} (#${r.finalPos || '-'})` : r.remarks || '—'}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-400">
              請從左側選擇一個賽程項目。
            </div>
          )}
        </div>
      </div>

      {/* 晉級至決賽「已確定」Pop-up 視窗 */}
      {promotedPopup && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => setPromotedPopup(null)}
        >
          <div
            className="w-full max-w-md rounded-3xl border-2 border-purple-400 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-purple-100 text-purple-700">
                  <CheckCircle2 className="h-6 w-6" />
                </span>
                <div>
                  <div className="text-xs font-bold text-purple-700">決賽晉級完成</div>
                  <h3 className="text-xl font-extrabold text-slate-900">
                    {promotedPopup.finalCode} 已確定
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPromotedPopup(null)}
                className="rounded-full bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-3 text-xs leading-relaxed text-slate-600">
              已將前 <strong>{promotedPopup.rows.length}</strong> 名選手寫入「{promotedPopup.finalName}」並完成線道編排。起點與終點老師將立即收到「<strong>(已入決賽名單)</strong>」紫色脈衝提示！
            </p>

            <div className="mt-3 max-h-56 space-y-1 overflow-y-auto rounded-2xl bg-slate-50 p-2.5 text-xs">
              {promotedPopup.rows.map((r) => (
                <div
                  key={r.id}
                  className="flex items-center justify-between rounded-xl bg-white px-3 py-1.5 shadow-2xs"
                >
                  <div className="flex items-center gap-2">
                    <span className="rounded-md bg-purple-600 px-2 py-0.5 font-mono text-[11px] font-bold text-white">
                      第 {r.laneNo} 道
                    </span>
                    <span className="font-bold text-slate-900">
                      {r.className}
                      {r.classNo ? `(${r.classNo})` : ''} {r.cname}
                    </span>
                  </div>
                  <span className="text-[11px] text-slate-500">{r.remarks}</span>
                </div>
              ))}
            </div>

            <div className="mt-5 flex gap-2">
              <button
                type="button"
                onClick={() => {
                  const target = promotedPopup;
                  setPromotedPopup(null);
                  openManualEditFinal(target.finalCode, target.rows);
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl border-2 border-purple-300 bg-purple-50 py-2.5 text-sm font-bold text-purple-800 hover:bg-purple-100"
              >
                <Pencil className="h-4 w-4" /> 手動更改
              </button>
              <button
                type="button"
                onClick={() => setPromotedPopup(null)}
                className="flex-1 rounded-xl bg-teal-600 py-2.5 text-sm font-extrabold text-white hover:bg-teal-700"
              >
                確定
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 決賽名單「手動更改」編輯視窗 */}
      {manualEditModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
          onClick={() => setManualEditModal(null)}
        >
          <div
            className="flex max-h-[88vh] w-full max-w-2xl flex-col rounded-3xl bg-white p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <div className="text-xs font-bold text-purple-700">手動更改決賽名單與線道</div>
                <h3 className="text-lg font-extrabold text-slate-900">
                  {manualEditModal.eventCode} — {manualEditModal.eventName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setManualEditModal(null)}
                className="rounded-full bg-slate-100 p-1.5 text-slate-500 hover:bg-slate-200"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* 補加／遞補學生列 */}
            <div className="mt-3 flex flex-wrap items-center gap-2 rounded-2xl bg-purple-50/70 p-3">
              <select
                value={addStudentId}
                onChange={(e) => setAddStudentId(e.target.value)}
                className="flex-1 rounded-xl border border-purple-200 bg-white px-3 py-2 text-xs focus:border-purple-500 focus:outline-none"
              >
                <option value="">-- 選擇要手動加入／遞補的學生 --</option>
                {db.students
                  .filter((s) => !manualEditModal.rows.some((r) => r.studentId === s.id))
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.className}({s.classNo}) {s.cname} [{s.grade}組/{s.sex}]
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!addStudentId}
                onClick={handleAddStudentToManualFinal}
                className="inline-flex items-center gap-1 rounded-xl bg-purple-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-purple-700 disabled:opacity-40"
              >
                <UserPlus className="h-3.5 w-3.5" /> 加入名單
              </button>
            </div>

            {/* 決賽選手清單 */}
            <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
              {manualEditModal.rows.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  目前決賽名單為空，請從上方加入學生。
                </div>
              ) : (
                manualEditModal.rows.map((r, idx) => (
                  <div
                    key={r.id}
                    className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-2.5 text-xs"
                  >
                    <label className="flex items-center gap-1 font-bold text-purple-800">
                      線道
                      <input
                        type="number"
                        min={1}
                        max={12}
                        value={r.laneNo}
                        onChange={(e) => {
                          const laneNo = Math.max(1, Number(e.target.value) || 1);
                          setManualEditModal((prev) =>
                            prev
                              ? {
                                  ...prev,
                                  rows: prev.rows.map((item, i) =>
                                    i === idx ? { ...item, laneNo } : item
                                  ),
                                }
                              : prev
                          );
                        }}
                        className="w-14 rounded-lg border border-purple-300 bg-white px-2 py-1 text-center font-mono font-bold text-purple-900"
                      />
                    </label>
                    <input
                      type="text"
                      value={r.className}
                      onChange={(e) => {
                        const className = e.target.value.toUpperCase();
                        setManualEditModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.map((item, i) =>
                                  i === idx ? { ...item, className } : item
                                ),
                              }
                            : prev
                        );
                      }}
                      placeholder="班別"
                      className="w-16 rounded-lg border border-slate-300 bg-white px-2 py-1 font-semibold"
                    />
                    <input
                      type="text"
                      value={r.cname}
                      onChange={(e) => {
                        const cname = e.target.value;
                        setManualEditModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.map((item, i) =>
                                  i === idx ? { ...item, cname } : item
                                ),
                              }
                            : prev
                        );
                      }}
                      placeholder="姓名"
                      className="min-w-[90px] flex-1 rounded-lg border border-slate-300 bg-white px-2 py-1 font-bold"
                    />
                    <input
                      type="text"
                      value={r.remarks || ''}
                      onChange={(e) => {
                        const remarks = e.target.value;
                        setManualEditModal((prev) =>
                          prev
                            ? {
                                ...prev,
                                rows: prev.rows.map((item, i) =>
                                  i === idx ? { ...item, remarks } : item
                                ),
                              }
                            : prev
                        );
                      }}
                      placeholder="備註"
                      className="w-32 rounded-lg border border-slate-200 bg-white px-2 py-1 text-slate-600"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setManualEditModal((prev) =>
                          prev
                            ? { ...prev, rows: prev.rows.filter((_, i) => i !== idx) }
                            : prev
                        )
                      }
                      className="rounded-lg bg-red-50 p-1.5 text-red-600 hover:bg-red-100"
                      title="從決賽名單移除"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                ))
              )}
            </div>

            <div className="mt-4 flex justify-end gap-2 border-t border-slate-100 pt-3">
              <button
                type="button"
                onClick={() => setManualEditModal(null)}
                className="rounded-xl border border-slate-300 px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50"
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleSaveManualEditFinal}
                className="rounded-xl bg-teal-600 px-5 py-2 text-xs font-extrabold text-white hover:bg-teal-700"
              >
                儲存手動更改
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
