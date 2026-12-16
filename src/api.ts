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
} from './firebase/rtdb.ts';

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
  const fd = new FormData();
  const coreNames = new Set([
    'SYSTEM.MEM',
    'SYSCODES.DBF',
    'SYSLANE.DBF',
    'SYSHOUSE.DBF',
    'STUDENT.DBF',
    'ENTRY.DBF',
    'PRGMHEAT.DBF',
    'LANEHEAT.DBF',
    'LANEFNL.DBF',
  ]);
  const list = Array.from(files);
  // 只上傳 CAPS 核心資料檔（過濾掉 EXE/DLL/FRX 等數百個無關檔案，速度秒完成！）
  const filtered = list.filter((f) => {
    const name = f.name.toUpperCase();
    // 排除子資料夾（如 REPORTS_BACKUP）中的重複檔案
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    const depth = rel.split('/').length;
    return coreNames.has(name) && depth <= 2;
  });
  const toSend = filtered.length > 0 ? filtered : list.slice(0, 30);
  for (const f of toSend) {
    fd.append('files', f, f.name);
  }
  const res = await fetch('/api/import/caps-folder', { method: 'POST', body: fd });
  return (await res.json()) as { ok: boolean; summary?: CapsFolderImportSummary; error?: string };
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

export async function saveDatabase(db: SportsDatabase): Promise<{ ok: boolean; viaServer: boolean }> {
  localStorage.setItem(LOCAL_KEY, JSON.stringify(db));
  if (isFirebaseEnabled()) {
    try {
      await writeFullDatabaseFirebase(db);
      return { ok: true, viaServer: true };
    } catch {
      return { ok: false, viaServer: false };
    }
  }
  try {
    const res = await fetchWithRetry('/api/db', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(db),
    });
    return { ok: res.ok, viaServer: res.ok };
  } catch {
    return { ok: false, viaServer: false };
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
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/import/students', { method: 'POST', body: fd });
  return (await res.json()) as { ok: boolean; count?: number; students?: Student[]; error?: string };
}

export async function importEventsFile(
  file: File
): Promise<{ ok: boolean; count?: number; events?: SportEvent[]; error?: string }> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/import/events', { method: 'POST', body: fd });
  return (await res.json()) as { ok: boolean; count?: number; events?: SportEvent[]; error?: string };
}

export async function importEntriesFile(
  file: File
): Promise<{
  ok: boolean;
  count?: number;
  rawEntries?: Array<{ className: string; classNo: number; eventCode: string }>;
  error?: string;
}> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/import/entries', { method: 'POST', body: fd });
  return (await res.json()) as {
    ok: boolean;
    count?: number;
    rawEntries?: Array<{ className: string; classNo: number; eventCode: string }>;
    error?: string;
  };
}

export async function importLanesFile(
  file: File
): Promise<{ ok: boolean; count?: number; laneResults?: LaneResult[]; error?: string }> {
  const fd = new FormData();
  fd.append('file', file);
  const res = await fetch('/api/import/lanes', { method: 'POST', body: fd });
  return (await res.json()) as {
    ok: boolean;
    count?: number;
    laneResults?: LaneResult[];
    error?: string;
  };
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
