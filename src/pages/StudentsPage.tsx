import React, { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  Hash,
  Pencil,
  Plus,
  Search,
  Trash2,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import type { SportsDatabase, Student } from '../types.ts';
import { downloadTextFile, importStudentsFile } from '../api.ts';
import {
  determineStudentGrade,
  mergeImportedStudentsPreservingHistory,
} from '../engine/sportsEngine.ts';

interface StudentsPageProps {
  db: SportsDatabase;
  onUpdateDb: (updater: (prev: SportsDatabase) => SportsDatabase) => void;
  onNotify: (msg: string) => void;
}

export const StudentsPage: React.FC<StudentsPageProps> = ({ db, onUpdateDb, onNotify }) => {
  const [search, setSearch] = useState('');
  const [classFilter, setClassFilter] = useState('ALL');
  const [gradeFilter, setGradeFilter] = useState('ALL');
  const [sexFilter, setSexFilter] = useState('ALL');
  const [onlyQuestionMark, setOnlyQuestionMark] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCname, setEditCname] = useState('');
  const [editEname, setEditEname] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [draft, setDraft] = useState<Omit<Student, 'id'>>({
    clsLvl: 'P6',
    className: '6A',
    classNo: 1,
    cname: '',
    ename: '',
    sex: 'M',
    dob: '',
    house: '',
    grade: 'A',
    athleteNo: '',
    password: '',
    webAllow: true,
  });

  const activeStudents = useMemo(
    () => db.students.filter((s) => (s.status || 'ACTIVE') === 'ACTIVE'),
    [db.students]
  );

  const allClasses = useMemo(
    () => [...new Set(activeStudents.map((s) => s.className))].sort(),
    [activeStudents]
  );

  const hasGarbledChar = (name: string) => /[?？\uFFFD]/.test(name || '');

  const questionMarkCount = useMemo(
    () => activeStudents.filter((s) => hasGarbledChar(s.cname)).length,
    [activeStudents]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeStudents
      .filter((s) => {
        if (onlyQuestionMark && !hasGarbledChar(s.cname)) return false;
        if (classFilter !== 'ALL' && s.className !== classFilter) return false;
        if (gradeFilter !== 'ALL' && s.grade !== gradeFilter) return false;
        if (sexFilter !== 'ALL' && s.sex !== sexFilter) return false;
        if (!q) return true;
        return (
          s.cname.toLowerCase().includes(q) ||
          s.ename.toLowerCase().includes(q) ||
          s.className.toLowerCase().includes(q) ||
          s.athleteNo.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.className.localeCompare(b.className) || a.classNo - b.classNo);
  }, [activeStudents, search, classFilter, gradeFilter, sexFilter, onlyQuestionMark]);

  const handleStartEditName = (s: Student) => {
    setEditingId(s.id);
    setEditCname(s.cname);
    setEditEname(s.ename || '');
  };

  const handleSaveEditName = (stu: Student) => {
    const nextCname = editCname.trim();
    const nextEname = editEname.trim();
    if (!nextCname) {
      onNotify('中文姓名不可為空白');
      return;
    }
    onUpdateDb((prev) => ({
      ...prev,
      students: prev.students.map((s) =>
        s.id === stu.id ? { ...s, cname: nextCname, ename: nextEname } : s
      ),
      // 同步更新已編道之線道名單（含接力賽跑手），清除成績時姓名將完整保留不變動
      laneResults: prev.laneResults.map((r) => {
        let changed = false;
        let nextRow = r;
        const matchSingle =
          r.studentId === stu.id ||
          (!r.studentId && r.className === stu.className && r.classNo === stu.classNo);
        if (matchSingle && !r.runners) {
          nextRow = { ...nextRow, cname: nextCname, ename: nextEname };
          changed = true;
        }
        if (r.runners && r.runners.length > 0) {
          const nextRunners = r.runners.map((rn) => {
            if (
              rn.studentId === stu.id ||
              (rn.className === stu.className && rn.classNo === stu.classNo)
            ) {
              changed = true;
              return { ...rn, cname: nextCname };
            }
            return rn;
          });
          if (changed) {
            nextRow = { ...nextRow, runners: nextRunners };
          }
        }
        return changed ? nextRow : r;
      }),
    }));
    setEditingId(null);
    onNotify(`已更新學生姓名：${stu.className}(${stu.classNo}) ${nextCname}（已同步至所有賽程名單）`);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const res = await importStudentsFile(file);
    e.target.value = '';
    if (!res.ok || !res.students) {
      onNotify(res.error || '匯入失敗');
      return;
    }
    const smartMerge =
      db.students.length > 0 &&
      window.confirm(
        `成功讀取 ${res.count} 名學生！\n\n按「確定」使用【智慧配對延續模式】：自動配對既有學生的永久編號，即使今年重新分班也能完整保留歷年成績與已畢業校友檔案（推薦！）。\n按「取消」則直接附加到現有名單。`
      );
    if (smartMerge) {
      const { merged, matchedCount, newCount } = mergeImportedStudentsPreservingHistory(
        db.students,
        res.students,
        db.config.schoolYear
      );
      onUpdateDb((prev) => ({ ...prev, students: merged }));
      onNotify(`智慧配對匯入完成：承接舊生檔案 ${matchedCount} 人、新增入學生 ${newCount} 人！`);
    } else {
      onUpdateDb((prev) => ({
        ...prev,
        students:
          prev.students.length === 0
            ? res.students!.map((s) => ({
                ...s,
                status: 'ACTIVE' as const,
                permanentId: s.permanentId || s.id,
              }))
            : [
                ...prev.students,
                ...res.students!.map((s) => ({
                  ...s,
                  status: 'ACTIVE' as const,
                  permanentId: s.permanentId || s.id,
                })),
              ],
      }));
      onNotify(`已成功匯入 ${res.count} 名學生`);
    }
  };

  const handleDownloadTemplate = () => {
    const csv = [
      'cls_lvl,class,no,ename,cname,dob,house,grade,sex,hkid,idno',
      'P3,3A,1,CHAN SIU MING,陳小明,2017-05-12,R,D,M,1234,3A01',
      'P4,4A,1,LEE KA YAN,李嘉欣,2016-08-20,B,C,F,5678,4A01',
      'P5,5A,1,WONG CHI HO,黃志豪,2015-03-11,G,B,M,2345,5A01',
      'P6,6A,1,CHEUNG TSZ CHING,張梓晴,2014-11-02,Y,A,F,6789,6A01',
    ].join('\n');
    downloadTextFile('WebSAMS_學生匯入範本.csv', csv);
  };

  const handleExportCsv = () => {
    const header = 'cls_lvl,class,no,ename,cname,dob,house,grade,sex,idno';
    const lines = db.students.map(
      (s) =>
        `${s.clsLvl},${s.className},${s.classNo},"${s.ename}","${s.cname}",${s.dob},${s.house},${s.grade},${s.sex},${s.athleteNo}`
    );
    downloadTextFile(`學生名單_${db.config.schoolYear}.csv`, [header, ...lines].join('\n'));
  };

  const handleAutoAssignNumbers = () => {
    onUpdateDb((prev) => ({
      ...prev,
      students: prev.students.map((s) => ({
        ...s,
        grade: determineStudentGrade(s, prev.config),
        athleteNo: `${s.className}${String(s.classNo).padStart(2, '0')}`,
      })),
    }));
    onNotify('已自動為全體學生重新編配組別及運動員編號 (班別+班號)');
  };

  const handleAddStudent = (e: React.FormEvent) => {
    e.preventDefault();
    if (!draft.cname.trim() || !draft.className.trim()) return;
    const stu: Student = {
      ...draft,
      id: `stu_${Date.now()}`,
      className: draft.className.trim().toUpperCase(),
      athleteNo: draft.athleteNo.trim() || `${draft.className.trim().toUpperCase()}${String(draft.classNo).padStart(2, '0')}`,
      password: draft.password.trim() || `${draft.className.trim().toLowerCase()}${String(draft.classNo).padStart(2, '0')}`,
    };
    onUpdateDb((prev) => ({ ...prev, students: [...prev.students, stu] }));
    setDraft({ ...draft, classNo: draft.classNo + 1, cname: '', ename: '', athleteNo: '' });
    setShowAdd(false);
    onNotify(`已新增學生：${stu.className} ${stu.cname}`);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">學生資料管理</h1>
          <p className="text-sm text-slate-500">
            支援直接匯入 WebSAMS CSV 或舊版 CAPS 的 <code className="rounded bg-slate-100 px-1">STUDENT.DBF</code>（自動解碼 Big5 繁體中文）
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl bg-blue-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-blue-700">
            <Upload className="h-4 w-4" /> 匯入 CSV / STUDENT.DBF
            <input type="file" accept=".csv,.dbf,.DBF,.CSV" onChange={handleImport} className="hidden" />
          </label>
          <button
            onClick={handleDownloadTemplate}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-4 w-4" /> 下載 CSV 範本
          </button>
          <button
            onClick={handleAutoAssignNumbers}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
          >
            <Hash className="h-4 w-4" /> 自動編組與編號
          </button>
          <button
            onClick={() => setShowAdd(!showAdd)}
            className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-sm font-medium text-white hover:bg-slate-800"
          >
            <UserPlus className="h-4 w-4" /> 新增學生
          </button>
        </div>
      </div>

      {/* 新增學生表單 */}
      {showAdd && (
        <form
          onSubmit={handleAddStudent}
          className="rounded-2xl border border-blue-200 bg-blue-50/50 p-5 shadow-sm"
        >
          <h3 className="mb-3 text-sm font-bold text-blue-900">手動新增學生</h3>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-6">
            <input
              placeholder="年級 (如 P6)"
              value={draft.clsLvl}
              onChange={(e) => setDraft({ ...draft, clsLvl: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            <input
              required
              placeholder="班別 (如 6A)"
              value={draft.className}
              onChange={(e) => setDraft({ ...draft, className: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            <input
              type="number"
              required
              placeholder="班號"
              value={draft.classNo}
              onChange={(e) => setDraft({ ...draft, classNo: Number(e.target.value) })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            <input
              required
              placeholder="中文姓名"
              value={draft.cname}
              onChange={(e) => setDraft({ ...draft, cname: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            <input
              placeholder="英文姓名"
              value={draft.ename}
              onChange={(e) => setDraft({ ...draft, ename: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            <select
              value={draft.sex}
              onChange={(e) => setDraft({ ...draft, sex: e.target.value as 'M' | 'F' })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="M">男 (M)</option>
              <option value="F">女 (F)</option>
            </select>
            <select
              value={draft.grade}
              onChange={(e) => setDraft({ ...draft, grade: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="A">甲組 (A)</option>
              <option value="B">乙組 (B)</option>
              <option value="C">丙組 (C)</option>
              <option value="D">丁組 (D)</option>
            </select>
            <select
              value={draft.house}
              onChange={(e) => setDraft({ ...draft, house: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            >
              <option value="">無社別</option>
              {db.config.houses.map((h) => (
                <option key={h.code} value={h.code}>
                  {h.name} ({h.code})
                </option>
              ))}
            </select>
            <input
              placeholder="運動員編號 (留空自動)"
              value={draft.athleteNo}
              onChange={(e) => setDraft({ ...draft, athleteNo: e.target.value })}
              className="rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm"
            />
            <div className="col-span-2 flex gap-2 md:col-span-3">
              <button
                type="submit"
                className="inline-flex items-center gap-1 rounded-lg bg-blue-600 px-4 py-1.5 text-sm font-semibold text-white hover:bg-blue-700"
              >
                <Plus className="h-4 w-4" /> 確認新增
              </button>
              <button
                type="button"
                onClick={() => setShowAdd(false)}
                className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm text-slate-600"
              >
                取消
              </button>
            </div>
          </div>
        </form>
      )}

      {/* 篩選列 */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            placeholder="搜尋中文姓名、英文姓名、班別或運動員編號..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-blue-500 focus:outline-none"
          />
        </div>
        <select
          value={classFilter}
          onChange={(e) => setClassFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="ALL">全部班別 ({allClasses.length})</option>
          {allClasses.map((c) => (
            <option key={c} value={c}>
              {c} 班
            </option>
          ))}
        </select>
        <select
          value={gradeFilter}
          onChange={(e) => setGradeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="ALL">全部組別</option>
          <option value="A">A組 (甲組)</option>
          <option value="B">B組 (乙組)</option>
          <option value="C">C組 (丙組)</option>
          <option value="D">D組 (丁組)</option>
        </select>
        <select
          value={sexFilter}
          onChange={(e) => setSexFilter(e.target.value)}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="ALL">男女全部</option>
          <option value="M">男 (M)</option>
          <option value="F">女 (F)</option>
        </select>
        <button
          type="button"
          onClick={() => setOnlyQuestionMark((v) => !v)}
          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-bold transition ${
            onlyQuestionMark
              ? 'border-amber-500 bg-amber-500 text-white shadow-xs'
              : questionMarkCount > 0
                ? 'border-amber-300 bg-amber-50 text-amber-900 hover:bg-amber-100'
                : 'border-slate-300 bg-white text-slate-600 hover:bg-slate-50'
          }`}
          title="篩選中文姓名含 ? 或亂碼的學生以便快速修正"
        >
          <AlertCircle className="h-4 w-4" />
          搜尋 ? 人 ({questionMarkCount})
        </button>
        <button
          onClick={handleExportCsv}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-50"
        >
          匯出 CSV
        </button>
        <span className="text-xs font-medium text-slate-500">
          顯示 {filtered.length} / {db.students.length} 人
        </span>
      </div>

      {/* 學生表格 */}
      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="max-h-[580px] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 bg-slate-100 text-xs font-semibold text-slate-600">
              <tr>
                <th className="px-4 py-3">班別</th>
                <th className="px-3 py-3">號數</th>
                <th className="px-3 py-3">運動員編號</th>
                <th className="px-4 py-3">中文姓名</th>
                <th className="px-4 py-3">英文姓名</th>
                <th className="px-3 py-3">性別</th>
                <th className="px-3 py-3">組別</th>
                <th className="px-3 py-3">社別</th>
                <th className="px-3 py-3">已報項數</th>
                <th className="px-3 py-3 text-right">操作</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {filtered.map((s) => {
                const entryCount = db.entries.filter((e) => e.studentId === s.id).length;
                return (
                  <tr key={s.id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 font-semibold text-slate-800">{s.className}</td>
                    <td className="px-3 py-2.5 text-slate-600">{s.classNo}</td>
                    <td className="px-3 py-2.5 font-mono text-xs text-blue-700">{s.athleteNo}</td>
                    <td className="px-4 py-2.5 font-medium text-slate-900">
                      {editingId === s.id ? (
                        <input
                          type="text"
                          autoFocus
                          value={editCname}
                          onChange={(e) => setEditCname(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditName(s);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-28 rounded-lg border-2 border-teal-500 bg-white px-2 py-1 text-sm font-bold text-slate-900 focus:outline-none"
                        />
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          <span>{s.cname}</span>
                          {hasGarbledChar(s.cname) && (
                            <span className="rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-950">
                              含?待修正
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">
                      {editingId === s.id ? (
                        <input
                          type="text"
                          value={editEname}
                          onChange={(e) => setEditEname(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSaveEditName(s);
                            if (e.key === 'Escape') setEditingId(null);
                          }}
                          className="w-36 rounded-lg border border-slate-300 bg-white px-2 py-1 text-xs focus:border-teal-500 focus:outline-none"
                        />
                      ) : (
                        s.ename
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                          s.sex === 'M'
                            ? 'bg-sky-100 text-sky-700'
                            : 'bg-rose-100 text-rose-700'
                        }`}
                      >
                        {s.sex === 'M' ? '男' : '女'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 font-semibold text-slate-700">{s.grade}</td>
                    <td className="px-3 py-2.5 text-slate-600">{s.house || '—'}</td>
                    <td className="px-3 py-2.5">
                      <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                        {entryCount} 項
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        {editingId === s.id ? (
                          <>
                            <button
                              type="button"
                              onClick={() => handleSaveEditName(s)}
                              className="inline-flex items-center gap-0.5 rounded-lg bg-teal-600 px-2.5 py-1 text-xs font-bold text-white hover:bg-teal-700"
                              title="儲存修改"
                            >
                              <Check className="h-3.5 w-3.5" /> 儲存
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg bg-slate-100 p-1 text-slate-500 hover:bg-slate-200"
                              title="取消"
                            >
                              <X className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleStartEditName(s)}
                              className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-bold transition ${
                                hasGarbledChar(s.cname)
                                  ? 'bg-amber-100 text-amber-900 hover:bg-amber-200'
                                  : 'text-slate-500 hover:bg-teal-50 hover:text-teal-700'
                              }`}
                              title="修改學生姓名"
                            >
                              <Pencil className="h-3.5 w-3.5" /> 改名
                            </button>
                            <button
                              onClick={() => {
                                if (!window.confirm(`確定刪除學生 ${s.className} ${s.cname}？`)) return;
                                onUpdateDb((prev) => ({
                                  ...prev,
                                  students: prev.students.filter((x) => x.id !== s.id),
                                  entries: prev.entries.filter((x) => x.studentId !== s.id),
                                }));
                              }}
                              className="text-slate-400 hover:text-red-600"
                              title="刪除學生"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                    未找到符合條件的學生。請按上方「匯入 CSV / STUDENT.DBF」或「新增學生」。
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
