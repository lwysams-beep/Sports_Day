import type {
  AuditLogEntry,
  EntryRecord,
  HouseDefinition,
  LaneResult,
  ProgrammeItem,
  SportEvent,
  SportsDatabase,
  Student,
} from './types.ts';
import { isFirebaseEnabled } from './firebase/config.ts';
import {
  createFirebaseBackup,
  listFirebaseBackups,
  loadPrivateDatabaseOnce,
  restoreFirebaseBackup,
  writeFullDatabaseFirebase,
  writePartialDatabaseFirebase,
  type DbSectionKey,
} from './firebase/rtdb.ts';
import {
  mapRowsToCapsEntries,
  mapRowsToEvents,
  mapRowsToHouses,
  mapRowsToLaneConfig,
  mapRowsToLaneResults,
  mapRowsToProgramme,
  mapRowsToStudents,
  parseCsvBytes,
  parseDbfBytes,
  parseSystemMemBytes,
} from './utils/dbfParser.ts';

const LOCAL_KEY = 'primary_sports_day_db_v1';

export interface ServerInfo {
  port: number;
  lanIps: string[];
  hasSavedDb: boolean;
  storageMode?: 'firebase' | 'postgres' | 'file';
  authRequired?: boolean;
  backups: string[];
}

export interface AuthStatus {
  authRequired: boolean;
  authenticated: boolean;
  storageMode?: 'firebase' | 'postgres' | 'file';
  schoolName?: string;
  meetTitle?: string;
}

export interface PublicMeetPayload {
  enabled: boolean;
  ready?: boolean;
  updatedAt?: string;
  schoolName?: string;
  config?: {
    schoolName: string;
    meetTitle: string;
    schoolYear: string;
    heatsDate: string;
    finalsDate: string;
    venue: string;
    numLanes: number;
    houses: HouseDefinition[];
  };
  programme?: ProgrammeItem[];
  events?: Array<{
    code: string;
    name: string;
    grade: string;
    type: 'T' | 'F';
    sex: 'M' | 'F' | 'X';
    round: 'HEAT' | 'FINAL' | 'DIRECT_FINAL';
    isRelay: boolean;
    classScore: boolean;
    houseScore: boolean;
    record: string;
    recordHolder: string;
    recordYear: string;
  }>;
  laneResults?: Array<{
    id: string;
    eventCode: string;
    heatNum: number;
    laneNo: number;
    className: string;
    classNo?: number;
    cname: string;
    runners?: Array<{ cname: string; className: string; classNo?: number }>;
    sex: 'M' | 'F' | 'X';
    house: string;
    grade: string;
    record: string;
    status: string;
    checkedIn: boolean;
    heatPos?: number;
    finalPos?: number;
    isNewRecord: boolean;
    totalScore: number;
    remarks: string;
  }>;
}

export async function fetchPublicMeet(): Promise<PublicMeetPayload | null> {
  try {
    const res = await fetch('/api/public/meet', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as PublicMeetPayload;
  } catch {
    return null;
  }
}

export async function fetchAuthStatus(): Promise<AuthStatus> {
  try {
    const res = await fetch('/api/auth/status');
    if (!res.ok) return { authRequired: false, authenticated: true };
    return (await res.json()) as AuthStatus;
  } catch {
    return { authRequired: false, authenticated: true };
  }
}

export async function loginAdmin(password: string): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    return (await res.json()) as { ok: boolean; error?: string };
  } catch {
    return { ok: false, error: '無法連線至伺服器' };
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await fetch('/api/auth/logout', { method: 'POST' });
  } catch {
    // ignore
  }
}

export interface CapsFolderImportSummary {
  schoolName: string;
  meetTitle: string;
  students: Student[];
  events: SportEvent[];
  entries: EntryRecord[];
  programme: ProgrammeItem[];
  laneResults: LaneResult[];
  houses: HouseDefinition[];
  laneOrder: number[];
  positionScores: number[];
  detectedFiles: string[];
}

export async function fetchDbMeta(): Promise<{ exists: boolean; updatedAt: string | null } | null> {
  try {
    const res = await fetch('/api/db/meta', { cache: 'no-store' });
    if (!res.ok) return null;
    return (await res.json()) as { exists: boolean; updatedAt: string | null };
  } catch {
    return null;
  }
}

async function fetchWithRetry(
  input: RequestInfo | URL,
  init?: RequestInit,
  retries = 3
): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(input, init);
      if (res.status >= 500 && i < retries - 1) {
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
        continue;
      }
      return res;
    } catch (err) {
      lastErr = err;
      if (i < retries - 1) {
        await new Promise((r) => setTimeout(r, 400 * (i + 1)));
      }
    }
  }
  throw lastErr;
}

export async function patchEventRowsAtomic(
  eventCode: string,
  rows: LaneResult[],
  operatorName?: string
): Promise<{
  ok: boolean;
  updatedAt?: string;
  laneResults?: LaneResult[];
  newLogs?: AuditLogEntry[];
}> {
  try {
    const res = await fetchWithRetry(`/api/events/${encodeURIComponent(eventCode)}/rows`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(operatorName ? { 'X-Teacher-Name': encodeURIComponent(operatorName) } : {}),
      },
      body: JSON.stringify({ rows, operatorName }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      updatedAt?: string;
      laneResults?: LaneResult[];
      newLogs?: AuditLogEntry[];
    };
  } catch {
    return { ok: false };
  }
}

export async function saveEventResultsAtomic(
  eventCode: string,
  laneResults: LaneResult[],
  operatorName?: string
): Promise<{
  ok: boolean;
  updatedAt?: string;
  laneResults?: LaneResult[];
  newLogs?: AuditLogEntry[];
}> {
  try {
    const res = await fetchWithRetry(`/api/events/${encodeURIComponent(eventCode)}/results`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        ...(operatorName ? { 'X-Teacher-Name': encodeURIComponent(operatorName) } : {}),
      },
      body: JSON.stringify({ laneResults, operatorName }),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as {
      ok: boolean;
      updatedAt?: string;
      laneResults?: LaneResult[];
      newLogs?: AuditLogEntry[];
    };
  } catch {
    return { ok: false };
  }
}

export async function mutateEntriesAtomic(ops: {
  add?: EntryRecord[];
  remove?: Array<{ studentId: string; eventCode: string }>;
}): Promise<{ ok: boolean; updatedAt?: string; entries?: EntryRecord[] }> {
  try {
    const res = await fetchWithRetry('/api/entries/mutate', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(ops),
    });
    if (!res.ok) return { ok: false };
    return (await res.json()) as { ok: boolean; updatedAt?: string; entries?: EntryRecord[] };
  } catch {
    return { ok: false };
  }
}

export async function importCapsFolderFiles(
  files: FileList | File[]
): Promise<{ ok: boolean; summary?: CapsFolderImportSummary; error?: string }> {
  try {
    const list = Array.from(files);
    if (!list.length) {
      return { ok: false, error: '未收到任何檔案，請選擇舊 CAPS 資料夾' };
    }

    const byBaseName = new Map<string, File>();
    for (const f of list) {
      const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
      const depth = rel.split('/').length;
      if (depth > 2) continue;
      const base = f.name.toUpperCase();
      if (!byBaseName.has(base)) byBaseName.set(base, f);
    }
    // 若使用者選的是單層或多選檔案而非整個資料夾，保底補錄所有檔案
    if (byBaseName.size === 0) {
      for (const f of list) {
        const base = f.name.toUpperCase();
        if (!byBaseName.has(base)) byBaseName.set(base, f);
      }
    }

    const summary: CapsFolderImportSummary = {
      schoolName: '',
      meetTitle: '',
      students: [],
      events: [],
      entries: [],
      programme: [],
      laneResults: [],
      houses: [],
      laneOrder: [],
      positionScores: [],
      detectedFiles: [],
    };

    const memFile = byBaseName.get('SYSTEM.MEM');
    if (memFile) {
      const mem = parseSystemMemBytes(await memFile.arrayBuffer());
      summary.schoolName = mem.schoolName;
      summary.meetTitle = mem.meetTitle;
      summary.detectedFiles.push('SYSTEM.MEM');
    }

    const sysCodesFile = byBaseName.get('SYSCODES.DBF');
    if (sysCodesFile) {
      summary.events = mapRowsToEvents(parseDbfBytes(await sysCodesFile.arrayBuffer(), 'big5').rows);
      summary.detectedFiles.push('SYSCODES.DBF');
    }

    const sysLaneFile = byBaseName.get('SYSLANE.DBF');
    if (sysLaneFile) {
      const lc = mapRowsToLaneConfig(parseDbfBytes(await sysLaneFile.arrayBuffer(), 'big5').rows);
      summary.laneOrder = lc.laneOrder;
      summary.positionScores = lc.positionScores;
      summary.detectedFiles.push('SYSLANE.DBF');
    }

    const sysHouseFile = byBaseName.get('SYSHOUSE.DBF');
    if (sysHouseFile) {
      summary.houses = mapRowsToHouses(parseDbfBytes(await sysHouseFile.arrayBuffer(), 'big5').rows);
      summary.detectedFiles.push('SYSHOUSE.DBF');
    }

    const studentFile = byBaseName.get('STUDENT.DBF');
    if (studentFile) {
      summary.students = mapRowsToStudents(parseDbfBytes(await studentFile.arrayBuffer(), 'big5').rows);
      summary.detectedFiles.push('STUDENT.DBF');
    }

    const entryFile = byBaseName.get('ENTRY.DBF');
    if (entryFile && summary.students.length > 0) {
      const { rows } = parseDbfBytes(await entryFile.arrayBuffer(), 'big5');
      summary.entries = mapRowsToCapsEntries(rows, summary.students);
      summary.detectedFiles.push('entry.DBF');
    }

    const prgmFile = byBaseName.get('PRGMHEAT.DBF');
    if (prgmFile) {
      summary.programme = mapRowsToProgramme(parseDbfBytes(await prgmFile.arrayBuffer(), 'big5').rows);
      summary.detectedFiles.push('prgmheat.DBF');
    }

    const laneHeatFile = byBaseName.get('LANEHEAT.DBF');
    const laneFnlFile = byBaseName.get('LANEFNL.DBF');
    const combinedLaneRows: Record<string, unknown>[] = [];
    if (laneHeatFile) {
      combinedLaneRows.push(...parseDbfBytes(await laneHeatFile.arrayBuffer(), 'big5').rows);
      summary.detectedFiles.push('LANEHEAT.DBF');
    }
    if (laneFnlFile) {
      const fnlRows = parseDbfBytes(await laneFnlFile.arrayBuffer(), 'big5').rows;
      if (fnlRows.length > 0) {
        combinedLaneRows.push(...fnlRows);
        summary.detectedFiles.push('LANEFNL.DBF');
      }
    }
    if (combinedLaneRows.length > 0) {
      summary.laneResults = mapRowsToLaneResults(
        combinedLaneRows,
        summary.events,
        summary.students,
        summary.laneOrder.length >= 4 ? summary.laneOrder : [3, 4, 5, 6, 7, 2, 1, 8]
      );
    }

    if (summary.detectedFiles.length === 0) {
      return {
        ok: false,
        error: '資料夾內未找到任何 CAPS 核心檔案（如 STUDENT.DBF、SYSCODES.DBF、entry.DBF）',
      };
    }

    return { ok: true, summary };
  } catch (err) {
    return { ok: false, error: `解析 CAPS 資料夾失敗：${(err as Error)?.message || String(err)}` };
  }
}

export async function fetchServerInfo(): Promise<ServerInfo | null> {
  if (isFirebaseEnabled()) {
    try {
      const backups = await listFirebaseBackups();
      return {
        port: 0,
        lanIps: [],
        hasSavedDb: true,
        storageMode: 'firebase',
        authRequired: true,
        backups,
      };
    } catch {
      return {
        port: 0,
        lanIps: [],
        hasSavedDb: false,
        storageMode: 'firebase',
        authRequired: true,
        backups: [],
      };
    }
  }
  try {
    const res = await fetch('/api/server-info');
    if (!res.ok) return null;
    return (await res.json()) as ServerInfo;
  } catch {
    return null;
  }
}

export async function loadDatabase(): Promise<SportsDatabase | null> {
  if (isFirebaseEnabled()) {
    try {
      return await loadPrivateDatabaseOnce();
    } catch {
      const raw = localStorage.getItem(LOCAL_KEY);
      if (!raw) return null;
      try {
        return JSON.parse(raw) as SportsDatabase;
      } catch {
        return null;
      }
    }
  }
  try {
    const res = await fetch('/api/db', { cache: 'no-store' });
    if (res.ok) {
      const json = (await res.json()) as { exists: boolean; data: SportsDatabase | null };
      if (json.exists && json.data) return json.data;
      return null;
    }
  } catch {
    // fallback to localStorage
  }
  const raw = localStorage.getItem(LOCAL_KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SportsDatabase;
  } catch {
    return null;
  }
}

export async function saveDatabase(
  db: SportsDatabase,
  options?: {
    includeArchives?: boolean;
    includeAuditLogs?: boolean;
    changedSections?: DbSectionKey[];
  }
): Promise<{ ok: boolean; viaServer: boolean; error?: string }> {
  try {
    localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
  } catch {
    // ignore localStorage quota errors
  }
  if (isFirebaseEnabled()) {
    try {
      if (options?.changedSections && options.changedSections.length > 0) {
        await writePartialDatabaseFirebase(db, options.changedSections);
      } else {
        await writeFullDatabaseFirebase(db, options);
      }
      return { ok: true, viaServer: true };
    } catch (err) {
      const msg = (err as Error)?.message || String(err);
      console.error('[Firebase saveDatabase 失敗]:', err);
      return { ok: false, viaServer: false, error: msg };
    }
  }
  try {
    const res = await fetchWithRetry('/api/db', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(db),
    });
    return { ok: res.ok, viaServer: res.ok, error: res.ok ? undefined : `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, viaServer: false, error: (err as Error)?.message || '網路連線失敗' };
  }
}

export async function createServerBackup(): Promise<{ ok: boolean; filename?: string; error?: string }> {
  if (isFirebaseEnabled()) {
    try {
      const db = await loadPrivateDatabaseOnce();
      if (!db) return { ok: false, error: '尚未有已儲存的資料庫' };
      const filename = await createFirebaseBackup(db);
      return { ok: true, filename };
    } catch (err) {
      return { ok: false, error: (err as Error)?.message || '建立 Firebase 備份失敗' };
    }
  }
  const res = await fetch('/api/backup', { method: 'POST' });
  return (await res.json()) as { ok: boolean; filename?: string; error?: string };
}

export async function restoreServerBackup(
  filename: string
): Promise<{ ok: boolean; data?: SportsDatabase; error?: string }> {
  if (isFirebaseEnabled()) {
    try {
      const data = await restoreFirebaseBackup(filename);
      if (!data) return { ok: false, error: '找不到指定的 Firebase 備份' };
      return { ok: true, data };
    } catch (err) {
      return { ok: false, error: (err as Error)?.message || '還原 Firebase 備份失敗' };
    }
  }
  const res = await fetch(`/api/backup/restore/${encodeURIComponent(filename)}`, { method: 'POST' });
  return (await res.json()) as { ok: boolean; data?: SportsDatabase; error?: string };
}

export async function importStudentsFile(
  file: File
): Promise<{ ok: boolean; count?: number; students?: Student[]; error?: string }> {
  try {
    const ext = file.name.toLowerCase().endsWith('.dbf') ? '.dbf' : '.csv';
    const buf = await file.arrayBuffer();
    const rows = ext === '.dbf' ? parseDbfBytes(buf, 'big5').rows : parseCsvBytes(buf).rows;
    const students = mapRowsToStudents(rows);
    return { ok: true, count: students.length, students };
  } catch (err) {
    return { ok: false, error: `解析失敗：${(err as Error)?.message || String(err)}` };
  }
}

export async function importEventsFile(
  file: File
): Promise<{ ok: boolean; count?: number; events?: SportEvent[]; error?: string }> {
  try {
    const { rows } = parseDbfBytes(await file.arrayBuffer(), 'big5');
    const events = mapRowsToEvents(rows);
    return { ok: true, count: events.length, events };
  } catch (err) {
    return { ok: false, error: `解析失敗：${(err as Error)?.message || String(err)}` };
  }
}

export async function importEntriesFile(
  file: File
): Promise<{
  ok: boolean;
  count?: number;
  rawEntries?: Array<{ className: string; classNo: number; eventCode: string }>;
  error?: string;
}> {
  try {
    const { rows } = parseDbfBytes(await file.arrayBuffer(), 'big5');
    const parsed: Array<{ className: string; classNo: number; eventCode: string }> = [];
    for (const r of rows) {
      const className = String(r.CLASS || '').trim().toUpperCase();
      const classNo = Number(r.NO);
      if (!className || !classNo) continue;
      for (let i = 1; i <= 8; i++) {
        const code = String(r[`ENTRY_${i}`] || '').trim();
        if (code) parsed.push({ className, classNo, eventCode: code });
      }
    }
    return { ok: true, count: parsed.length, rawEntries: parsed };
  } catch (err) {
    return { ok: false, error: `解析失敗：${(err as Error)?.message || String(err)}` };
  }
}

export async function importLanesFile(
  file: File
): Promise<{ ok: boolean; count?: number; laneResults?: LaneResult[]; error?: string }> {
  try {
    const { rows } = parseDbfBytes(await file.arrayBuffer(), 'big5');
    const db = await loadDatabase();
    const laneResults = mapRowsToLaneResults(
      rows,
      db?.events || [],
      db?.students || [],
      db?.config?.laneOrder && db.config.laneOrder.length >= 4
        ? db.config.laneOrder
        : [3, 4, 5, 6, 7, 2, 1, 8]
    );
    return { ok: true, count: laneResults.length, laneResults };
  } catch (err) {
    return { ok: false, error: `解析線道檔失敗：${(err as Error)?.message || String(err)}` };
  }
}

export function downloadTextFile(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  const blob = new Blob(['\uFEFF' + content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
