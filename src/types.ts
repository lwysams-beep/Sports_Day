export type Sex = 'M' | 'F' | 'X';
export type EventType = 'T' | 'F'; // T = Track 徑賽, F = Field 田賽
export type EventRound = 'HEAT' | 'FINAL' | 'DIRECT_FINAL';
export type ResultStatus = '' | 'OK' | 'ABS' | 'DQ' | 'DNF' | 'DNS';

export interface GradeDefinition {
  code: string; // A, B, C, D, O, X
  label: string; // 甲組(小六), 乙組(小五), 丙組(小四), 丁組(小三)
  classLevels: string[]; // ['P6'], ['P5'], etc.
  birthYearStart?: number;
  birthYearEnd?: number;
}

export interface HouseDefinition {
  code: string;
  name: string;
  color: string;
}

export interface BookletSettings {
  themeSlogan: string; // 場刊主題口號（例：團結拼搏・超越自我）
  ceremonySchedule: string; // 開幕禮／閉幕禮／頒獎典禮流程
  officialsText: string; // 大會工作人員名單
  rulesText: string; // 比賽規則與注意事項
  includeCover: boolean;
  includeOfficials: boolean;
  includeSchedule: boolean;
  includeStartLists: boolean;
  includeRecords: boolean;
  showAthleteNo: boolean; // 對標 CAPS PROGRAMMEA4 vs PROGRAMMEA4_NOID
  compactTwoColumn: boolean; // 省紙雙欄排版
}

export interface SchoolConfig {
  schoolName: string;
  schoolLogoUrl?: string; // 學校校徽／Logo 圖片網址（如 Cloudinary）
  meetTitle: string;
  schoolYear: string;
  heatsDate: string;
  finalsDate: string;
  venue: string;
  numLanes: number;
  laneOrder: number[]; // index 0 = 1st seed lane number, e.g. [3,4,5,6,7,2,1,8]
  positionScores: number[]; // index 0 = 1st place points, e.g. [9,7,6,5,4,3,2,1]
  newRecordBonus: number;
  equalRecordBonus: number;
  standardBonus: number;
  participationBonus: number;
  absentPenalty: number;
  relayDoublePoints: boolean;
  maxEventsPerStudent: number;
  enforceTrackFieldRule: boolean; // 限制最多兩田一徑或兩徑一田
  gradeMode: 'classLevel' | 'birthYear';
  gradeDefinitions: GradeDefinition[];
  houses: HouseDefinition[];
  championshipMode: 'class' | 'house' | 'both';
  onlineEntryEnabled: boolean;
  publicPortalEnabled?: boolean; // 是否開放家長 QR Code 唯讀查詢頁（預設開啟）
  parentChildRelayFormat?: '2x100' | '2x200' | '4x100'; // 親子接力賽制格式
  adminPassword: string;
  booklet?: BookletSettings;
}

export type StudentStatus = 'ACTIVE' | 'GRADUATED' | 'LEFT';

export interface ClassHistoryEntry {
  schoolYear: string;
  clsLvl: string;
  className: string;
  classNo: number;
}

export interface Student {
  id: string;
  permanentId?: string; // 永久學籍編號（跨六年不變，如 S2025001）
  status?: StudentStatus; // 預設 ACTIVE；小六畢業後為 GRADUATED
  graduationYear?: string; // 畢業學年（例：2025-2026）
  classHistory?: ClassHistoryEntry[]; // 歷年就讀班別軌跡
  clsLvl: string; // P1 - P6
  className: string; // 3A, 4B, 6E
  classNo: number;
  cname: string;
  ename: string;
  sex: 'M' | 'F';
  dob: string;
  house: string;
  grade: string; // A, B, C, D
  athleteNo: string; // 運動員編號 e.g. 6A01
  password: string;
  webAllow: boolean;
}

export interface SportEvent {
  code: string;
  name: string;
  grade: string; // A, B, C, D, O, X
  type: EventType;
  sex: Sex;
  round: EventRound;
  linkedFinalCode?: string;
  isRelay: boolean;
  isInvitation?: boolean;
  setLane: boolean;
  classScore: boolean;
  houseScore: boolean;
  selfScore: boolean;
  doublePoints: boolean;
  record: string;
  recordHolder: string;
  recordHouseOrClass: string;
  recordYear: string;
  standard: string;
  webAllow: boolean;
}

export interface EntryRecord {
  id: string;
  studentId: string;
  eventCode: string;
  teamLabel?: string;
}

export interface ProgrammeItem {
  id: string;
  eventNum: number;
  time: string;
  day: 'HEAT_DAY' | 'FINAL_DAY';
  eventCode: string;
  isFinal: boolean;
  totalHeats: number;
  partBonus: boolean;
  stdBonus: boolean;
  recBonus: boolean;
  bonusMultiplier: number;
}

export interface RelayRunner {
  studentId?: string;
  cname: string;
  className: string;
  classNo?: number;
}

export interface LaneResult {
  id: string;
  eventCode: string;
  heatNum: number;
  laneNo: number;
  studentId?: string;
  teamLabel?: string;
  runners?: RelayRunner[]; // 接力賽該班 4 名跑手名單
  className: string;
  classNo?: number;
  cname: string;
  ename: string;
  athleteNo: string;
  sex: Sex;
  house: string;
  grade: string;
  attempts?: string[]; // 田賽三次試跳/試擲
  record: string;
  status: ResultStatus;
  checkedIn?: boolean; // 檢錄處點名：已報到
  heatPos?: number;
  finalPos?: number;
  isNewRecord?: boolean;
  isEqualRecord?: boolean;
  isStandard?: boolean;
  posScore: number;
  recScore: number;
  stdScore: number;
  partScore: number;
  absScore: number;
  totalScore: number;
  remarks: string;
  locked: boolean;
  heatDone?: boolean; // 該組（Heat）是否已點擊「完成記錄」
  updatedBy?: string; // 最後錄入／修改的老師姓名
  updatedAt?: string; // 最後錄入／修改時間 (ISO)
}

export type ResultRole =
  | 'COMMAND'
  | 'OBSERVER'
  | 'AWARDS'
  | 'RAINY_PRINCE'
  | 'TRACK_START'
  | 'TRACK_AUTO_TIMING'
  | 'TRACK_FINISH'
  | 'LONG_JUMP_M'
  | 'LONG_JUMP_F'
  | 'THROW_M'
  | 'THROW_F';

export interface AutoTimingEntry {
  id: string;
  timeSec: number; // 秒數（精確至 0.01s）
  timeFormatted: string; // 例如 "12.34" 或 "01:04.37"
  estimatedLane?: number; // 1..8（畫面上方第 1 線，下方第 8 線）
  source: 'AUTO' | 'MANUAL_TAP' | 'VIDEO_PICK';
  skipped?: boolean; // 終點名次組可略過誤觸時間
}

export interface AutoTimingHeatRecord {
  key: string; // `${eventCode}__H${heatNum}`
  eventCode: string;
  heatNum: number;
  entries: AutoTimingEntry[]; // 依時間快至慢排序
  disableLaneWarning?: boolean; // iPad 端高度不足時可關閉線道位置檢查
  updatedAt: string;
  updatedBy: string;
}

export type RainyDecisionMode = 'FINAL' | 'TIMED_FINAL';

export interface RainyEventDecision {
  eventCode: string;
  mode: RainyDecisionMode;
  decidedAt: string;
  decidedBy: string;
}

export interface RainyPlanState {
  active: boolean;
  decisions: Record<string, RainyEventDecision>; // keyed by heat eventCode
}

export interface HandledAnnouncementRecord {
  handledAt: string;
  handledBy: string;
}

export interface AwardedItemRecord {
  awardedAt: string;
  awardedBy: string;
}

export interface StationPresence {
  sessionId: string;
  name: string;
  role: ResultRole;
  eventCode?: string;
  device?: 'mobile' | 'desktop';
  updatedAt: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  teacher: string;
  action: 'RESULT_EDIT' | 'STATUS_CHANGE' | 'MARSHALLING' | 'LOCK' | 'UNLOCK' | 'OTHER';
  eventCode: string;
  eventName: string;
  targetLabel: string; // 例如：6E(13) 李明澤
  detail: string; // 例如：成績 "" → "13.45"
}

export interface BrokenRecordLog {
  id: string;
  eventCode: string;
  eventName: string;
  grade: string;
  sex: Sex;
  oldRecord: string;
  oldHolder: string;
  newRecord: string;
  newHolder: string;
  className: string;
  house: string;
  year: string;
  brokenAt: string;
}

export interface ServiceTeam {
  code: string;
  name: string;
  classScore: boolean;
  houseScore: boolean;
  bonusScore: number;
  memberIds: string[];
}

export interface HistoricalStudentResult {
  id: string;
  schoolYear: string;
  meetTitle: string;
  permanentId: string;
  studentId: string;
  cname: string;
  ename: string;
  clsLvl: string;
  className: string;
  grade: string;
  sex: Sex;
  eventCode: string;
  eventName: string;
  eventType: EventType;
  isRelay: boolean;
  record: string;
  finalPos?: number;
  totalScore: number;
  isNewRecord?: boolean;
  isStandard?: boolean;
  remarks: string;
}

export interface YearlyArchive {
  schoolYear: string;
  meetTitle: string;
  archivedAt: string;
  totalStudents: number;
  totalParticipants: number;
  championClass?: string;
  championScore?: number;
  studentRecords: HistoricalStudentResult[];
  brokenRecords: BrokenRecordLog[];
}

export interface SportsDatabase {
  version: number;
  updatedAt: string;
  config: SchoolConfig;
  students: Student[];
  events: SportEvent[];
  entries: EntryRecord[];
  programme: ProgrammeItem[];
  laneResults: LaneResult[];
  brokenRecords: BrokenRecordLog[];
  serviceTeams: ServiceTeam[];
  archives?: YearlyArchive[]; // 歷屆運動會永久封存檔案
  auditLogs?: AuditLogEntry[]; // 成績錄入與修改審計日誌（保留最近 1000 筆）
  handledAnnouncements?: Record<string, HandledAnnouncementRecord>; // 司令台已處理公佈消息
  awardedItems?: Record<string, AwardedItemRecord>; // 頒獎組已頒獎記錄（獨立於司令台）
  rainyPlan?: RainyPlanState; // 雨天小王子計時方案介入狀態
  autoTiming?: Record<string, AutoTimingHeatRecord>; // iPad 徑項自動計時各組數據
}
