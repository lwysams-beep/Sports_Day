import type {
  EntryRecord,
  HouseDefinition,
  LaneResult,
  ProgrammeItem,
  ResultStatus,
  Sex,
  SportEvent,
  Student,
} from '../types.ts';

/**
 * 瀏覽器端原生解析 Visual FoxPro DBF（支援 Big5 香港繁體中文）、SYSTEM.MEM 與 WebSAMS CSV 檔案
 * 零外部依賴，免上傳伺服器即可在 Vercel / Firebase 純前端模式直接一鍵匯入舊 CAPS 資料夾。
 */

type RawRow = Record<string, unknown>;

function decodeAscii(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 0) break;
    out += String.fromCharCode(bytes[i]);
  }
  return out;
}

export function parseDbfBytes(
  input: ArrayBuffer | Uint8Array,
  encoding = 'big5'
): { fields: string[]; rows: RawRow[] } {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (buf.length < 32) {
    throw new Error('無效的 DBF 檔案（檔案過短）');
  }
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const numRecords = view.getUint32(4, true);
  const headerLen = view.getUint16(8, true);
  const recordLen = view.getUint16(10, true);
  const decoder = new TextDecoder(encoding, { fatal: false });

  const fields: Array<{ name: string; type: string; len: number }> = [];
  let offset = 32;
  while (offset < headerLen && buf[offset] !== 0x0d) {
    const name = decodeAscii(buf.subarray(offset, offset + 11)).trim().toUpperCase();
    const type = String.fromCharCode(buf[offset + 11]);
    const len = buf[offset + 16];
    fields.push({ name, type, len });
    offset += 32;
  }

  const rows: RawRow[] = [];
  let pos = headerLen;
  for (let i = 0; i < numRecords; i++) {
    if (pos + recordLen > buf.length) break;
    const isDeleted = buf[pos] === 0x2a;
    if (!isDeleted) {
      let fpos = pos + 1;
      const row: RawRow = {};
      for (const f of fields) {
        const raw = buf.subarray(fpos, fpos + f.len);
        const text = decoder.decode(raw).replace(/\0/g, '').trim();
        if (f.type === 'L') {
          row[f.name] = text === 'T' || text === 't' || text === 'Y' || text === 'y';
        } else if (f.type === 'N' || f.type === 'F') {
          row[f.name] = text === '' ? '' : Number.isNaN(Number(text)) ? text : Number(text);
        } else {
          row[f.name] = text;
        }
        fpos += f.len;
      }
      rows.push(row);
    }
    pos += recordLen;
  }
  return { fields: fields.map((f) => f.name), rows };
}

export function parseCsvBytes(input: ArrayBuffer | Uint8Array): {
  headers: string[];
  rows: RawRow[];
} {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  let text = '';
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    text = new TextDecoder('utf-8').decode(buf.subarray(3));
  } else {
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    } catch {
      text = new TextDecoder('big5', { fatal: false }).decode(buf);
    }
  }

  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .filter((l) => l.trim().length > 0);

  if (lines.length < 2) return { headers: [], rows: [] };

  const parseLine = (line: string): string[] => {
    const out: string[] = [];
    let cur = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (inQuotes) {
        if (ch === '"' && line[i + 1] === '"') {
          cur += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          cur += ch;
        }
      } else if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    out.push(cur.trim());
    return out;
  };

  const headers = parseLine(lines[0]).map((h) => h.trim().toUpperCase());
  const rows: RawRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseLine(lines[i]);
    if (cols.every((c) => c === '')) continue;
    const obj: RawRow = {};
    headers.forEach((h, idx) => {
      obj[h] = cols[idx] ?? '';
    });
    rows.push(obj);
  }
  return { headers, rows };
}

export function mapRowsToStudents(rows: RawRow[]): Student[] {
  const out: Student[] = [];
  rows.forEach((r, idx) => {
    const clsLvl = String(r.CLS_LVL || r.CLASSLVL || r.LEVEL || '').trim().toUpperCase();
    const className = String(r.CLASS || r.CLS_NAME || r.CLASSCODE || '').trim().toUpperCase();
    const classNo = Number(r.NO ?? r.CLASS_NO ?? r.CLASSNO ?? idx + 1) || idx + 1;
    const cname = String(r.CNAME || r.CH_NAME || r.CHNAME || r['中文姓名'] || '').trim();
    const ename = String(r.ENAME || r.EN_NAME || r.ENNAME || r['英文姓名'] || '').trim();
    if (!className && !cname && !ename) return;

    let dob = String(r.DOB || r['出生日期'] || '').trim();
    if (/^\d{8}$/.test(dob)) {
      dob = `${dob.slice(0, 4)}-${dob.slice(4, 6)}-${dob.slice(6, 8)}`;
    }
    const rawSex = String(r.SEX || r['性別'] || 'M').trim().toUpperCase();
    const sex: 'M' | 'F' = rawSex === 'F' || rawSex === '女' ? 'F' : 'M';
    const house = String(r.HOUSE || r.SCHHOUSE || r['社別'] || '').trim().toUpperCase();
    let grade = String(r.GRADE || r['組別'] || '').trim().toUpperCase();
    if (!grade) {
      if (clsLvl === 'P6' || className.startsWith('6')) grade = 'A';
      else if (clsLvl === 'P5' || className.startsWith('5')) grade = 'B';
      else if (clsLvl === 'P4' || className.startsWith('4')) grade = 'C';
      else grade = 'D';
    }
    let athleteNo = String(r.IDNO || r['運動員編號'] || '').trim();
    if (!athleteNo || athleteNo === 'NO-ID') {
      athleteNo = `${className}${String(classNo).padStart(2, '0')}`;
    }
    const password = String(r.HKID || r.PASSWORD || athleteNo).trim().toLowerCase();

    out.push({
      id: `stu_${className}_${classNo}_${idx}`,
      clsLvl: clsLvl || (className.match(/^\d/) ? `P${className[0]}` : ''),
      className,
      classNo,
      cname: cname || ename,
      ename,
      sex,
      dob,
      house,
      grade,
      athleteNo,
      password,
      webAllow: r.WEBALLOW !== false,
    });
  });
  return out;
}

export function mapRowsToEvents(rows: RawRow[]): SportEvent[] {
  const codes = new Set(rows.map((r) => String(r.EVENT_CODE || '').trim()));
  const out: SportEvent[] = [];
  for (const r of rows) {
    const code = String(r.EVENT_CODE || '').trim();
    if (!code) continue;
    const name = String(r.EVENT_NAME || code).trim();
    const isHeat = code.includes('(初)') || name.includes('初賽');
    const isFinal = code.includes('(決)') || name.includes('決賽');
    const isRelay = /4x1|接力|relay/i.test(code) || /4x1|接力|relay/i.test(name);
    const isInvitation = /親子|舊生|邀請|家長|教師|staff/i.test(code + name);
    const linkedFinalCode = isHeat ? code.replace('(初)', '(決)') : undefined;
    const rawSex = String(r.EVENT_SEX || '').trim().toUpperCase();
    const sex: Sex = rawSex === 'M' || rawSex === 'F' || rawSex === 'X' ? rawSex : 'X';

    out.push({
      code,
      name,
      grade: String(r.GRADE || 'O').trim().toUpperCase(),
      type: String(r.TRACKFIELD || 'T').trim().toUpperCase() === 'F' ? 'F' : 'T',
      sex,
      round: isHeat ? 'HEAT' : isFinal ? 'FINAL' : 'DIRECT_FINAL',
      linkedFinalCode: linkedFinalCode && codes.has(linkedFinalCode) ? linkedFinalCode : undefined,
      isRelay,
      isInvitation,
      setLane: Boolean(r.SETLANE),
      classScore: Boolean(r.CLASSSCORE),
      houseScore: Boolean(r.HOUSESCORE),
      selfScore: Boolean(r.SELFSCORE),
      doublePoints: Boolean(r.FNLDBLPTS) || isRelay,
      record: String(r.RECORD || '').trim(),
      recordHolder: String(r.HOLDER || '').trim(),
      recordHouseOrClass: String(r.HOUSE || '').trim(),
      recordYear: String(r.R_YEAR || '').trim(),
      standard: String(r.STANDARD || '').trim(),
      webAllow: Boolean(r.WEBALLOW),
    });
  }
  return out;
}

export function parseSystemMemBytes(input: ArrayBuffer | Uint8Array): {
  schoolName: string;
  meetTitle: string;
} {
  const buf = input instanceof Uint8Array ? input : new Uint8Array(input);
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const decoder = new TextDecoder('big5', { fatal: false });
  const vars: Record<string, unknown> = {};
  let pos = 0;
  try {
    while (pos < buf.length - 1 && buf[pos] !== 0x1a) {
      if (pos + 32 > buf.length) break;
      const shortName = decodeAscii(buf.subarray(pos, pos + 11));
      const type = String.fromCharCode(buf[pos + 11]);
      const len = buf[pos + 16];
      pos += 32;
      let name = shortName;
      if (type === type.toLowerCase()) {
        if (pos + 2 > buf.length) break;
        const nlen = view.getUint16(pos, true);
        pos += 2;
        if (pos + nlen > buf.length) break;
        name = decodeAscii(buf.subarray(pos, pos + nlen));
        pos += nlen;
      }
      const T = type.toUpperCase();
      if (T === 'C') {
        if (pos + len > buf.length) break;
        vars[name] = decoder.decode(buf.subarray(pos, pos + len)).replace(/\0+$/, '').trim();
        pos += len;
      } else if (T === 'N' || T === 'D') {
        if (pos + 8 > buf.length) break;
        vars[name] = view.getFloat64(pos, true);
        pos += 8;
      } else if (T === 'L') {
        if (pos + 1 > buf.length) break;
        vars[name] = buf[pos] !== 0;
        pos += 1;
      } else {
        break;
      }
    }
  } catch {
    // 忽略尾部陣列或非標準項目，保留已解析之校名與標題
  }
  return {
    schoolName: String(vars.SYS_SCHOOL || ''),
    meetTitle: String(vars.SYS_TITLE || ''),
  };
}

export function mapRowsToLaneConfig(rows: RawRow[]): {
  laneOrder: number[];
  positionScores: number[];
} {
  const sorted = [...rows].sort((a, b) => Number(a.LANEPOS || 0) - Number(b.LANEPOS || 0));
  const laneOrder = sorted.map((r) => Number(r.LANEORDER || r.LANEPOS || 1)).filter((n) => n > 0);
  const positionScores = sorted.map((r) => Number(r.POS_SCORES ?? 0));
  return { laneOrder, positionScores };
}

export function mapRowsToHouses(rows: RawRow[]): HouseDefinition[] {
  const palette = ['#ef4444', '#eab308', '#3b82f6', '#22c55e', '#a855f7', '#f97316'];
  const out: HouseDefinition[] = [];
  rows.forEach((r, i) => {
    const code = String(r.HOUSE_CODE || '').trim().toUpperCase();
    const name = String(r.HOUSE_NAME || code).trim();
    if (!code) return;
    out.push({ code, name, color: palette[i % palette.length] });
  });
  return out;
}

export function mapRowsToProgramme(rows: RawRow[]): ProgrammeItem[] {
  const out: ProgrammeItem[] = [];
  rows.forEach((r, idx) => {
    const eventCode = String(r.EVENT_CODE || '').trim();
    if (!eventCode) return;
    out.push({
      id: `prg_caps_${idx + 1}`,
      eventNum: Number(r.EVENT_NUM) || idx + 1,
      time: String(r.EVENT_TIME || '09:00').trim() || '09:00',
      day: 'HEAT_DAY',
      eventCode,
      isFinal: Boolean(r.ISFINAL),
      totalHeats: Number(r.TOTHEATS) || 1,
      partBonus: Boolean(r.PARTBONUS),
      stdBonus: Boolean(r.STDBONUS),
      recBonus: Boolean(r.RECBONUS),
      bonusMultiplier: Number(r.BONUSX) || 1,
    });
  });
  return out;
}

export function mapRowsToLaneResults(
  rows: RawRow[],
  events: SportEvent[] = [],
  students: Student[] = [],
  laneOrder: number[] = [3, 4, 5, 6, 7, 2, 1, 8]
): LaneResult[] {
  const eventMap = new Map(events.map((e) => [e.code, e]));
  const stuLookup = new Map(students.map((s) => [`${s.className}_${s.classNo}`, s]));

  const individualResults: LaneResult[] = [];
  const relayGroups = new Map<
    string,
    {
      eventCode: string;
      heatNum: number;
      className: string;
      grade: string;
      sex: string;
      house: string;
      leadStudent?: Student;
      runners: Array<{
        order: number;
        studentId?: string;
        cname: string;
        className: string;
        classNo?: number;
      }>;
      record: string;
      remarks: string;
    }
  >();

  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const eventCode = String(r.EVENT_CODE || '').trim();
    if (!eventCode) continue;

    const className = String(r.CLASS || '').trim().toUpperCase();
    const classNo = r.NO !== '' && r.NO !== undefined ? Number(r.NO) : undefined;
    const cname = String(r.CNAME || '').trim();
    const ename = String(r.ENAME || '').trim();
    if (!cname && !className) continue;

    const ev = eventMap.get(eventCode);
    const isRelay = ev ? ev.isRelay : /4x1|接力|relay/i.test(eventCode);
    const isField = ev ? ev.type === 'F' : /跳|擲|推|拋/i.test(eventCode);
    const stu = className && classNo ? stuLookup.get(`${className}_${classNo}`) : undefined;
    const heatNum = Number(r.HEAT_NUM) || 1;
    const laneNo = Number(r.LANE_NO) || 1;

    if (isRelay) {
      const groupKey = `${eventCode}__H${heatNum}__${className}`;
      if (!relayGroups.has(groupKey)) {
        relayGroups.set(groupKey, {
          eventCode,
          heatNum,
          className,
          grade: String(r.GRADE || ev?.grade || '').trim().toUpperCase(),
          sex: String(r.SEX || ev?.sex || 'X').trim().toUpperCase(),
          house: String(r.HOUSE || stu?.house || '').trim(),
          leadStudent: stu,
          runners: [],
          record: String(r.RECORD || '').trim(),
          remarks: String(r.REMARKS || '').trim(),
        });
      }
      const grp = relayGroups.get(groupKey)!;
      grp.runners.push({
        order: laneNo,
        studentId: stu?.id,
        cname,
        className,
        classNo,
      });
      continue;
    }

    const record = String(r.RECORD || '').trim();
    const remarks = String(r.REMARKS || '').trim();
    const status: ResultStatus = /ABS/i.test(remarks)
      ? 'ABS'
      : /DQ/i.test(remarks)
        ? 'DQ'
        : /DNF/i.test(remarks)
          ? 'DNF'
          : record
            ? 'OK'
            : '';

    const rawSex = String(r.SEX || '').trim().toUpperCase();
    const sex: Sex =
      rawSex === 'M' || rawSex === 'F' || rawSex === 'X'
        ? rawSex
        : stu?.sex || ev?.sex || 'X';

    individualResults.push({
      id: `caps_lane_${eventCode}_H${heatNum}_L${laneNo}_${i}`,
      eventCode,
      heatNum,
      laneNo,
      studentId: stu?.id,
      className,
      classNo,
      cname,
      ename,
      athleteNo:
        String(r.IDNO || '').trim() && String(r.IDNO).trim() !== 'NO-ID'
          ? String(r.IDNO).trim()
          : stu?.athleteNo ||
            (className && classNo ? `${className}${String(classNo).padStart(2, '0')}` : ''),
      sex,
      house: String(r.HOUSE || stu?.house || '').trim(),
      grade: String(r.GRADE || stu?.grade || ev?.grade || '').trim().toUpperCase(),
      attempts: isField ? ['', '', ''] : undefined,
      record,
      status,
      heatPos: r.POSITION ? Number(r.POSITION) || undefined : undefined,
      finalPos: r.FINALPOS ? Number(r.FINALPOS) || undefined : undefined,
      posScore: Number(r.POS_SCORES) || 0,
      recScore: Number(r.REC_SCORES) || 0,
      stdScore: 0,
      partScore: 0,
      absScore: Number(r.ABS_SCORES) || 0,
      totalScore: Number(r.TOT_SCORES) || 0,
      remarks,
      locked: Boolean(r.LOCK),
    });
  }

  const relayResults: LaneResult[] = [];
  for (const grp of relayGroups.values()) {
    const assignedLane = laneOrder[grp.heatNum - 1] ?? grp.heatNum + 2;
    const sortedRunners = [...grp.runners]
      .sort((a, b) => a.order - b.order)
      .map(({ studentId, cname, className, classNo }) => ({
        studentId,
        cname,
        className,
        classNo,
      }));
    const sex: Sex = grp.sex === 'M' || grp.sex === 'F' || grp.sex === 'X' ? grp.sex : 'X';

    relayResults.push({
      id: `caps_relay_${grp.eventCode}_L${assignedLane}_${grp.className}`,
      eventCode: grp.eventCode,
      heatNum: 1,
      laneNo: assignedLane,
      studentId: grp.leadStudent?.id,
      teamLabel: `${grp.className}班代表隊`,
      runners: sortedRunners,
      className: grp.className,
      classNo: grp.leadStudent?.classNo,
      cname: `${grp.className}班代表隊`,
      ename: '',
      athleteNo: '',
      sex,
      house: grp.house,
      grade: grp.grade,
      record: grp.record,
      status: grp.record ? 'OK' : '',
      posScore: 0,
      recScore: 0,
      stdScore: 0,
      partScore: 0,
      absScore: 0,
      totalScore: 0,
      remarks: grp.remarks,
      locked: false,
    });
  }

  return [...individualResults, ...relayResults].sort(
    (a, b) => a.eventCode.localeCompare(b.eventCode) || a.heatNum - b.heatNum || a.laneNo - b.laneNo
  );
}

export function mapRowsToCapsEntries(rows: RawRow[], students: Student[]): EntryRecord[] {
  const stuLookup = new Map(students.map((s) => [`${s.className}_${s.classNo}`, s]));
  const entries: EntryRecord[] = [];
  for (const r of rows) {
    const className = String(r.CLASS || '').trim().toUpperCase();
    const classNo = Number(r.NO);
    const stu = stuLookup.get(`${className}_${classNo}`);
    if (!stu) continue;
    for (let i = 1; i <= 8; i++) {
      const code = String(r[`ENTRY_${i}`] || '').trim();
      if (code) {
        entries.push({
          id: `ent_caps_${entries.length + 1}`,
          studentId: stu.id,
          eventCode: code,
        });
      }
    }
  }
  return entries;
}
