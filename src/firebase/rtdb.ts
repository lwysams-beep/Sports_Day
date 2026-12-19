import {
  get,
  onChildAdded,
  onChildChanged,
  onChildRemoved,
  onDisconnect,
  onValue,
  ref,
  remove,
  set,
  update,
  type Unsubscribe,
} from 'firebase/database';
import {
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  type User,
} from 'firebase/auth';
import type {
  AuditLogEntry,
  AutoTimingEntry,
  AutoTimingHeatRecord,
  EntryRecord,
  LaneResult,
  RainyEventDecision,
  RainyPlanState,
  SchoolConfig,
  SportEvent,
  SportsDatabase,
  StationPresence,
} from '../types.ts';
import type { PublicMeetPayload } from '../api.ts';
import { recalculateEventResults } from '../engine/sportsEngine.ts';
import { getFirebaseAuth, getFirebaseDb } from './config.ts';

const ROOT_PATH = 'sportsday';
const PRIVATE_PATH = `${ROOT_PATH}/private`;
const PUBLIC_PATH = `${ROOT_PATH}/public`;
const META_PATH = `${ROOT_PATH}/meta`;
const BACKUPS_PATH = `${ROOT_PATH}/backups`;

/**
 * Firebase Realtime Database 鍵名不可包含 . # $ [ ] /
 * 此編碼函數將非法字元轉為安全的十六進位轉義，確保中文項目代碼或 .json 檔名皆合法。
 */
export function toRtdbKey(raw: string): string {
  return String(raw || '_empty_').replace(/[%./#$\[\]]/g, (ch) => {
    const hex = ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0');
    return `_${hex}_`;
  });
}

/**
 * Firebase Realtime Database 寫入時不允許 undefined 值，遞迴清除之。
 */
export function stripUndefined<T>(input: T): T {
  if (input === null || input === undefined) return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripUndefined(item)) as unknown as T;
  }
  if (typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return input;
}

function fromRtdbCollection<T>(val: Record<string, T> | T[] | null | undefined): T[] {
  if (!val) return [];
  if (Array.isArray(val)) return val.filter((x): x is T => x !== null && x !== undefined);
  return Object.values(val).filter((x): x is T => x !== null && x !== undefined);
}

function entryKey(studentId: string, eventCode: string): string {
  return toRtdbKey(`${studentId}__${eventCode}`);
}

function buildPublicConfig(config: SchoolConfig) {
  return stripUndefined({
    schoolName: config.schoolName,
    meetTitle: config.meetTitle,
    schoolYear: config.schoolYear,
    heatsDate: config.heatsDate,
    finalsDate: config.finalsDate,
    venue: config.venue,
    numLanes: config.numLanes,
    houses: config.houses || [],
    // 以下為公開計分規則，供家長看台在多人併發寫入時即時重算準確名次與總分（不含任何私隱）
    positionScores: config.positionScores || [9, 7, 6, 5, 4, 3, 2, 1],
    newRecordBonus: config.newRecordBonus ?? 0,
    equalRecordBonus: config.equalRecordBonus ?? 0,
    standardBonus: config.standardBonus ?? 0,
    participationBonus: config.participationBonus ?? 0,
    absentPenalty: config.absentPenalty ?? 0,
    relayDoublePoints: Boolean(config.relayDoublePoints),
  });
}

function buildPublicEvent(e: SportEvent) {
  return stripUndefined({
    code: e.code,
    name: e.name,
    grade: e.grade,
    type: e.type,
    sex: e.sex,
    round: e.round,
    isRelay: e.isRelay,
    classScore: e.classScore,
    houseScore: e.houseScore,
    selfScore: e.selfScore,
    doublePoints: e.doublePoints,
    record: e.record,
    recordHolder: e.recordHolder,
    recordYear: e.recordYear,
    standard: e.standard,
  });
}

function buildPublicLaneResult(r: LaneResult) {
  return stripUndefined({
    id: r.id,
    eventCode: r.eventCode,
    heatNum: r.heatNum,
    laneNo: r.laneNo,
    className: r.className,
    classNo: r.classNo,
    cname: r.cname,
    runners: r.runners
      ? r.runners.map((rn) =>
          stripUndefined({
            cname: rn.cname,
            className: rn.className,
            classNo: rn.classNo,
          })
        )
      : undefined,
    sex: r.sex,
    house: r.house,
    grade: r.grade,
    attempts: r.attempts,
    record: r.record,
    status: r.status,
    checkedIn: Boolean(r.checkedIn),
    heatPos: r.heatPos,
    finalPos: r.finalPos,
    isNewRecord: Boolean(r.isNewRecord),
    isEqualRecord: Boolean(r.isEqualRecord),
    isStandard: Boolean(r.isStandard),
    posScore: r.posScore || 0,
    recScore: r.recScore || 0,
    stdScore: r.stdScore || 0,
    partScore: r.partScore || 0,
    absScore: r.absScore || 0,
    totalScore: r.totalScore || 0,
    remarks: r.remarks || '',
  });
}

function buildLaneResultsMap(
  laneResults: LaneResult[],
  mapper: (r: LaneResult) => unknown
): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {};
  for (const r of laneResults) {
    const evKey = toRtdbKey(r.eventCode);
    const rowKey = toRtdbKey(r.id);
    if (!out[evKey]) out[evKey] = {};
    out[evKey][rowKey] = mapper(r);
  }
  return out;
}

function buildEntriesMap(entries: EntryRecord[]): Record<string, EntryRecord> {
  const out: Record<string, EntryRecord> = {};
  for (const e of entries) {
    out[entryKey(e.studentId, e.eventCode)] = stripUndefined(e);
  }
  return out;
}

function buildAuditLogsMap(logs: AuditLogEntry[]): Record<string, AuditLogEntry> {
  const out: Record<string, AuditLogEntry> = {};
  for (const log of logs.slice(0, 1000)) {
    out[toRtdbKey(log.id)] = stripUndefined(log);
  }
  return out;
}

function buildAuditLogsForRowChanges(
  eventCode: string,
  eventName: string,
  changedRows: LaneResult[],
  prevRows: LaneResult[],
  operatorName: string,
  nowIso: string
): { stampedRows: LaneResult[]; newLogs: AuditLogEntry[] } {
  const teacher = (operatorName || '').trim() || '未具名老師';
  const prevMap = new Map(prevRows.map((r) => [r.id, r]));
  const newLogs: AuditLogEntry[] = [];
  let lockChanged: 'LOCK' | 'UNLOCK' | null = null;

  const stampedRows = changedRows.map((patch) => {
    const prev = prevMap.get(patch.id);
    if (!prev) {
      return { ...patch, updatedBy: patch.updatedBy || teacher, updatedAt: patch.updatedAt || nowIso };
    }

    const prevRec = String(prev.record || '');
    const nextRec = String(patch.record || '');
    const prevStatus = String(prev.status || '');
    const nextStatus = String(patch.status || '');
    const prevAttempts = JSON.stringify(prev.attempts || []);
    const nextAttempts = JSON.stringify(patch.attempts || []);
    const prevChecked = Boolean(prev.checkedIn);
    const nextChecked = Boolean(patch.checkedIn);
    const prevLocked = Boolean(prev.locked);
    const nextLocked = Boolean(patch.locked);

    if (prevLocked !== nextLocked) {
      lockChanged = nextLocked ? 'LOCK' : 'UNLOCK';
    }

    const changes: string[] = [];
    if (prevRec !== nextRec) {
      changes.push(`成績「${prevRec || '空白'}」→「${nextRec || '空白'}」`);
    }
    if (prevAttempts !== nextAttempts && patch.attempts) {
      changes.push(`試跳/擲 [${patch.attempts.map((a) => a || '-').join(', ')}]`);
    }
    if (prevStatus !== nextStatus && !(prevRec !== nextRec && nextStatus === 'OK')) {
      changes.push(`狀態「${prevStatus || '未定'}」→「${nextStatus || '清除'}」`);
    }
    if (prevChecked !== nextChecked) {
      changes.push(nextChecked ? '檢錄報到 ✓' : '取消報到');
    }

    if (changes.length > 0) {
      const targetLabel = `${patch.className || ''}${patch.classNo ? `(${patch.classNo})` : ''} ${patch.cname || ''}`.trim();
      const action: AuditLogEntry['action'] =
        prevRec !== nextRec || prevAttempts !== nextAttempts
          ? 'RESULT_EDIT'
          : prevStatus !== nextStatus
            ? 'STATUS_CHANGE'
            : 'MARSHALLING';
      newLogs.push({
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        timestamp: nowIso,
        teacher,
        action,
        eventCode,
        eventName,
        targetLabel,
        detail: changes.join('；'),
      });
      return { ...patch, updatedBy: teacher, updatedAt: nowIso };
    }

    return {
      ...patch,
      updatedBy: prev.updatedBy || patch.updatedBy,
      updatedAt: prev.updatedAt || patch.updatedAt,
    };
  });

  if (lockChanged) {
    newLogs.push({
      id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      timestamp: nowIso,
      teacher,
      action: lockChanged,
      eventCode,
      eventName,
      targetLabel: '整個項目',
      detail: lockChanged === 'LOCK' ? '鎖定此項目成績（防止修改）' : '解鎖此項目成績（允許修改）',
    });
  }

  return { stampedRows, newLogs };
}

function recalculateAllEvents(
  events: SportEvent[],
  rawLaneResults: LaneResult[],
  config: SchoolConfig
): LaneResult[] {
  const byEvent = new Map<string, LaneResult[]>();
  for (const r of rawLaneResults) {
    if (!byEvent.has(r.eventCode)) byEvent.set(r.eventCode, []);
    byEvent.get(r.eventCode)!.push(r);
  }
  const eventMap = new Map(events.map((e) => [e.code, e]));
  const out: LaneResult[] = [];
  for (const [evCode, rows] of byEvent.entries()) {
    const ev = eventMap.get(evCode);
    if (ev) {
      out.push(...recalculateEventResults(ev, rows, config));
    } else {
      out.push(...rows);
    }
  }
  return out;
}

function parseRainyPlan(raw: unknown): RainyPlanState {
  if (!raw || typeof raw !== 'object') {
    return { active: false, decisions: {} };
  }
  const obj = raw as { active?: boolean; decisions?: Record<string, RainyEventDecision> };
  const decisions: Record<string, RainyEventDecision> = {};
  if (obj.decisions && typeof obj.decisions === 'object') {
    for (const [k, v] of Object.entries(obj.decisions)) {
      if (v && typeof v === 'object' && v.mode) {
        const code = v.eventCode || k;
        decisions[code] = { ...v, eventCode: code };
      }
    }
  }
  return {
    active: Boolean(obj.active),
    decisions,
  };
}

function serializeRainyPlan(plan?: RainyPlanState) {
  const safeDecisions: Record<string, RainyEventDecision> = {};
  for (const [code, dec] of Object.entries(plan?.decisions || {})) {
    if (dec && dec.mode) {
      safeDecisions[toRtdbKey(code)] = stripUndefined({ ...dec, eventCode: code });
    }
  }
  return stripUndefined({
    active: Boolean(plan?.active),
    decisions: safeDecisions,
  });
}

function parseAutoTiming(raw: unknown): Record<string, AutoTimingHeatRecord> {
  if (!raw || typeof raw !== 'object') return {};
  const out: Record<string, AutoTimingHeatRecord> = {};
  for (const [k, v] of Object.entries(raw as Record<string, AutoTimingHeatRecord>)) {
    if (!v || typeof v !== 'object') continue;
    const key = v.key || k;
    out[key] = {
      ...v,
      key,
      entries: fromRtdbCollection<AutoTimingEntry>(
        v.entries as AutoTimingEntry[] | Record<string, AutoTimingEntry>
      ),
    };
  }
  return out;
}

function serializeAutoTiming(map?: Record<string, AutoTimingHeatRecord>) {
  const safe: Record<string, AutoTimingHeatRecord> = {};
  for (const [key, rec] of Object.entries(map || {})) {
    if (!rec) continue;
    safe[toRtdbKey(key)] = stripUndefined({
      ...rec,
      key,
      entries: rec.entries || [],
    });
  }
  return safe;
}

function parsePrivateSnapshot(raw: Record<string, unknown> | null): SportsDatabase | null {
  if (!raw || !raw.config) return null;
  const rawConfig = raw.config as Partial<SchoolConfig>;
  // Firebase RTDB 會自動刪除空陣列 []，讀取時必須還原所有必要的陣列欄位預設值
  const config: SchoolConfig = {
    ...(rawConfig as SchoolConfig),
    laneOrder: fromRtdbCollection<number>(rawConfig.laneOrder as number[] | Record<string, number>),
    positionScores: fromRtdbCollection<number>(
      rawConfig.positionScores as number[] | Record<string, number>
    ),
    houses: fromRtdbCollection(rawConfig.houses as SchoolConfig['houses']),
    gradeDefinitions: fromRtdbCollection(
      rawConfig.gradeDefinitions as SchoolConfig['gradeDefinitions']
    ).map((g) => ({
      ...g,
      classLevels: fromRtdbCollection<string>(g.classLevels as string[] | Record<string, string>),
    })),
  };
  if (config.laneOrder.length === 0) config.laneOrder = [3, 4, 5, 6, 7, 2, 1, 8];
  if (config.positionScores.length === 0) config.positionScores = [9, 7, 6, 5, 4, 3, 2, 1];

  const events = fromRtdbCollection<SportEvent>(raw.events as SportEvent[] | Record<string, SportEvent>);
  const students = fromRtdbCollection<SportsDatabase['students'][number]>(
    raw.students as SportsDatabase['students'] | Record<string, SportsDatabase['students'][number]>
  ).map((s) => ({
    ...s,
    classHistory: s.classHistory
      ? fromRtdbCollection(s.classHistory as NonNullable<typeof s.classHistory>)
      : undefined,
  }));
  const entries = fromRtdbCollection<EntryRecord>(
    raw.entries as EntryRecord[] | Record<string, EntryRecord>
  );
  const programme = fromRtdbCollection<SportsDatabase['programme'][number]>(
    raw.programme as SportsDatabase['programme'] | Record<string, SportsDatabase['programme'][number]>
  );

  // laneResults 在 RTDB 以 { [evKey]: { [rowKey]: LaneResult } } 存放，相容舊陣列格式
  const rawLanesNode = raw.laneResults as
    | LaneResult[]
    | Record<string, Record<string, LaneResult> | LaneResult[]>
    | undefined;
  let flatLanes: LaneResult[] = [];
  if (Array.isArray(rawLanesNode)) {
    flatLanes = rawLanesNode.filter(Boolean);
  } else if (rawLanesNode && typeof rawLanesNode === 'object') {
    for (const evGroup of Object.values(rawLanesNode)) {
      flatLanes.push(...fromRtdbCollection<LaneResult>(evGroup));
    }
  }

  // 即時重算全項目名次、破紀錄與得分，確保多人同毫秒行級寫入後排名 100% 一致
  const laneResults = recalculateAllEvents(events, flatLanes, config);

  const serviceTeams = fromRtdbCollection(
    raw.serviceTeams as SportsDatabase['serviceTeams']
  ).map((team) => ({
    ...team,
    memberIds: fromRtdbCollection<string>(team.memberIds as string[] | Record<string, string>),
  }));

  const archives = fromRtdbCollection(raw.archives as SportsDatabase['archives']).map((arch) => ({
    ...arch,
    studentRecords: fromRtdbCollection(arch.studentRecords as typeof arch.studentRecords),
    brokenRecords: fromRtdbCollection(arch.brokenRecords as typeof arch.brokenRecords),
  }));

  const auditLogs = fromRtdbCollection<AuditLogEntry>(
    raw.auditLogs as AuditLogEntry[] | Record<string, AuditLogEntry>
  )
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
    .slice(0, 1000);

  return {
    version: Number(raw.version) || 1,
    updatedAt: String(raw.updatedAt || new Date().toISOString()),
    config,
    students,
    events,
    entries,
    programme,
    laneResults,
    brokenRecords: fromRtdbCollection(raw.brokenRecords as SportsDatabase['brokenRecords']),
    serviceTeams,
    archives,
    auditLogs,
    handledAnnouncements: (raw.handledAnnouncements || {}) as SportsDatabase['handledAnnouncements'],
    awardedItems: (raw.awardedItems || {}) as SportsDatabase['awardedItems'],
    rainyPlan: parseRainyPlan(raw.rainyPlan),
    autoTiming: parseAutoTiming(raw.autoTiming),
  };
}

function parsePublicSnapshot(raw: Record<string, unknown> | null): PublicMeetPayload {
  if (!raw) return { enabled: false, ready: false };
  if (raw.enabled === false) {
    return {
      enabled: false,
      ready: true,
      schoolName: (raw.config as { schoolName?: string } | undefined)?.schoolName,
    };
  }
  const rawPubConfig = raw.config as (PublicMeetPayload['config'] & Partial<SchoolConfig>) | undefined;
  const config = rawPubConfig
    ? {
        ...rawPubConfig,
        houses: fromRtdbCollection(rawPubConfig.houses as NonNullable<PublicMeetPayload['config']>['houses']),
        positionScores: fromRtdbCollection<number>(
          rawPubConfig.positionScores as number[] | Record<string, number>
        ),
      }
    : undefined;
  if (config && config.positionScores.length === 0) {
    config.positionScores = [9, 7, 6, 5, 4, 3, 2, 1];
  }
  const events = fromRtdbCollection<
    NonNullable<PublicMeetPayload['events']>[number] & Partial<SportEvent>
  >(raw.events as Record<string, NonNullable<PublicMeetPayload['events']>[number]>);
  const programme = fromRtdbCollection<NonNullable<PublicMeetPayload['programme']>[number]>(
    raw.programme as Record<string, NonNullable<PublicMeetPayload['programme']>[number]>
  );

  const rawLanesNode = raw.laneResults as
    | LaneResult[]
    | Record<string, Record<string, LaneResult> | LaneResult[]>
    | undefined;
  let flatLanes: LaneResult[] = [];
  if (Array.isArray(rawLanesNode)) {
    flatLanes = rawLanesNode.filter(Boolean);
  } else if (rawLanesNode && typeof rawLanesNode === 'object') {
    for (const evGroup of Object.values(rawLanesNode)) {
      flatLanes.push(...fromRtdbCollection<LaneResult>(evGroup));
    }
  }

  // 家長端也用同一套純計算引擎即時重算名次與得分，多人併發錄入時即時準確
  let normalizedLanes = flatLanes;
  if (config && events.length > 0 && flatLanes.length > 0) {
    const calcConfig = {
      positionScores: config.positionScores || [9, 7, 6, 5, 4, 3, 2, 1],
      newRecordBonus: config.newRecordBonus ?? 0,
      equalRecordBonus: config.equalRecordBonus ?? 0,
      standardBonus: config.standardBonus ?? 0,
      participationBonus: config.participationBonus ?? 0,
      absentPenalty: config.absentPenalty ?? 0,
      relayDoublePoints: Boolean(config.relayDoublePoints),
    } as SchoolConfig;
    normalizedLanes = recalculateAllEvents(events as SportEvent[], flatLanes, calcConfig);
  }

  return {
    enabled: true,
    ready: true,
    updatedAt: String(raw.updatedAt || ''),
    config,
    programme,
    events,
    laneResults: normalizedLanes.map((r) => ({
      id: r.id,
      eventCode: r.eventCode,
      heatNum: r.heatNum,
      laneNo: r.laneNo,
      className: r.className,
      classNo: r.classNo,
      cname: r.cname,
      runners: r.runners,
      sex: r.sex,
      house: r.house,
      grade: r.grade,
      record: r.record || '',
      status: r.status || '',
      checkedIn: Boolean(r.checkedIn),
      heatPos: r.heatPos,
      finalPos: r.finalPos,
      isNewRecord: Boolean(r.isNewRecord),
      totalScore: r.totalScore || 0,
      remarks: r.remarks || '',
    })),
  };
}

// =========================
// Firebase Authentication
// =========================

export function subscribeFirebaseAuth(cb: (user: User | null) => void): Unsubscribe {
  return onAuthStateChanged(getFirebaseAuth(), cb);
}

export async function loginFirebaseTeacher(
  email: string,
  password: string
): Promise<{ ok: boolean; error?: string }> {
  try {
    await signInWithEmailAndPassword(getFirebaseAuth(), email.trim(), password);
    return { ok: true };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    if (
      code === 'auth/invalid-credential' ||
      code === 'auth/wrong-password' ||
      code === 'auth/user-not-found'
    ) {
      return { ok: false, error: '帳號或密碼不正確，請重新輸入' };
    }
    if (code === 'auth/invalid-email') {
      return { ok: false, error: '請輸入有效的老師登入電郵地址' };
    }
    if (code === 'auth/too-many-requests') {
      return { ok: false, error: '嘗試次數過多，請稍後再試' };
    }
    return { ok: false, error: `Firebase 登入失敗：${(err as Error)?.message || code}` };
  }
}

export async function logoutFirebaseTeacher(): Promise<void> {
  await signOut(getFirebaseAuth());
}

export async function fetchFirebasePublicMeta(): Promise<{
  schoolName?: string;
  meetTitle?: string;
  updatedAt?: string;
}> {
  try {
    const snap = await get(ref(getFirebaseDb(), META_PATH));
    if (!snap.exists()) return {};
    return (snap.val() || {}) as { schoolName?: string; meetTitle?: string; updatedAt?: string };
  } catch {
    return {};
  }
}

// =========================
// 即時連線狀態 & 訂閱
// =========================

export function subscribeFirebaseConnection(cb: (connected: boolean) => void): Unsubscribe {
  const connRef = ref(getFirebaseDb(), '.info/connected');
  return onValue(connRef, (snap) => {
    cb(Boolean(snap.val()));
  });
}

export function subscribePrivateDatabase(
  onData: (db: SportsDatabase | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const dbRef = ref(getFirebaseDb(), PRIVATE_PATH);
  return onValue(
    dbRef,
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(parsePrivateSnapshot(snap.val() as Record<string, unknown>));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

export function subscribePublicMeet(
  onData: (payload: PublicMeetPayload) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const pubRef = ref(getFirebaseDb(), PUBLIC_PATH);
  return onValue(
    pubRef,
    (snap) => {
      if (!snap.exists()) {
        onData({ enabled: false, ready: false });
        return;
      }
      onData(parsePublicSnapshot(snap.val() as Record<string, unknown>));
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

// =========================
// 讀取與寫入操作
// =========================

export async function loadPrivateDatabaseOnce(): Promise<SportsDatabase | null> {
  const snap = await get(ref(getFirebaseDb(), PRIVATE_PATH));
  if (!snap.exists()) return null;
  return parsePrivateSnapshot(snap.val() as Record<string, unknown>);
}

/**
 * 輕量分層讀取：登入時只抓取核心賽程與名單，不下載龐大的歷屆檔案 (archives) 與審計日誌 (auditLogs)，
 * 節省初期流量並加快開啟速度。
 */
export async function loadCoreDatabaseOnce(): Promise<SportsDatabase | null> {
  const db = getFirebaseDb();
  const [
    cfgSnap,
    verSnap,
    updSnap,
    evSnap,
    prgSnap,
    stuSnap,
    entSnap,
    laneSnap,
    brkSnap,
    teamSnap,
    annSnap,
    awardSnap,
    rainySnap,
    autoTimingSnap,
  ] = await Promise.all([
    get(ref(db, `${PRIVATE_PATH}/config`)),
    get(ref(db, `${PRIVATE_PATH}/version`)),
    get(ref(db, `${PRIVATE_PATH}/updatedAt`)),
    get(ref(db, `${PRIVATE_PATH}/events`)),
    get(ref(db, `${PRIVATE_PATH}/programme`)),
    get(ref(db, `${PRIVATE_PATH}/students`)),
    get(ref(db, `${PRIVATE_PATH}/entries`)),
    get(ref(db, `${PRIVATE_PATH}/laneResults`)),
    get(ref(db, `${PRIVATE_PATH}/brokenRecords`)),
    get(ref(db, `${PRIVATE_PATH}/serviceTeams`)),
    get(ref(db, `${PRIVATE_PATH}/handledAnnouncements`)),
    get(ref(db, `${PRIVATE_PATH}/awardedItems`)),
    get(ref(db, `${PRIVATE_PATH}/rainyPlan`)),
    get(ref(db, `${PRIVATE_PATH}/autoTiming`)),
  ]);

  if (!cfgSnap.exists()) return null;
  return parsePrivateSnapshot({
    version: verSnap.val(),
    updatedAt: updSnap.val(),
    config: cfgSnap.val(),
    events: evSnap.val(),
    programme: prgSnap.val(),
    students: stuSnap.val(),
    entries: entSnap.val(),
    laneResults: laneSnap.val(),
    brokenRecords: brkSnap.val(),
    serviceTeams: teamSnap.val(),
    handledAnnouncements: annSnap.val(),
    awardedItems: awardSnap.val(),
    rainyPlan: rainySnap.val(),
    autoTiming: autoTimingSnap.val(),
  });
}

/**
 * 單一項目精準即時訂閱：
 * 只監聽 sportsday/private/laneResults/{eventCode}，
 * 6-7 位老師同時在不同項目輸入時完全 0 互相觸發、0 多餘流量！
 */
export function subscribeSingleEventLanes(
  eventCode: string,
  event: SportEvent | undefined,
  config: SchoolConfig,
  onRows: (rows: LaneResult[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const evKey = toRtdbKey(eventCode);
  const evRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/laneResults/${evKey}`);
  return onValue(
    evRef,
    (snap) => {
      if (!snap.exists()) {
        onRows([]);
        return;
      }
      const rawRows = fromRtdbCollection<LaneResult>(
        snap.val() as Record<string, LaneResult> | LaneResult[]
      );
      const recalculated = event ? recalculateEventResults(event, rawRows, config) : rawRows;
      onRows(recalculated);
    },
    (err) => {
      if (onError) onError(err);
    }
  );
}

/**
 * 僅讀取最新全體成績線道（供總覽主頁與冠軍總榜按需刷新，不抓學生/歷屆檔案）
 */
export async function loadAllLaneResultsOnce(
  events: SportEvent[],
  config: SchoolConfig
): Promise<LaneResult[]> {
  const snap = await get(ref(getFirebaseDb(), `${PRIVATE_PATH}/laneResults`));
  if (!snap.exists()) return [];
  const rawLanesNode = snap.val() as
    | LaneResult[]
    | Record<string, Record<string, LaneResult> | LaneResult[]>
    | undefined;
  let flatLanes: LaneResult[] = [];
  if (Array.isArray(rawLanesNode)) {
    flatLanes = rawLanesNode.filter(Boolean);
  } else if (rawLanesNode && typeof rawLanesNode === 'object') {
    for (const evGroup of Object.values(rawLanesNode)) {
      flatLanes.push(...fromRtdbCollection<LaneResult>(evGroup));
    }
  }
  return recalculateAllEvents(events, flatLanes, config);
}

/**
 * 按需讀取歷屆封存檔案（只有進入「歷年檔案／升班」才載入）
 */
export async function loadArchivesOnce(): Promise<NonNullable<SportsDatabase['archives']>> {
  const snap = await get(ref(getFirebaseDb(), `${PRIVATE_PATH}/archives`));
  if (!snap.exists()) return [];
  return fromRtdbCollection(snap.val() as SportsDatabase['archives']).map((arch) => ({
    ...arch,
    studentRecords: fromRtdbCollection(arch.studentRecords as typeof arch.studentRecords),
    brokenRecords: fromRtdbCollection(arch.brokenRecords as typeof arch.brokenRecords),
  }));
}

/**
 * 按需讀取審計日誌（只有檢視審計日誌時才載入）
 */
export async function loadAuditLogsOnce(): Promise<AuditLogEntry[]> {
  const snap = await get(ref(getFirebaseDb(), `${PRIVATE_PATH}/auditLogs`));
  if (!snap.exists()) return [];
  return fromRtdbCollection<AuditLogEntry>(
    snap.val() as AuditLogEntry[] | Record<string, AuditLogEntry>
  )
    .sort((a, b) => (b.timestamp || '').localeCompare(a.timestamp || ''))
    .slice(0, 1000);
}

/**
 * 按需讀取最新學生名單（進入「學生資料」頁時自動同步，確保看到其他管理員剛改好的名字）
 */
export async function loadStudentsOnce(): Promise<SportsDatabase['students']> {
  const snap = await get(ref(getFirebaseDb(), `${PRIVATE_PATH}/students`));
  if (!snap.exists()) return [];
  return fromRtdbCollection<SportsDatabase['students'][number]>(
    snap.val() as SportsDatabase['students'] | Record<string, SportsDatabase['students'][number]>
  ).map((s) => ({
    ...s,
    classHistory: s.classHistory
      ? fromRtdbCollection(s.classHistory as NonNullable<typeof s.classHistory>)
      : undefined,
  }));
}

export type DbSectionKey =
  | 'config'
  | 'students'
  | 'events'
  | 'entries'
  | 'programme'
  | 'laneResults'
  | 'brokenRecords'
  | 'serviceTeams'
  | 'archives'
  | 'auditLogs'
  | 'handledAnnouncements'
  | 'awardedItems'
  | 'rainyPlan'
  | 'autoTiming';

/**
 * 細粒度局部寫入（只寫入實際有變動的節點！）：
 * 例如按「重設成績」只寫 laneResults，改「系統設定」只寫 config，改「學生姓名」只寫 students，
 * 徹底杜絕其他管理員舊分頁把過時的 students 覆蓋回 Firebase！
 */
export async function writePartialDatabaseFirebase(
  db: SportsDatabase,
  sections: DbSectionKey[]
): Promise<{ ok: boolean; updatedAt: string }> {
  const setKeys = new Set(sections);
  const nowIso = new Date().toISOString();
  const publicEnabled = db.config.publicPortalEnabled !== false;

  const updates: Record<string, unknown> = {
    [`${PRIVATE_PATH}/updatedAt`]: nowIso,
    [`${PUBLIC_PATH}/updatedAt`]: nowIso,
    [`${META_PATH}/updatedAt`]: nowIso,
  };

  if (setKeys.has('config')) {
    updates[`${PRIVATE_PATH}/config`] = stripUndefined(db.config);
    updates[`${PUBLIC_PATH}/enabled`] = publicEnabled;
    updates[`${PUBLIC_PATH}/config`] = buildPublicConfig(db.config);
    updates[`${META_PATH}/schoolName`] = db.config.schoolName || '小學陸運會綜合管理系統';
    updates[`${META_PATH}/meetTitle`] = db.config.meetTitle || '';
    updates[`${META_PATH}/publicPortalEnabled`] = publicEnabled;
    if (!publicEnabled) {
      updates[`${PUBLIC_PATH}/programme`] = [];
      updates[`${PUBLIC_PATH}/events`] = [];
      updates[`${PUBLIC_PATH}/laneResults`] = {};
    }
  }
  if (setKeys.has('students')) {
    updates[`${PRIVATE_PATH}/students`] = stripUndefined(db.students || []);
  }
  if (setKeys.has('events')) {
    updates[`${PRIVATE_PATH}/events`] = stripUndefined(db.events || []);
    if (publicEnabled) {
      updates[`${PUBLIC_PATH}/events`] = (db.events || []).map(buildPublicEvent);
    }
  }
  if (setKeys.has('entries')) {
    updates[`${PRIVATE_PATH}/entries`] = buildEntriesMap(db.entries || []);
  }
  if (setKeys.has('programme')) {
    updates[`${PRIVATE_PATH}/programme`] = stripUndefined(db.programme || []);
    if (publicEnabled) {
      updates[`${PUBLIC_PATH}/programme`] = stripUndefined(db.programme || []);
    }
  }
  if (setKeys.has('laneResults')) {
    updates[`${PRIVATE_PATH}/laneResults`] = buildLaneResultsMap(db.laneResults || [], (r) =>
      stripUndefined(r)
    );
    if (publicEnabled) {
      updates[`${PUBLIC_PATH}/laneResults`] = buildLaneResultsMap(
        db.laneResults || [],
        buildPublicLaneResult
      );
    }
  }
  if (setKeys.has('brokenRecords')) {
    updates[`${PRIVATE_PATH}/brokenRecords`] = stripUndefined(db.brokenRecords || []);
  }
  if (setKeys.has('serviceTeams')) {
    updates[`${PRIVATE_PATH}/serviceTeams`] = stripUndefined(db.serviceTeams || []);
  }
  if (setKeys.has('archives')) {
    updates[`${PRIVATE_PATH}/archives`] = stripUndefined(db.archives || []);
  }
  if (setKeys.has('auditLogs')) {
    updates[`${PRIVATE_PATH}/auditLogs`] = buildAuditLogsMap(db.auditLogs || []);
  }
  if (setKeys.has('handledAnnouncements')) {
    updates[`${PRIVATE_PATH}/handledAnnouncements`] = stripUndefined(
      db.handledAnnouncements || {}
    );
  }
  if (setKeys.has('awardedItems')) {
    updates[`${PRIVATE_PATH}/awardedItems`] = stripUndefined(db.awardedItems || {});
  }
  if (setKeys.has('rainyPlan')) {
    updates[`${PRIVATE_PATH}/rainyPlan`] = serializeRainyPlan(db.rainyPlan);
  }
  if (setKeys.has('autoTiming')) {
    updates[`${PRIVATE_PATH}/autoTiming`] = serializeAutoTiming(db.autoTiming);
  }

  await update(ref(getFirebaseDb()), updates);
  return { ok: true, updatedAt: nowIso };
}

export async function writeFullDatabaseFirebase(
  db: SportsDatabase,
  options?: { includeArchives?: boolean; includeAuditLogs?: boolean }
): Promise<{ ok: boolean; updatedAt: string }> {
  const nowIso = new Date().toISOString();
  const payload: SportsDatabase = { ...db, updatedAt: nowIso };
  const publicEnabled = payload.config.publicPortalEnabled !== false;

  const updates: Record<string, unknown> = {
    [`${PRIVATE_PATH}/version`]: payload.version || 1,
    [`${PRIVATE_PATH}/updatedAt`]: nowIso,
    [`${PRIVATE_PATH}/config`]: stripUndefined(payload.config),
    [`${PRIVATE_PATH}/students`]: stripUndefined(payload.students || []),
    [`${PRIVATE_PATH}/events`]: stripUndefined(payload.events || []),
    [`${PRIVATE_PATH}/entries`]: buildEntriesMap(payload.entries || []),
    [`${PRIVATE_PATH}/programme`]: stripUndefined(payload.programme || []),
    [`${PRIVATE_PATH}/laneResults`]: buildLaneResultsMap(payload.laneResults || [], (r) =>
      stripUndefined(r)
    ),
    [`${PRIVATE_PATH}/brokenRecords`]: stripUndefined(payload.brokenRecords || []),
    [`${PRIVATE_PATH}/serviceTeams`]: stripUndefined(payload.serviceTeams || []),
    [`${PRIVATE_PATH}/handledAnnouncements`]: stripUndefined(payload.handledAnnouncements || {}),
    [`${PRIVATE_PATH}/awardedItems`]: stripUndefined(payload.awardedItems || {}),
    [`${PRIVATE_PATH}/rainyPlan`]: serializeRainyPlan(payload.rainyPlan),
    [PUBLIC_PATH]: stripUndefined({
      enabled: publicEnabled,
      updatedAt: nowIso,
      config: buildPublicConfig(payload.config),
      programme: publicEnabled ? payload.programme || [] : [],
      events: publicEnabled ? (payload.events || []).map(buildPublicEvent) : [],
      laneResults: publicEnabled
        ? buildLaneResultsMap(payload.laneResults || [], buildPublicLaneResult)
        : {},
    }),
    [META_PATH]: stripUndefined({
      updatedAt: nowIso,
      schoolName: payload.config.schoolName || '小學陸運會綜合管理系統',
      meetTitle: payload.config.meetTitle || '',
      publicPortalEnabled: publicEnabled,
    }),
  };

  if (options?.includeArchives) {
    updates[`${PRIVATE_PATH}/archives`] = stripUndefined(payload.archives || []);
  }
  if (options?.includeAuditLogs) {
    updates[`${PRIVATE_PATH}/auditLogs`] = buildAuditLogsMap(payload.auditLogs || []);
  }

  await update(ref(getFirebaseDb()), updates);

  return { ok: true, updatedAt: nowIso };
}

/**
 * 行級別多路徑原子寫入：
 * 只更新改動的單一／數筆運動員 row，絕不覆蓋其他老師同毫秒編輯的同項目其他學生；
 * 且完全相容 Firebase SDK 離線佇列，斷線重連自動同步！
 */
export async function patchEventRowsFirebase(
  eventCode: string,
  changedRows: LaneResult[],
  prevEventRows: LaneResult[],
  event: SportEvent | undefined,
  operatorName: string,
  publicPortalEnabled: boolean
): Promise<{
  ok: boolean;
  updatedAt: string;
  stampedRows: LaneResult[];
  newLogs: AuditLogEntry[];
}> {
  const nowIso = new Date().toISOString();
  const evKey = toRtdbKey(eventCode);
  const { stampedRows, newLogs } = buildAuditLogsForRowChanges(
    eventCode,
    event?.name || eventCode,
    changedRows,
    prevEventRows,
    operatorName,
    nowIso
  );

  const updates: Record<string, unknown> = {
    [`${PRIVATE_PATH}/updatedAt`]: nowIso,
    [`${PUBLIC_PATH}/updatedAt`]: nowIso,
    [`${META_PATH}/updatedAt`]: nowIso,
  };

  for (const row of stampedRows) {
    const rowKey = toRtdbKey(row.id);
    updates[`${PRIVATE_PATH}/laneResults/${evKey}/${rowKey}`] = stripUndefined(row);
    if (publicPortalEnabled) {
      updates[`${PUBLIC_PATH}/laneResults/${evKey}/${rowKey}`] = buildPublicLaneResult(row);
    }
  }

  for (const log of newLogs) {
    updates[`${PRIVATE_PATH}/auditLogs/${toRtdbKey(log.id)}`] = stripUndefined(log);
  }

  await update(ref(getFirebaseDb()), updates);
  return { ok: true, updatedAt: nowIso, stampedRows, newLogs };
}

/**
 * 單一項目整組替換（用於晉級決賽等產生全新名單之操作）
 */
export async function replaceEventResultsFirebase(
  eventCode: string,
  nextEventRows: LaneResult[],
  prevEventRows: LaneResult[],
  event: SportEvent | undefined,
  operatorName: string,
  publicPortalEnabled: boolean
): Promise<{
  ok: boolean;
  updatedAt: string;
  stampedRows: LaneResult[];
  newLogs: AuditLogEntry[];
}> {
  const nowIso = new Date().toISOString();
  const evKey = toRtdbKey(eventCode);
  const { stampedRows, newLogs } = buildAuditLogsForRowChanges(
    eventCode,
    event?.name || eventCode,
    nextEventRows,
    prevEventRows,
    operatorName,
    nowIso
  );

  const privateEventMap: Record<string, unknown> = {};
  const publicEventMap: Record<string, unknown> = {};
  for (const row of stampedRows) {
    const rowKey = toRtdbKey(row.id);
    privateEventMap[rowKey] = stripUndefined(row);
    publicEventMap[rowKey] = buildPublicLaneResult(row);
  }

  const updates: Record<string, unknown> = {
    [`${PRIVATE_PATH}/updatedAt`]: nowIso,
    [`${PUBLIC_PATH}/updatedAt`]: nowIso,
    [`${META_PATH}/updatedAt`]: nowIso,
    [`${PRIVATE_PATH}/laneResults/${evKey}`]:
      Object.keys(privateEventMap).length > 0 ? privateEventMap : null,
  };

  if (publicPortalEnabled) {
    updates[`${PUBLIC_PATH}/laneResults/${evKey}`] =
      Object.keys(publicEventMap).length > 0 ? publicEventMap : null;
  }

  for (const log of newLogs) {
    updates[`${PRIVATE_PATH}/auditLogs/${toRtdbKey(log.id)}`] = stripUndefined(log);
  }

  await update(ref(getFirebaseDb()), updates);
  return { ok: true, updatedAt: nowIso, stampedRows, newLogs };
}

/**
 * 報名系統原子增刪：只對新增或移除的 studentId__eventCode 節點做多路徑更新，多位班主任同時報名絕不互蓋。
 */
export async function mutateEntriesFirebase(ops: {
  add?: EntryRecord[];
  remove?: Array<{ studentId: string; eventCode: string }>;
}): Promise<{ ok: boolean; updatedAt: string }> {
  const nowIso = new Date().toISOString();
  const updates: Record<string, unknown> = {
    [`${PRIVATE_PATH}/updatedAt`]: nowIso,
    [`${META_PATH}/updatedAt`]: nowIso,
  };

  for (const r of ops.remove || []) {
    updates[`${PRIVATE_PATH}/entries/${entryKey(r.studentId, r.eventCode)}`] = null;
  }
  for (const a of ops.add || []) {
    updates[`${PRIVATE_PATH}/entries/${entryKey(a.studentId, a.eventCode)}`] = stripUndefined(a);
  }

  await update(ref(getFirebaseDb()), updates);
  return { ok: true, updatedAt: nowIso };
}

// =========================
// 雲端備份與還原
// =========================

export async function listFirebaseBackups(): Promise<string[]> {
  const snap = await get(ref(getFirebaseDb(), BACKUPS_PATH));
  if (!snap.exists()) return [];
  const raw = snap.val() as Record<string, { filename?: string; createdAt?: string }>;
  return Object.values(raw)
    .filter((b) => Boolean(b?.filename))
    .sort((a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || '')))
    .slice(0, 20)
    .map((b) => String(b.filename));
}

export async function createFirebaseBackup(db: SportsDatabase): Promise<string> {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `sportsday-backup-${stamp}.json`;
  const key = toRtdbKey(filename);
  await set(
    ref(getFirebaseDb(), `${BACKUPS_PATH}/${key}`),
    stripUndefined({
      filename,
      createdAt: new Date().toISOString(),
      data: db,
    })
  );
  return filename;
}

export async function restoreFirebaseBackup(filename: string): Promise<SportsDatabase | null> {
  const key = toRtdbKey(filename);
  const snap = await get(ref(getFirebaseDb(), `${BACKUPS_PATH}/${key}`));
  if (!snap.exists()) return null;
  const entry = snap.val() as { data?: SportsDatabase };
  if (!entry?.data) return null;
  await writeFullDatabaseFirebase(entry.data);
  return entry.data;
}

export async function setHandledAnnouncementFirebase(
  announcementKey: string,
  record: { handledAt: string; handledBy: string } | null
): Promise<void> {
  const safeKey = toRtdbKey(announcementKey);
  await update(ref(getFirebaseDb()), {
    [`${PRIVATE_PATH}/handledAnnouncements/${safeKey}`]: record ? stripUndefined(record) : null,
  });
}

export async function setAwardedItemFirebase(
  awardKey: string,
  record: { awardedAt: string; awardedBy: string } | null
): Promise<void> {
  const safeKey = toRtdbKey(awardKey);
  await update(ref(getFirebaseDb()), {
    [`${PRIVATE_PATH}/awardedItems/${safeKey}`]: record ? stripUndefined(record) : null,
  });
}

export function subscribeAwardedItems(
  onData: (awarded: NonNullable<SportsDatabase['awardedItems']>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const awardRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/awardedItems`);
  return onValue(
    awardRef,
    (snap) => {
      onData((snap.exists() ? snap.val() : {}) as NonNullable<SportsDatabase['awardedItems']>);
    },
    (err) => onError?.(err)
  );
}

/**
 * 雨天小王子計時方案（僅管理員可寫入，全體登入老師可即時訂閱，僅 ~1 KB）
 */
export async function setRainyPlanActiveFirebase(active: boolean): Promise<void> {
  await update(ref(getFirebaseDb()), {
    [`${PRIVATE_PATH}/rainyPlan/active`]: Boolean(active),
  });
}

export async function setRainyDecisionFirebase(
  eventCode: string,
  decision: RainyEventDecision | null
): Promise<void> {
  const safeKey = toRtdbKey(eventCode);
  await update(ref(getFirebaseDb()), {
    [`${PRIVATE_PATH}/rainyPlan/decisions/${safeKey}`]: decision
      ? stripUndefined({ ...decision, eventCode })
      : null,
  });
}

export function subscribeRainyPlan(
  onData: (plan: RainyPlanState) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const rainyRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/rainyPlan`);
  return onValue(
    rainyRef,
    (snap) => {
      onData(parseRainyPlan(snap.exists() ? snap.val() : null));
    },
    (err) => onError?.(err)
  );
}

/**
 * 單項目增量實時監聽（供司令台與觀測員使用）：
 * 使用 onChildAdded / onChildChanged / onChildRemoved 監聽 laneResults，
 * 每次有老師修改某項目成績時，RTDB 只推送「那 1 個項目」（約 3-5 KB），不重傳全場其他項目！
 * 內部以 150ms 微批次合併，避免初次載入或多人同時輸入造成過度重繪。
 */
export function subscribeLaneResultsIncremental(
  events: SportEvent[],
  config: SchoolConfig,
  onBatchUpdate: (
    updatedByEvent: Map<string, LaneResult[]>,
    removedEventKeys: Set<string>
  ) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const lanesRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/laneResults`);
  const eventMap = new Map(events.map((e) => [e.code, e]));
  const keyToEventCode = new Map<string, string>();
  for (const ev of events) {
    keyToEventCode.set(toRtdbKey(ev.code), ev.code);
  }

  let pendingUpdates = new Map<string, LaneResult[]>();
  let pendingRemovals = new Set<string>();
  let flushTimer: number | null = null;

  const scheduleFlush = () => {
    if (flushTimer !== null) return;
    flushTimer = window.setTimeout(() => {
      flushTimer = null;
      if (pendingUpdates.size === 0 && pendingRemovals.size === 0) return;
      const updatesToSend = pendingUpdates;
      const removalsToSend = pendingRemovals;
      pendingUpdates = new Map();
      pendingRemovals = new Set();
      onBatchUpdate(updatesToSend, removalsToSend);
    }, 150);
  };

  const handleEventSnap = (snapKey: string | null, rawVal: unknown) => {
    if (!snapKey) return;
    const rawRows = fromRtdbCollection<LaneResult>(
      rawVal as Record<string, LaneResult> | LaneResult[]
    );
    const eventCode = rawRows[0]?.eventCode || keyToEventCode.get(snapKey);
    if (!eventCode) return;
    keyToEventCode.set(snapKey, eventCode);
    const ev = eventMap.get(eventCode);
    const recalculated = ev ? recalculateEventResults(ev, rawRows, config) : rawRows;
    pendingRemovals.delete(eventCode);
    pendingUpdates.set(eventCode, recalculated);
    scheduleFlush();
  };

  const unsubAdd = onChildAdded(
    lanesRef,
    (snap) => handleEventSnap(snap.key, snap.val()),
    (err) => onError?.(err)
  );
  const unsubChange = onChildChanged(
    lanesRef,
    (snap) => handleEventSnap(snap.key, snap.val()),
    (err) => onError?.(err)
  );
  const unsubRemove = onChildRemoved(
    lanesRef,
    (snap) => {
      if (!snap.key) return;
      const eventCode = keyToEventCode.get(snap.key);
      if (!eventCode) return;
      pendingUpdates.delete(eventCode);
      pendingRemovals.add(eventCode);
      scheduleFlush();
    },
    (err) => onError?.(err)
  );

  return () => {
    if (flushTimer !== null) window.clearTimeout(flushTimer);
    unsubAdd();
    unsubChange();
    unsubRemove();
  };
}

/**
 * 即時監聽司令台「已處理消息」狀態（極輕量 ~1 KB），讓多台司令台裝置同步處理進度
 */
export function subscribeHandledAnnouncements(
  onData: (handled: NonNullable<SportsDatabase['handledAnnouncements']>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const annRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/handledAnnouncements`);
  return onValue(
    annRef,
    (snap) => {
      onData(
        (snap.exists() ? snap.val() : {}) as NonNullable<SportsDatabase['handledAnnouncements']>
      );
    },
    (err) => onError?.(err)
  );
}

/**
 * 註冊目前老師所在崗位（利用 Firebase onDisconnect，關閉分頁或斷線會自動清除，僅約 0.2 KB）
 */
export async function registerStationPresence(
  presence: StationPresence
): Promise<void> {
  const presRef = ref(
    getFirebaseDb(),
    `${PRIVATE_PATH}/presence/${toRtdbKey(presence.sessionId)}`
  );
  try {
    await onDisconnect(presRef).remove();
  } catch {
    // ignore onDisconnect setup errors when offline
  }
  await set(presRef, stripUndefined(presence));
}

export async function clearStationPresence(sessionId: string): Promise<void> {
  if (!sessionId) return;
  const presRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/presence/${toRtdbKey(sessionId)}`);
  try {
    await remove(presRef);
  } catch {
    // ignore
  }
}

/**
 * 觀測員即時監聽各崗位目前在線老師名單（全部在線人手總計僅 ~1-2 KB）
 */
export function subscribeStationPresence(
  onData: (list: StationPresence[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const presRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/presence`);
  return onValue(
    presRef,
    (snap) => {
      if (!snap.exists()) {
        onData([]);
        return;
      }
      const list = fromRtdbCollection<StationPresence>(
        snap.val() as Record<string, StationPresence>
      );
      onData(list);
    },
    (err) => onError?.(err)
  );
}

/**
 * 專供徑項起點／終點即時接收「決賽名單」的新增、手動更改與重設清除：
 * 監聽 laneResults 的 onChildAdded / onChildChanged / onChildRemoved，並只處理 round === 'FINAL' 的項目，
 * 讓項目列表即時亮起或重設「紫色脈衝邊框 + (已入決賽名單)」。
 */
export function subscribeNewFinalEvents(
  events: SportEvent[],
  config: SchoolConfig,
  onFinalEventRows: (eventCode: string, rows: LaneResult[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const finalEventMap = new Map(
    events.filter((e) => e.round === 'FINAL').map((e) => [toRtdbKey(e.code), e])
  );
  if (finalEventMap.size === 0) return () => {};

  const lanesRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/laneResults`);
  const handleSnap = (snapKey: string | null, rawVal: unknown) => {
    if (!snapKey) return;
    const ev = finalEventMap.get(snapKey);
    if (!ev) return;
    const rawRows = fromRtdbCollection<LaneResult>(
      rawVal as Record<string, LaneResult> | LaneResult[]
    );
    onFinalEventRows(ev.code, recalculateEventResults(ev, rawRows, config));
  };

  const unsubAdd = onChildAdded(
    lanesRef,
    (snap) => handleSnap(snap.key, snap.val()),
    (err) => onError?.(err)
  );
  const unsubChange = onChildChanged(
    lanesRef,
    (snap) => handleSnap(snap.key, snap.val()),
    (err) => onError?.(err)
  );
  const unsubRemove = onChildRemoved(
    lanesRef,
    (snap) => {
      if (!snap.key) return;
      const ev = finalEventMap.get(snap.key);
      if (!ev) return;
      onFinalEventRows(ev.code, []);
    },
    (err) => onError?.(err)
  );

  return () => {
    unsubAdd();
    unsubChange();
    unsubRemove();
  };
}

/**
 * 寫入單一組（Heat）的 iPad 自動計時結果至 RTDB（極輕量 ~0.5 KB），
 * 讓「徑項 (終點名次)」手機即時收到該組衝線時間序列。
 */
export async function saveAutoTimingHeatFirebase(
  record: AutoTimingHeatRecord
): Promise<{ ok: boolean; updatedAt: string }> {
  const nowIso = new Date().toISOString();
  const safeKey = toRtdbKey(record.key);
  const payload = stripUndefined({
    ...record,
    updatedAt: nowIso,
    entries: record.entries || [],
  });
  await set(ref(getFirebaseDb(), `${PRIVATE_PATH}/autoTiming/${safeKey}`), payload);
  return { ok: true, updatedAt: nowIso };
}

/**
 * 即時監聽 iPad 自動計時數據（供「徑項 (自動計時)」與「徑項 (終點名次)」即時同步）
 */
export function subscribeAutoTiming(
  onData: (map: Record<string, AutoTimingHeatRecord>) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const autoRef = ref(getFirebaseDb(), `${PRIVATE_PATH}/autoTiming`);
  return onValue(
    autoRef,
    (snap) => {
      onData(parseAutoTiming(snap.exists() ? snap.val() : {}));
    },
    (err) => onError?.(err)
  );
}
