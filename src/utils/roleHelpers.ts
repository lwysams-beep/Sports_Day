import type { EventType, LaneResult, ResultRole, SportEvent } from '../types.ts';

export const ADMIN_EMAILS = [
  'ckysams@bcklas.edu.hk',
  'lwysams@bcklas.edu.hk',
  'admin@bcklas.edu.hk',
] as const;

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const normalized = email.trim().toLowerCase();
  return (ADMIN_EMAILS as readonly string[]).includes(normalized);
}

export interface RoleMeta {
  id: ResultRole;
  label: string;
  shortLabel: string;
  desc: string;
  category: 'overview' | 'track' | 'field';
  needsRollCallBeforeEntry: boolean;
}

export const RESULT_ROLES: RoleMeta[] = [
  {
    id: 'COMMAND',
    label: '司令台',
    shortLabel: '司令台',
    desc: '檢視全場所有數據、完成度總覽，以及成績／決賽名單公佈消息（可標記已處理）',
    category: 'overview',
    needsRollCallBeforeEntry: false,
  },
  {
    id: 'OBSERVER',
    label: '觀測員',
    shortLabel: '觀測員',
    desc: '檢視全場資料並監察各崗位賽程進度，即時找出落後崗位以便抽調人手支援',
    category: 'overview',
    needsRollCallBeforeEntry: false,
  },
  {
    id: 'AWARDS',
    label: '頒獎',
    shortLabel: '頒獎',
    desc: '接收司令台已公佈之單項得獎名單及班際／全場總冠軍，標記「已頒獎」與追蹤完成度',
    category: 'overview',
    needsRollCallBeforeEntry: false,
  },
  {
    id: 'TRACK_START',
    label: '徑項 (起點)',
    shortLabel: '徑項起點',
    desc: '只負責徑賽及接力點名報到，並即時檢視終點是否已錄入該組（Heat）',
    category: 'track',
    needsRollCallBeforeEntry: false,
  },
  {
    id: 'TRACK_FINISH',
    label: '徑項 (終點)',
    shortLabel: '徑項終點',
    desc: '錄入徑賽及接力時間成績；起點標記缺席者自動灰階（手動補錄會彈出警告）',
    category: 'track',
    needsRollCallBeforeEntry: false,
  },
  {
    id: 'LONG_JUMP_M',
    label: '跳遠 (男子)',
    shortLabel: '男子跳遠',
    desc: '男子跳遠項目：先點名（缺席灰階可改出席），再錄入 3 次試跳成績',
    category: 'field',
    needsRollCallBeforeEntry: true,
  },
  {
    id: 'LONG_JUMP_F',
    label: '跳遠 (女子)',
    shortLabel: '女子跳遠',
    desc: '女子跳遠項目：先點名（缺席灰階可改出席），再錄入 3 次試跳成績',
    category: 'field',
    needsRollCallBeforeEntry: true,
  },
  {
    id: 'THROW_M',
    label: '擲項 (男子)',
    shortLabel: '男子擲項',
    desc: '男子木球／壘球等擲項：先點名（缺席灰階可改出席），再錄入 3 次試擲成績',
    category: 'field',
    needsRollCallBeforeEntry: true,
  },
  {
    id: 'THROW_F',
    label: '擲項 (女子)',
    shortLabel: '女子擲項',
    desc: '女子木球／壘球等擲項：先點名（缺席灰階可改出席），再錄入 3 次試擲成績',
    category: 'field',
    needsRollCallBeforeEntry: true,
  },
];

export function getRoleMeta(role: ResultRole): RoleMeta {
  return RESULT_ROLES.find((r) => r.id === role) || RESULT_ROLES[0];
}

export function isLongJumpEvent(ev: SportEvent): boolean {
  return ev.type === 'F' && /跳|jump/i.test(`${ev.name} ${ev.code}`);
}

export function isThrowEvent(ev: SportEvent): boolean {
  return ev.type === 'F' && !isLongJumpEvent(ev);
}

/**
 * 判斷比賽項目是否屬於指定崗位角色
 */
export function eventMatchesRole(ev: SportEvent, role: ResultRole): boolean {
  switch (role) {
    case 'COMMAND':
    case 'OBSERVER':
    case 'AWARDS':
      return true;
    case 'TRACK_START':
    case 'TRACK_FINISH':
      return ev.type === 'T'; // 包含所有徑賽及接力賽
    case 'LONG_JUMP_M':
      return isLongJumpEvent(ev) && ev.sex === 'M';
    case 'LONG_JUMP_F':
      return isLongJumpEvent(ev) && ev.sex === 'F';
    case 'THROW_M':
      return isThrowEvent(ev) && ev.sex === 'M';
    case 'THROW_F':
      return isThrowEvent(ev) && ev.sex === 'F';
    default:
      return true;
  }
}

/**
 * 取消極速拆位，改用正常小數點格式：
 * - 若老師輸入整數如 "12"，自動補兩位小數成 "12.00"
 * - 若老師輸入一位小數如 "12.5"，自動補成 "12.50"
 * - 若已含冒號（如 "01:04.37"）或 "X" / "-" 則保留原樣
 */
export function formatScoreOnCommit(raw: string, type: EventType): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^[xX\-]$/.test(s)) return s.toUpperCase();
  if (s.includes(':')) return s;

  const cleaned = s.replace(/[ms]$/i, '');
  if (/^\d+(\.\d+)?$/.test(cleaned)) {
    const num = Number(cleaned);
    if (!Number.isNaN(num) && num > 0) {
      return type === 'F' ? `${num.toFixed(2)}m` : num.toFixed(2);
    }
  }
  return s;
}

/**
 * 依規則回傳成績輸入方格的底色與黑字樣式：
 * - 犯規 (DQ)：紅色底 + 黑字
 * - 破紀錄：金黃色底 + 黑字
 * - 已輸入有效成績：淺綠色底 + 黑字
 * - 空白：白底 + 黑字
 */
export function getScoreCellColorClass(row: Pick<LaneResult, 'status' | 'record' | 'isNewRecord'>): string {
  if (row.status === 'DQ') {
    return 'bg-red-300 border-red-500 text-black font-bold';
  }
  if (row.isNewRecord && row.status === 'OK') {
    return 'bg-amber-300 border-amber-500 text-black font-bold';
  }
  if (row.status === 'OK' && row.record && row.record.trim() !== '') {
    return 'bg-emerald-200 border-emerald-500 text-black font-bold';
  }
  return 'bg-white border-slate-300 text-black';
}

/**
 * 田賽單一試跳／試擲格子的底色（全部黑字）：
 * - 只針對該單一試跳格判斷：若該格為犯規 (X / DQ)，只將該格顯示為紅色，不影響其他兩格！
 */
export function getAttemptCellColorClass(
  attemptVal: string | undefined,
  row: Pick<LaneResult, 'status' | 'isNewRecord' | 'record'>
): string {
  const v = (attemptVal || '').trim();
  if (!v) return 'bg-white border-slate-300 text-black';
  if (v.toUpperCase() === 'X' || v.toUpperCase() === 'DQ') {
    return 'bg-red-300 border-red-500 text-black font-bold';
  }
  if (row.isNewRecord && row.record && v === row.record) {
    return 'bg-amber-300 border-amber-500 text-black font-bold';
  }
  return 'bg-emerald-200 border-emerald-500 text-black font-bold';
}

/**
 * 判斷一組（Heat）是否已經進行過點名（任一學生已勾選報到或標記缺席／已有成績）
 */
export function isHeatRollCallDone(heatRows: LaneResult[]): boolean {
  if (heatRows.length === 0) return true;
  return heatRows.some(
    (r) => Boolean(r.checkedIn) || r.status === 'ABS' || r.status === 'DNS' || r.status === 'OK'
  );
}

/**
 * 判斷一組（Heat）終點是否已錄入成績
 */
export function getHeatFinishStatus(heatRows: LaneResult[]): {
  recorded: number;
  expected: number;
  allRecorded: boolean;
  anyRecorded: boolean;
} {
  const expected = heatRows.filter((r) => r.status !== 'ABS' && r.status !== 'DNS').length;
  const recorded = heatRows.filter(
    (r) => r.status === 'OK' || r.status === 'DQ' || r.status === 'DNF'
  ).length;
  return {
    recorded,
    expected,
    anyRecorded: recorded > 0,
    allRecorded: expected > 0 ? recorded >= expected : heatRows.length > 0,
  };
}
