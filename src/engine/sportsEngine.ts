import type {
  BrokenRecordLog,
  EntryRecord,
  EventType,
  HistoricalStudentResult,
  LaneResult,
  SchoolConfig,
  SportEvent,
  SportsDatabase,
  Student,
  YearlyArchive,
} from '../types.ts';

/**
 * 解析比賽成績字串為可比較的數值：
 * - 徑賽 (T)：轉換為秒數（越小越快），支援 "14.25"、"01:04.37"、"1'04\"37"
 * - 田賽 (F)：轉換為米數（越大越遠/越高），支援 "3.52m"、"3.52"、"26.07"
 */
export function parsePerformance(raw: string | undefined | null, type: EventType): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\s+/g, '');
  if (!cleaned) return null;

  if (type === 'T') {
    // 支援 mm:ss.xx 或 hh:mm:ss.xx
    if (cleaned.includes(':')) {
      const parts = cleaned.split(':').map((p) => Number(p));
      if (parts.some((n) => Number.isNaN(n))) return null;
      if (parts.length === 2) return parts[0] * 60 + parts[1];
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      return null;
    }
    // 支援 1'04.37 或 1'04"37
    const quoteMatch = cleaned.match(/^(\d+)'(\d+(?:\.\d+)?)(?:"(\d+))?$/);
    if (quoteMatch) {
      const min = Number(quoteMatch[1]);
      const sec = Number(quoteMatch[2]);
      const cs = quoteMatch[3] ? Number(`0.${quoteMatch[3]}`) : 0;
      return min * 60 + sec + cs;
    }
    const val = Number(cleaned.replace(/s$/i, ''));
    return Number.isNaN(val) || val <= 0 ? null : val;
  } else {
    // 田賽：去除單位 m / cm
    if (/cm$/i.test(cleaned)) {
      const val = Number(cleaned.replace(/cm$/i, ''));
      return Number.isNaN(val) || val <= 0 ? null : val / 100;
    }
    const val = Number(cleaned.replace(/m$/i, ''));
    return Number.isNaN(val) || val <= 0 ? null : val;
  }
}

/**
 * 比較兩個成績：若 a 優於 b 返回負數（用於 Array.sort 由最佳排至最差）
 */
export function comparePerformance(a: number, b: number, type: EventType): number {
  return type === 'T' ? a - b : b - a;
}

/**
 * 判斷是否破紀錄、平紀錄或達標
 */
export function evaluateRecordStatus(
  perfRaw: string,
  event: SportEvent
): { isNewRecord: boolean; isEqualRecord: boolean; isStandard: boolean } {
  const perf = parsePerformance(perfRaw, event.type);
  if (perf === null) {
    return { isNewRecord: false, isEqualRecord: false, isStandard: false };
  }

  let isNewRecord = false;
  let isEqualRecord = false;
  let isStandard = false;

  const existingRec = parsePerformance(event.record, event.type);
  if (existingRec !== null) {
    const diff = comparePerformance(perf, existingRec, event.type);
    if (diff < -1e-6) {
      isNewRecord = true;
    } else if (Math.abs(diff) <= 1e-6) {
      isEqualRecord = true;
    }
  }

  const std = parsePerformance(event.standard, event.type);
  if (std !== null) {
    const diff = comparePerformance(perf, std, event.type);
    if (diff <= 1e-6) {
      isStandard = true;
    }
  }

  return { isNewRecord, isEqualRecord, isStandard };
}

/**
 * 田賽三次試跳/試擲自動取最佳成績
 */
export function getBestFieldAttempt(attempts: string[] | undefined): string {
  if (!attempts || attempts.length === 0) return '';
  let bestVal: number | null = null;
  let bestStr = '';
  for (const a of attempts) {
    const v = parsePerformance(a, 'F');
    if (v !== null && (bestVal === null || v > bestVal)) {
      bestVal = v;
      bestStr = `${v.toFixed(2)}m`;
    }
  }
  return bestStr;
}

/**
 * 依系統設定判斷學生組別 (A/B/C/D)
 */
export function determineStudentGrade(student: Pick<Student, 'clsLvl' | 'dob'>, config: SchoolConfig): string {
  if (config.gradeMode === 'classLevel') {
    const lvl = (student.clsLvl || '').toUpperCase().trim();
    const matched = config.gradeDefinitions.find((g) =>
      g.classLevels.some((c) => c.toUpperCase() === lvl)
    );
    if (matched) return matched.code;
  } else if (student.dob) {
    const yearMatch = student.dob.match(/(19|20)\d{2}/);
    if (yearMatch) {
      const y = Number(yearMatch[0]);
      const matched = config.gradeDefinitions.find(
        (g) =>
          g.birthYearStart !== undefined &&
          g.birthYearEnd !== undefined &&
          y >= g.birthYearStart &&
          y <= g.birthYearEnd
      );
      if (matched) return matched.code;
    }
  }
  return 'D';
}

/**
 * 檢查單名學生的報名規則是否合規
 */
export function validateStudentEntries(
  student: Student,
  selectedEventCodes: string[],
  events: SportEvent[],
  config: SchoolConfig
): { valid: boolean; errors: string[] } {
  const errors: string[] = [];
  const eventMap = new Map(events.map((e) => [e.code, e]));
  const chosenEvents = selectedEventCodes
    .map((c) => eventMap.get(c))
    .filter((e): e is SportEvent => Boolean(e));

  // 不計入限額的項目：接力賽與邀請賽
  const individualEvents = chosenEvents.filter((e) => !e.isRelay && !e.isInvitation);

  if (individualEvents.length > config.maxEventsPerStudent) {
    errors.push(`個人項目最多可報 ${config.maxEventsPerStudent} 項（目前已選 ${individualEvents.length} 項）`);
  }

  for (const ev of chosenEvents) {
    if (ev.sex !== 'X' && ev.sex !== student.sex) {
      errors.push(`「${ev.name}」不符性別限制`);
    }
    if (ev.grade !== 'O' && ev.grade !== 'X' && ev.grade !== student.grade) {
      errors.push(`「${ev.name}」屬 ${ev.grade} 組，學生屬 ${student.grade} 組`);
    }
  }

  if (config.enforceTrackFieldRule && individualEvents.length >= 3) {
    const trackCount = individualEvents.filter((e) => e.type === 'T').length;
    const fieldCount = individualEvents.filter((e) => e.type === 'F').length;
    if (trackCount === individualEvents.length || fieldCount === individualEvents.length) {
      errors.push('依大會規則，報滿 3 項須符合「兩田一徑」或「兩徑一田」');
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 為單一項目自動分組編道：
 * - 徑賽（需線道）：依跑道數均勻分組，並盡量將同班 / 同社學生分散至不同組別
 * - 田賽（不需線道）：全部編入第 1 組，依出場次序 1..N 排列
 */
export function generateHeatsForEvent(
  event: SportEvent,
  entries: EntryRecord[],
  students: Student[],
  config: SchoolConfig
): LaneResult[] {
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const eventEntries = entries.filter((e) => e.eventCode === event.code);

  if (eventEntries.length === 0) return [];

  // 接力賽專屬編道：同班隊員歸併為同一隊（1 班佔 1 線道，依 SYSLANE 順序排入線道三、四、五、六、七...）
  if (event.isRelay) {
    const byTeam = new Map<
      string,
      {
        teamKey: string;
        className: string;
        teamLabel: string;
        leadStudent?: Student;
        runners: Array<{ studentId?: string; cname: string; className: string; classNo?: number }>;
      }
    >();

    for (const entry of eventEntries) {
      const stu = studentMap.get(entry.studentId);
      if (!stu && !entry.teamLabel) continue;
      // 班際接力：以「班別」歸併（同班 4 棒佔同一線道）
      // 親子／邀請接力 (isInvitation)：每位報名同學（家庭）各自獨立一隊佔一條線道，不限每班人數
      const cls = stu?.className || '';
      const isFreeRelay = Boolean(event.isInvitation);
      const teamKey = isFreeRelay
        ? entry.teamLabel || (stu ? `${stu.id}` : `FREE_${byTeam.size}`)
        : cls || entry.teamLabel || 'TEAM';
      const displayLabel = isFreeRelay
        ? entry.teamLabel || (stu ? `${stu.cname} (${stu.className})` : '親子隊')
        : cls
          ? `${cls}班代表隊`
          : entry.teamLabel || '代表隊';
      if (!byTeam.has(teamKey)) {
        byTeam.set(teamKey, {
          teamKey,
          className: cls || entry.teamLabel || '',
          teamLabel: displayLabel,
          leadStudent: stu,
          runners: [],
        });
      }
      if (stu) {
        const team = byTeam.get(teamKey)!;
        if (!team.runners.some((r) => r.studentId === stu.id)) {
          team.runners.push({
            studentId: stu.id,
            cname: stu.cname,
            className: stu.className,
            classNo: stu.classNo,
          });
        }
      }
    }

    const teams = [...byTeam.values()].sort((a, b) => a.className.localeCompare(b.className));
    const lanes = Math.max(2, config.numLanes || 8);
    const laneOrder =
      config.laneOrder && config.laneOrder.length >= lanes
        ? config.laneOrder.slice(0, lanes)
        : [3, 4, 5, 6, 7, 2, 1, 8];

    const results: LaneResult[] = [];
    for (let i = 0; i < teams.length; i++) {
      const heatNum = Math.floor(i / lanes) + 1;
      const posInHeat = i % lanes;
      const laneNo = laneOrder[posInHeat] ?? posInHeat + 1;
      const t = teams[i];
      const sortedRunners = [...t.runners].sort((a, b) => (a.classNo || 0) - (b.classNo || 0));
      results.push({
        id: `${event.code}_H${heatNum}_L${laneNo}_${t.className || i}`,
        eventCode: event.code,
        heatNum,
        laneNo,
        studentId: t.leadStudent?.id,
        teamLabel: t.teamLabel,
        runners: sortedRunners,
        className: t.className,
        classNo: t.leadStudent?.classNo,
        cname: t.teamLabel,
        ename: '',
        athleteNo: '',
        sex: event.sex,
        house: t.leadStudent?.house || '',
        grade: t.leadStudent?.grade || event.grade,
        record: '',
        status: '',
        posScore: 0,
        recScore: 0,
        stdScore: 0,
        partScore: 0,
        absScore: 0,
        totalScore: 0,
        remarks: '',
        locked: false,
      });
    }
    return results.sort((a, b) => a.heatNum - b.heatNum || a.laneNo - b.laneNo);
  }

  // 取得每位參賽者資料
  const participants = eventEntries
    .map((entry) => {
      const stu = studentMap.get(entry.studentId);
      if (!stu && !entry.teamLabel) return null;
      return {
        studentId: stu?.id,
        teamLabel: entry.teamLabel || (event.isRelay ? `${stu?.className || ''}班` : undefined),
        className: stu?.className || entry.teamLabel || '',
        classNo: stu?.classNo,
        cname: event.isRelay ? entry.teamLabel || `${stu?.className || ''}班代表隊` : stu?.cname || '',
        ename: event.isRelay ? '' : stu?.ename || '',
        athleteNo: stu?.athleteNo || '',
        sex: (stu?.sex || event.sex) as 'M' | 'F' | 'X',
        house: stu?.house || '',
        grade: stu?.grade || event.grade,
      };
    })
    .filter((p): p is NonNullable<typeof p> => Boolean(p));

  if (!event.setLane || event.type === 'F') {
    // 田賽或無需線道的項目：依班別/號數交錯或順排，單組出場
    const sorted = [...participants].sort((a, b) =>
      a.className.localeCompare(b.className) || (a.classNo || 0) - (b.classNo || 0)
    );
    return sorted.map((p, idx) => ({
      id: `${event.code}_H1_L${idx + 1}_${p.studentId || idx}`,
      eventCode: event.code,
      heatNum: 1,
      laneNo: idx + 1,
      studentId: p.studentId,
      teamLabel: p.teamLabel,
      className: p.className,
      classNo: p.classNo,
      cname: p.cname,
      ename: p.ename,
      athleteNo: p.athleteNo,
      sex: p.sex,
      house: p.house,
      grade: p.grade,
      attempts: event.type === 'F' ? ['', '', ''] : undefined,
      record: '',
      status: '',
      posScore: 0,
      recScore: 0,
      stdScore: 0,
      partScore: 0,
      absScore: 0,
      totalScore: 0,
      remarks: '',
      locked: false,
    }));
  }

  // 徑賽編組編道：依 numLanes 均勻分組，並讓同班同學分散到不同組
  const lanes = Math.max(2, config.numLanes || 8);
  const totalHeats = Math.max(1, Math.ceil(participants.length / lanes));

  // 按班別分群後以 Round-Robin 交錯分配至各組，避免同班擠在同一組
  const byClass = new Map<string, typeof participants>();
  for (const p of participants) {
    const key = p.className || 'OTHER';
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key)!.push(p);
  }

  // 依班人數由多到少排序，交錯塞入 heats
  const classBuckets = [...byClass.values()].sort((a, b) => b.length - a.length);
  const heatBuckets: (typeof participants)[] = Array.from({ length: totalHeats }, () => []);
  let cursor = 0;

  for (const bucket of classBuckets) {
    // 稍微洗牌/依學號排序確保公平
    const ordered = [...bucket].sort((a, b) => (a.classNo || 0) - (b.classNo || 0));
    for (const p of ordered) {
      // 尋找未滿且目前人數最少的組
      let targetHeat = cursor % totalHeats;
      let tries = 0;
      while (heatBuckets[targetHeat].length >= lanes && tries < totalHeats) {
        targetHeat = (targetHeat + 1) % totalHeats;
        tries++;
      }
      heatBuckets[targetHeat].push(p);
      cursor++;
    }
  }

  // 產生每組的線道分配（優先使用中間道或 1..k 順序）
  const results: LaneResult[] = [];
  const laneOrder =
    config.laneOrder && config.laneOrder.length >= lanes
      ? config.laneOrder.slice(0, lanes)
      : Array.from({ length: lanes }, (_, i) => i + 1);

  heatBuckets.forEach((group, hIdx) => {
    const heatNum = hIdx + 1;
    // 取前 group.length 個優先線道並由小到大排列，讓運動員站位對稱居中
    const assignedLanes = laneOrder.slice(0, group.length).sort((a, b) => a - b);
    group.forEach((p, idx) => {
      const laneNo = assignedLanes[idx] ?? idx + 1;
      results.push({
        id: `${event.code}_H${heatNum}_L${laneNo}_${p.studentId || idx}`,
        eventCode: event.code,
        heatNum,
        laneNo,
        studentId: p.studentId,
        teamLabel: p.teamLabel,
        className: p.className,
        classNo: p.classNo,
        cname: p.cname,
        ename: p.ename,
        athleteNo: p.athleteNo,
        sex: p.sex,
        house: p.house,
        grade: p.grade,
        record: '',
        status: '',
        posScore: 0,
        recScore: 0,
        stdScore: 0,
        partScore: 0,
        absScore: 0,
        totalScore: 0,
        remarks: '',
        locked: false,
      });
    });
  });

  return results;
}

/**
 * 計算單一項目的名次、破紀錄狀態及各項得分
 */
export function recalculateEventResults(
  event: SportEvent,
  rows: LaneResult[],
  config: SchoolConfig
): LaneResult[] {
  const isFinalScoring = event.round === 'FINAL' || event.round === 'DIRECT_FINAL';
  const multiplier = event.doublePoints || (event.isRelay && config.relayDoublePoints) ? 2 : 1;

  // 先對田賽自動由 attempts 取最佳成績（若有填寫 attempts 且 record 未手動覆寫，或嘗試計算）
  const prepared = rows.map((row) => {
    let record = row.record;
    if (event.type === 'F' && row.attempts && row.attempts.some((a) => a.trim() !== '')) {
      const best = getBestFieldAttempt(row.attempts);
      if (best) record = best;
    }
    const perf = parsePerformance(record, event.type);
    const status =
      row.status === 'ABS' || row.status === 'DQ' || row.status === 'DNF' || row.status === 'DNS'
        ? row.status
        : perf !== null
          ? 'OK'
          : row.status;
    return { ...row, record, status, _perf: perf };
  });

  // 1. 計算每組內名次 (heatPos)
  const heats = new Map<number, typeof prepared>();
  for (const r of prepared) {
    if (!heats.has(r.heatNum)) heats.set(r.heatNum, []);
    heats.get(r.heatNum)!.push(r);
  }
  for (const group of heats.values()) {
    const valid = group
      .filter((r) => r.status === 'OK' && r._perf !== null)
      .sort((a, b) => comparePerformance(a._perf!, b._perf!, event.type));
    let rank = 1;
    for (let i = 0; i < valid.length; i++) {
      if (i > 0 && Math.abs(valid[i]._perf! - valid[i - 1]._perf!) > 1e-6) {
        rank = i + 1;
      }
      valid[i].heatPos = rank;
    }
    for (const r of group) {
      if (r.status !== 'OK' || r._perf === null) r.heatPos = undefined;
    }
  }

  // 2. 計算全項目總名次 (finalPos)
  const allValid = prepared
    .filter((r) => r.status === 'OK' && r._perf !== null)
    .sort((a, b) => comparePerformance(a._perf!, b._perf!, event.type));

  let overallRank = 1;
  for (let i = 0; i < allValid.length; i++) {
    if (i > 0 && Math.abs(allValid[i]._perf! - allValid[i - 1]._perf!) > 1e-6) {
      overallRank = i + 1;
    }
    allValid[i].finalPos = overallRank;
  }
  for (const r of prepared) {
    if (r.status !== 'OK' || r._perf === null) r.finalPos = undefined;
  }

  // 3. 計算分數與破紀錄狀態
  // 處理同名次平分名次分（標準田徑規則：如兩人並列第2，則 (第2分+第3分)/2）
  const rankCounts = new Map<number, number>();
  for (const r of allValid) {
    if (r.finalPos) rankCounts.set(r.finalPos, (rankCounts.get(r.finalPos) || 0) + 1);
  }

  return prepared.map(({ _perf, ...r }) => {
    const { isNewRecord, isEqualRecord, isStandard } =
      r.status === 'OK'
        ? evaluateRecordStatus(r.record, event)
        : { isNewRecord: false, isEqualRecord: false, isStandard: false };

    let posScore = 0;
    let recScore = 0;
    let stdScore = 0;
    let partScore = 0;
    let absScore = 0;

    const countsForScore = event.classScore || event.houseScore || event.selfScore;

    if (countsForScore) {
      if (r.status === 'ABS' || r.status === 'DNS') {
        absScore = config.absentPenalty;
      } else if (r.status === 'OK') {
        partScore = config.participationBonus;
        if (isFinalScoring && r.finalPos) {
          const tiedCount = rankCounts.get(r.finalPos) || 1;
          let sumPts = 0;
          for (let k = 0; k < tiedCount; k++) {
            const idx = r.finalPos - 1 + k;
            sumPts += config.positionScores[idx] ?? 0;
          }
          posScore = Number(((sumPts / tiedCount) * multiplier).toFixed(2));
        }
        if (isNewRecord) recScore = config.newRecordBonus;
        else if (isEqualRecord) recScore = config.equalRecordBonus;
        if (isStandard) stdScore = config.standardBonus;
      }
    }

    const totalScore = Number((posScore + recScore + stdScore + partScore + absScore).toFixed(2));
    const remarkParts: string[] = [];
    if (isNewRecord) remarkParts.push('破紀錄');
    else if (isEqualRecord) remarkParts.push('平紀錄');
    if (isStandard) remarkParts.push('達標');
    if (r.status === 'ABS') remarkParts.push('缺席');
    if (r.status === 'DQ') remarkParts.push('取消資格');
    if (r.status === 'DNF') remarkParts.push('未完成');

    return {
      ...r,
      isNewRecord,
      isEqualRecord,
      isStandard,
      posScore,
      recScore,
      stdScore,
      partScore,
      absScore,
      totalScore,
      remarks: r.remarks && !['破紀錄', '平紀錄', '達標', '缺席', '取消資格', '未完成'].includes(r.remarks)
        ? r.remarks
        : remarkParts.join(' / '),
    };
  });
}

/**
 * 由初賽成績一鍵晉級決賽並按 SYSLANE 線道次序排位
 */
export function advanceHeatsToFinal(
  heatEvent: SportEvent,
  finalEvent: SportEvent,
  heatResults: LaneResult[],
  config: SchoolConfig
): LaneResult[] {
  const lanes = Math.max(2, config.numLanes || 8);
  const recalculated = recalculateEventResults(heatEvent, heatResults, config);

  const qualifiers = recalculated
    .filter((r) => r.status === 'OK' && parsePerformance(r.record, heatEvent.type) !== null)
    .sort((a, b) => {
      const pa = parsePerformance(a.record, heatEvent.type)!;
      const pb = parsePerformance(b.record, heatEvent.type)!;
      return comparePerformance(pa, pb, heatEvent.type);
    })
    .slice(0, lanes);

  const laneOrder =
    config.laneOrder && config.laneOrder.length >= lanes
      ? config.laneOrder
      : [3, 4, 5, 6, 7, 2, 1, 8];

  return qualifiers
    .map((q, seedIdx) => {
      const assignedLane = laneOrder[seedIdx] ?? seedIdx + 1;
      return {
        id: `${finalEvent.code}_H1_L${assignedLane}_${q.studentId || seedIdx}`,
        eventCode: finalEvent.code,
        heatNum: 1,
        laneNo: assignedLane,
        studentId: q.studentId,
        teamLabel: q.teamLabel,
        className: q.className,
        classNo: q.classNo,
        cname: q.cname,
        ename: q.ename,
        athleteNo: q.athleteNo,
        sex: q.sex,
        house: q.house,
        grade: q.grade,
        record: '',
        status: '' as const,
        posScore: 0,
        recScore: 0,
        stdScore: 0,
        partScore: 0,
        absScore: 0,
        totalScore: 0,
        remarks: `初賽第${q.finalPos || seedIdx + 1}名 (${q.record})`,
        locked: false,
      };
    })
    .sort((a, b) => a.laneNo - b.laneNo);
}

export interface ClassStanding {
  className: string;
  clsLvl: string;
  grade: string;
  posScore: number;
  bonusScore: number;
  serviceScore: number;
  totalScore: number;
  gold: number;
  silver: number;
  bronze: number;
  newRecords: number;
}

export interface HouseStanding {
  houseCode: string;
  houseName: string;
  color: string;
  totalScore: number;
  boysScore: number;
  girlsScore: number;
  gold: number;
  silver: number;
  bronze: number;
  newRecords: number;
}

export interface IndividualStanding {
  studentId: string;
  cname: string;
  ename: string;
  className: string;
  classNo?: number;
  athleteNo: string;
  sex: 'M' | 'F' | 'X';
  grade: string;
  house: string;
  totalScore: number;
  gold: number;
  silver: number;
  bronze: number;
  events: Array<{ eventCode: string; eventName: string; finalPos?: number; record: string; score: number }>;
}

/**
 * 極速輸入自動格式化：
 * - 徑賽 (T)："1452" -> "14.52"、"978" -> "9.78"、"10437" -> "01:04.37"
 * - 田賽 (F)："325" -> "3.25"、"2607" -> "26.07"、"X" / "-" 原樣保留
 * 若原本已包含小數點或冒號則原樣保留。
 */
export function smartFormatPerformance(raw: string, type: EventType): string {
  const s = raw.trim();
  if (!s) return '';
  if (/^[xX\-]$/.test(s)) return s.toUpperCase();
  if (s.includes('.') || s.includes(':')) return s;
  if (!/^\d+$/.test(s)) return s;

  if (type === 'T') {
    if (s.length === 3 || s.length === 4) {
      const sec = s.slice(0, -2);
      const cs = s.slice(-2);
      return `${Number(sec)}.${cs}`;
    }
    if (s.length === 5 || s.length === 6) {
      const cs = s.slice(-2);
      const sec = s.slice(-4, -2);
      const min = s.slice(0, -4).padStart(2, '0');
      return `${min}:${sec}.${cs}`;
    }
    return s;
  } else {
    // 田賽：3~4位純數字自動補兩位小數（例：325 -> 3.25，2607 -> 26.07）
    if (s.length === 3 || s.length === 4) {
      const m = s.slice(0, -2);
      const cm = s.slice(-2);
      return `${Number(m)}.${cm}`;
    }
    return s;
  }
}

export interface ScheduleConflict {
  studentId: string;
  className: string;
  cname: string;
  athleteNo: string;
  eventA: { eventNum: number; time: string; code: string; name: string };
  eventB: { eventNum: number; time: string; code: string; name: string };
  diffMinutes: number;
}

function parseClockMinutes(timeStr: string): number | null {
  const m = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

/**
 * 偵測賽程時間衝突：找出同一學生報名（或已編道）且比賽時間間隔 <= bufferMinutes 的項目
 */
export function detectScheduleConflicts(
  db: SportsDatabase,
  bufferMinutes = 10
): ScheduleConflict[] {
  const eventMap = new Map(db.events.map((e) => [e.code, e]));
  const studentMap = new Map(db.students.map((s) => [s.id, s]));

  // 收集每個項目有參與的學生（以報名表為主，並補上已編道但可能由初賽晉級的學生）
  const eventStudents = new Map<string, Set<string>>();
  for (const ent of db.entries) {
    if (!eventStudents.has(ent.eventCode)) eventStudents.set(ent.eventCode, new Set());
    eventStudents.get(ent.eventCode)!.add(ent.studentId);
  }
  for (const lr of db.laneResults) {
    if (!lr.studentId) continue;
    if (!eventStudents.has(lr.eventCode)) eventStudents.set(lr.eventCode, new Set());
    eventStudents.get(lr.eventCode)!.add(lr.studentId);
  }

  const timedItems = db.programme
    .map((p) => ({
      item: p,
      mins: parseClockMinutes(p.time),
      ev: eventMap.get(p.eventCode),
    }))
    .filter((x): x is { item: typeof x.item; mins: number; ev: SportEvent } =>
      x.mins !== null && Boolean(x.ev)
    );

  const conflicts: ScheduleConflict[] = [];
  const seen = new Set<string>();

  for (let i = 0; i < timedItems.length; i++) {
    for (let j = i + 1; j < timedItems.length; j++) {
      const a = timedItems[i];
      const b = timedItems[j];
      if (a.item.day !== b.item.day) continue;
      if (a.item.eventCode === b.item.eventCode) continue;
      const diff = Math.abs(a.mins - b.mins);
      if (diff > bufferMinutes) continue;

      const setA = eventStudents.get(a.item.eventCode);
      const setB = eventStudents.get(b.item.eventCode);
      if (!setA || !setB) continue;

      for (const sid of setA) {
        if (!setB.has(sid)) continue;
        const key = `${sid}_${[a.item.eventCode, b.item.eventCode].sort().join('|')}`;
        if (seen.has(key)) continue;
        seen.add(key);

        const stu = studentMap.get(sid);
        if (!stu) continue;
        conflicts.push({
          studentId: sid,
          className: stu.className,
          cname: stu.cname,
          athleteNo: stu.athleteNo,
          eventA: {
            eventNum: a.item.eventNum,
            time: a.item.time,
            code: a.ev.code,
            name: a.ev.name,
          },
          eventB: {
            eventNum: b.item.eventNum,
            time: b.item.time,
            code: b.ev.code,
            name: b.ev.name,
          },
          diffMinutes: diff,
        });
      }
    }
  }

  return conflicts.sort(
    (x, y) =>
      x.diffMinutes - y.diffMinutes ||
      x.eventA.time.localeCompare(y.eventA.time) ||
      x.className.localeCompare(y.className)
  );
}

/**
 * 統計所有冠軍榜：班際、社際、個人全場及各組男女個人冠軍
 */
export function computeStandings(db: SportsDatabase): {
  classStandings: ClassStanding[];
  classByLevel: Record<string, ClassStanding[]>;
  houseStandings: HouseStanding[];
  individualStandings: IndividualStanding[];
  winnersList: Array<LaneResult & { eventName: string; eventType: EventType }>;
  newRecordResults: Array<LaneResult & { eventName: string; oldRecord: string }>;
} {
  const rawEventMap = new Map(db.events.map((e) => [e.code, e]));
  // 若「雨天小王子」將某徑賽初賽改為「以計時成績為決賽成績 (TIMED_FINAL)」，
  // 自動以對應決賽的計分設定（1-8名班際/社際/個人分）即時計算該初賽的總分，且絕不重複計入原決賽。
  const timedFinalHeatCodes = new Set<string>();
  const cancelledFinalCodes = new Set<string>();
  const eventMap = new Map<string, SportEvent>();
  for (const ev of db.events) {
    if (ev.round === 'HEAT' && db.rainyPlan?.decisions?.[ev.code]?.mode === 'TIMED_FINAL') {
      timedFinalHeatCodes.add(ev.code);
      if (ev.linkedFinalCode) cancelledFinalCodes.add(ev.linkedFinalCode);
      const linkedFinal = ev.linkedFinalCode ? rawEventMap.get(ev.linkedFinalCode) : undefined;
      eventMap.set(ev.code, {
        ...ev,
        round: 'DIRECT_FINAL',
        classScore: linkedFinal ? linkedFinal.classScore : true,
        houseScore: linkedFinal ? linkedFinal.houseScore : true,
        selfScore: linkedFinal ? linkedFinal.selfScore : true,
        doublePoints: linkedFinal ? linkedFinal.doublePoints : ev.doublePoints,
      });
    } else {
      eventMap.set(ev.code, ev);
    }
  }
  const studentMap = new Map(db.students.map((s) => [s.id, s]));

  let effectiveLaneResults = db.laneResults;
  if (timedFinalHeatCodes.size > 0) {
    const byTimedEv = new Map<string, LaneResult[]>();
    const others: LaneResult[] = [];
    for (const r of db.laneResults) {
      if (cancelledFinalCodes.has(r.eventCode)) continue;
      if (timedFinalHeatCodes.has(r.eventCode)) {
        if (!byTimedEv.has(r.eventCode)) byTimedEv.set(r.eventCode, []);
        byTimedEv.get(r.eventCode)!.push(r);
      } else {
        others.push(r);
      }
    }
    const recalculatedTimed: LaneResult[] = [];
    for (const [code, rows] of byTimedEv.entries()) {
      const effEv = eventMap.get(code)!;
      recalculatedTimed.push(...recalculateEventResults(effEv, rows, db.config));
    }
    effectiveLaneResults = [...others, ...recalculatedTimed];
  }

  // 初始化所有已存在的班別
  const classMap = new Map<string, ClassStanding>();
  for (const s of db.students) {
    if (!s.className) continue;
    if (!classMap.has(s.className)) {
      classMap.set(s.className, {
        className: s.className,
        clsLvl: s.clsLvl || '',
        grade: s.grade || '',
        posScore: 0,
        bonusScore: 0,
        serviceScore: 0,
        totalScore: 0,
        gold: 0,
        silver: 0,
        bronze: 0,
        newRecords: 0,
      });
    }
  }

  // 初始化所有社別
  const houseMap = new Map<string, HouseStanding>();
  for (const h of db.config.houses || []) {
    houseMap.set(h.code, {
      houseCode: h.code,
      houseName: h.name,
      color: h.color,
      totalScore: 0,
      boysScore: 0,
      girlsScore: 0,
      gold: 0,
      silver: 0,
      bronze: 0,
      newRecords: 0,
    });
  }

  const indMap = new Map<string, IndividualStanding>();
  const winnersList: Array<LaneResult & { eventName: string; eventType: EventType }> = [];
  const newRecordResults: Array<LaneResult & { eventName: string; oldRecord: string }> = [];

  for (const r of effectiveLaneResults) {
    const ev = eventMap.get(r.eventCode);
    if (!ev) continue;
    const isFinal = ev.round === 'FINAL' || ev.round === 'DIRECT_FINAL';

    // 獲獎名單 (決賽前三名)
    if (isFinal && r.status === 'OK' && r.finalPos && r.finalPos <= 3) {
      winnersList.push({ ...r, eventName: ev.name, eventType: ev.type });
    }

    if (r.isNewRecord && r.status === 'OK') {
      newRecordResults.push({ ...r, eventName: ev.name, oldRecord: ev.record });
    }

    // 班際分數
    if (ev.classScore && r.className) {
      if (!classMap.has(r.className)) {
        classMap.set(r.className, {
          className: r.className,
          clsLvl: r.className.match(/^\d/) ? `P${r.className[0]}` : '',
          grade: r.grade || '',
          posScore: 0,
          bonusScore: 0,
          serviceScore: 0,
          totalScore: 0,
          gold: 0,
          silver: 0,
          bronze: 0,
          newRecords: 0,
        });
      }
      const c = classMap.get(r.className)!;
      c.posScore += r.posScore;
      c.bonusScore += r.recScore + r.stdScore + r.partScore + r.absScore;
      c.totalScore += r.totalScore;
      if (isFinal && r.finalPos === 1) c.gold++;
      if (isFinal && r.finalPos === 2) c.silver++;
      if (isFinal && r.finalPos === 3) c.bronze++;
      if (r.isNewRecord) c.newRecords++;
    }

    // 社際分數
    if (ev.houseScore && r.house) {
      if (!houseMap.has(r.house)) {
        houseMap.set(r.house, {
          houseCode: r.house,
          houseName: r.house,
          color: '#64748b',
          totalScore: 0,
          boysScore: 0,
          girlsScore: 0,
          gold: 0,
          silver: 0,
          bronze: 0,
          newRecords: 0,
        });
      }
      const h = houseMap.get(r.house)!;
      h.totalScore += r.totalScore;
      if (r.sex === 'M') h.boysScore += r.totalScore;
      if (r.sex === 'F') h.girlsScore += r.totalScore;
      if (isFinal && r.finalPos === 1) h.gold++;
      if (isFinal && r.finalPos === 2) h.silver++;
      if (isFinal && r.finalPos === 3) h.bronze++;
      if (r.isNewRecord) h.newRecords++;
    }

    // 個人分數（不含接力賽）
    if (!ev.isRelay && (ev.selfScore || ev.classScore) && r.studentId && r.status === 'OK') {
      if (!indMap.has(r.studentId)) {
        const stu = studentMap.get(r.studentId);
        indMap.set(r.studentId, {
          studentId: r.studentId,
          cname: stu?.cname || r.cname,
          ename: stu?.ename || r.ename,
          className: stu?.className || r.className,
          classNo: stu?.classNo || r.classNo,
          athleteNo: stu?.athleteNo || r.athleteNo,
          sex: (stu?.sex || r.sex) as 'M' | 'F' | 'X',
          grade: stu?.grade || r.grade,
          house: stu?.house || r.house,
          totalScore: 0,
          gold: 0,
          silver: 0,
          bronze: 0,
          events: [],
        });
      }
      const ind = indMap.get(r.studentId)!;
      ind.totalScore += r.totalScore;
      if (isFinal && r.finalPos === 1) ind.gold++;
      if (isFinal && r.finalPos === 2) ind.silver++;
      if (isFinal && r.finalPos === 3) ind.bronze++;
      ind.events.push({
        eventCode: ev.code,
        eventName: ev.name,
        finalPos: r.finalPos,
        record: r.record,
        score: r.totalScore,
      });
    }
  }

  // 加上服務團隊加分 (TEAMS.DBF)
  for (const team of db.serviceTeams || []) {
    if (!team.bonusScore) continue;
    for (const sid of team.memberIds || []) {
      const stu = studentMap.get(sid);
      if (!stu) continue;
      if (team.classScore && stu.className && classMap.has(stu.className)) {
        const c = classMap.get(stu.className)!;
        c.serviceScore += team.bonusScore;
        c.totalScore += team.bonusScore;
      }
      if (team.houseScore && stu.house && houseMap.has(stu.house)) {
        const h = houseMap.get(stu.house)!;
        h.totalScore += team.bonusScore;
      }
    }
  }

  const sortClass = (a: ClassStanding, b: ClassStanding) =>
    b.totalScore - a.totalScore || b.gold - a.gold || b.silver - a.silver || b.bronze - a.bronze;

  const classStandings = [...classMap.values()].sort(sortClass);
  const classByLevel: Record<string, ClassStanding[]> = {};
  for (const c of classStandings) {
    const key = c.clsLvl || c.grade || '其他';
    if (!classByLevel[key]) classByLevel[key] = [];
    classByLevel[key].push(c);
  }
  for (const key of Object.keys(classByLevel)) {
    classByLevel[key].sort(sortClass);
  }

  const houseStandings = [...houseMap.values()].sort(
    (a, b) => b.totalScore - a.totalScore || b.gold - a.gold || b.silver - a.silver
  );

  const individualStandings = [...indMap.values()]
    .filter((i) => i.totalScore > 0 || i.gold > 0 || i.silver > 0 || i.bronze > 0)
    .sort((a, b) => b.totalScore - a.totalScore || b.gold - a.gold || b.silver - a.silver);

  winnersList.sort((a, b) => a.eventCode.localeCompare(b.eventCode) || (a.finalPos || 99) - (b.finalPos || 99));

  return {
    classStandings,
    classByLevel,
    houseStandings,
    individualStandings,
    winnersList,
    newRecordResults,
  };
}

/**
 * 取得或補齊學生的永久學籍編號
 */
export function getStudentPermanentId(student: Student): string {
  return student.permanentId || student.id;
}

/**
 * 推算下一個學年字串（例如 "2025-2026" -> "2026-2027"）
 */
export function getNextSchoolYear(currentYear: string): string {
  const m = currentYear.trim().match(/^(\d{4})\s*-\s*(\d{4})$/);
  if (m) {
    return `${Number(m[1]) + 1}-${Number(m[2]) + 1}`;
  }
  const y = Number(currentYear.trim());
  if (!Number.isNaN(y) && y >= 2000 && y <= 2100) {
    return `${y + 1}-${y + 2}`;
  }
  const nowY = new Date().getFullYear();
  return `${nowY}-${nowY + 1}`;
}

/**
 * 推算下一屆運動會名稱（例如 "第 20 屆周年陸運會" -> "第 21 屆周年陸運會"）
 */
export function getNextMeetTitle(currentTitle: string): string {
  return currentTitle.replace(/第\s*(\d+)\s*屆/, (_all, num) => `第 ${Number(num) + 1} 屆`);
}

/**
 * 計算升一級後的年級與班別（例如 P3 / 3A -> P4 / 4A；P6 -> 畢業）
 */
export function computeNextClassForStudent(student: Student): {
  nextClsLvl: string;
  nextClassName: string;
  isGraduating: boolean;
} {
  const lvlMatch = (student.clsLvl || '').toUpperCase().match(/^P(\d)$/);
  const clsMatch = (student.className || '').toUpperCase().match(/^(\d)(.*)$/);
  const curNum = lvlMatch ? Number(lvlMatch[1]) : clsMatch ? Number(clsMatch[1]) : 0;

  if (curNum >= 6) {
    return { nextClsLvl: 'GRAD', nextClassName: `畢業(${student.className})`, isGraduating: true };
  }
  if (curNum >= 1 && curNum <= 5) {
    const nextNum = curNum + 1;
    const section = clsMatch ? clsMatch[2] : 'A';
    return {
      nextClsLvl: `P${nextNum}`,
      nextClassName: `${nextNum}${section}`,
      isGraduating: false,
    };
  }
  return { nextClsLvl: student.clsLvl, nextClassName: student.className, isGraduating: false };
}

/**
 * 將當前學年的所有有效比賽成績封存為 YearlyArchive
 */
export function buildCurrentYearArchive(db: SportsDatabase): YearlyArchive {
  const eventMap = new Map(db.events.map((e) => [e.code, e]));
  const studentMap = new Map(db.students.map((s) => [s.id, s]));
  const standings = computeStandings(db);

  const studentRecords: HistoricalStudentResult[] = [];
  const participantIds = new Set<string>();

  for (const r of db.laneResults) {
    if (r.status !== 'OK' || !r.record) continue;
    const ev = eventMap.get(r.eventCode);
    if (!ev) continue;
    const stu = r.studentId ? studentMap.get(r.studentId) : undefined;
    if (!stu) continue;

    const permId = getStudentPermanentId(stu);
    participantIds.add(permId);

    studentRecords.push({
      id: `arch_${db.config.schoolYear}_${r.id}`,
      schoolYear: db.config.schoolYear,
      meetTitle: db.config.meetTitle,
      permanentId: permId,
      studentId: stu.id,
      cname: stu.cname,
      ename: stu.ename,
      clsLvl: stu.clsLvl,
      className: stu.className,
      grade: stu.grade,
      sex: stu.sex,
      eventCode: ev.code,
      eventName: ev.name,
      eventType: ev.type,
      isRelay: ev.isRelay,
      record: r.record,
      finalPos: r.finalPos,
      totalScore: r.totalScore,
      isNewRecord: r.isNewRecord,
      isStandard: r.isStandard,
      remarks: r.remarks,
    });
  }

  const activeStudents = db.students.filter((s) => (s.status || 'ACTIVE') === 'ACTIVE');
  const topClass = standings.classStandings[0];

  return {
    schoolYear: db.config.schoolYear,
    meetTitle: db.config.meetTitle,
    archivedAt: new Date().toISOString(),
    totalStudents: activeStudents.length,
    totalParticipants: participantIds.size,
    championClass: topClass?.className,
    championScore: topClass?.totalScore,
    studentRecords,
    brokenRecords: [...db.brokenRecords],
  };
}

export interface PromotionOverride {
  action: 'PROMOTE' | 'RETAIN' | 'LEFT';
  customClassName?: string;
  customClsLvl?: string;
}

/**
 * 執行「學年結算與自動升班」：
 * 1. 先將本學年成績永久封存至 db.archives（同一個 schoolYear 若已封存則更新）
 * 2. P1~P5 自動升一級並記錄 classHistory，重算組別與運動員編號；P6 自動轉為 GRADUATED（永久保留檔案）
 * 3. 更新學年與運動會屆數，清空新一屆報名與線道成績（保留全部比賽項目與歷屆大會紀錄）
 */
export function executeAcademicYearPromotion(
  db: SportsDatabase,
  options: {
    nextSchoolYear: string;
    nextMeetTitle: string;
    overrides?: Record<string, PromotionOverride>; // key = student.id
    keepProgrammeTemplate?: boolean;
  }
): {
  nextDb: SportsDatabase;
  stats: { promoted: number; graduated: number; retained: number; left: number; archivedRecords: number };
} {
  const archive = buildCurrentYearArchive(db);
  const existingArchives = (db.archives || []).filter((a) => a.schoolYear !== archive.schoolYear);
  const nextArchives = [...existingArchives, archive].sort((a, b) =>
    a.schoolYear.localeCompare(b.schoolYear)
  );

  const nextConfig: SchoolConfig = {
    ...db.config,
    schoolYear: options.nextSchoolYear,
    meetTitle: options.nextMeetTitle,
  };

  let promoted = 0;
  let graduated = 0;
  let retained = 0;
  let left = 0;

  const nextStudents: Student[] = db.students.map((stu) => {
    const permId = getStudentPermanentId(stu);
    const currentStatus = stu.status || 'ACTIVE';

    // 已畢業或已離校學生原樣保留其永久檔案
    if (currentStatus !== 'ACTIVE') {
      return { ...stu, permanentId: permId };
    }

    const history = [...(stu.classHistory || [])];
    if (!history.some((h) => h.schoolYear === db.config.schoolYear)) {
      history.push({
        schoolYear: db.config.schoolYear,
        clsLvl: stu.clsLvl,
        className: stu.className,
        classNo: stu.classNo,
      });
    }

    const override = options.overrides?.[stu.id];
    if (override?.action === 'LEFT') {
      left++;
      return {
        ...stu,
        permanentId: permId,
        status: 'LEFT',
        classHistory: history,
      };
    }

    if (override?.action === 'RETAIN') {
      retained++;
      const newClsLvl = override.customClsLvl || stu.clsLvl;
      const newClassName = (override.customClassName || stu.className).toUpperCase();
      const updated: Student = {
        ...stu,
        permanentId: permId,
        status: 'ACTIVE',
        clsLvl: newClsLvl,
        className: newClassName,
        classHistory: history,
      };
      updated.grade = determineStudentGrade(updated, nextConfig);
      updated.athleteNo = `${updated.className}${String(updated.classNo).padStart(2, '0')}`;
      return updated;
    }

    // 正常自動升班
    const computed = computeNextClassForStudent(stu);
    if (computed.isGraduating) {
      graduated++;
      return {
        ...stu,
        permanentId: permId,
        status: 'GRADUATED',
        graduationYear: db.config.schoolYear,
        classHistory: history,
      };
    }

    promoted++;
    const newClsLvl = override?.customClsLvl || computed.nextClsLvl;
    const newClassName = (override?.customClassName || computed.nextClassName).toUpperCase();
    const updated: Student = {
      ...stu,
      permanentId: permId,
      status: 'ACTIVE',
      clsLvl: newClsLvl,
      className: newClassName,
      classHistory: history,
    };
    updated.grade = determineStudentGrade(updated, nextConfig);
    updated.athleteNo = `${updated.className}${String(updated.classNo).padStart(2, '0')}`;
    return updated;
  });

  const nextProgramme = options.keepProgrammeTemplate
    ? db.programme.map((p) => ({ ...p, totalHeats: 1 }))
    : [];

  return {
    nextDb: {
      ...db,
      updatedAt: new Date().toISOString(),
      config: nextConfig,
      students: nextStudents,
      entries: [],
      laneResults: [],
      brokenRecords: [],
      programme: nextProgramme,
      archives: nextArchives,
    },
    stats: {
      promoted,
      graduated,
      retained,
      left,
      archivedRecords: archive.studentRecords.length,
    },
  };
}

/**
 * 智慧配對匯入新學年學生名單（即使升班後打散重新分班，仍自動承接舊生的 permanentId 與歷年檔案）
 */
export function mergeImportedStudentsPreservingHistory(
  existingStudents: Student[],
  importedStudents: Student[],
  currentSchoolYear: string
): { merged: Student[]; matchedCount: number; newCount: number } {
  const byPermId = new Map<string, Student>();
  const byNameSexDob = new Map<string, Student>();
  const byNameSex = new Map<string, Student[]>();

  for (const s of existingStudents) {
    const pid = getStudentPermanentId(s);
    byPermId.set(pid, s);
    const keyFull = `${s.cname.trim()}|${s.sex}|${(s.dob || '').trim()}`;
    if (s.dob) byNameSexDob.set(keyFull, s);
    const keyShort = `${s.cname.trim()}|${s.sex}`;
    if (!byNameSex.has(keyShort)) byNameSex.set(keyShort, []);
    byNameSex.get(keyShort)!.push(s);
  }

  let matchedCount = 0;
  let newCount = 0;
  const matchedExistingIds = new Set<string>();
  const activeUpdated: Student[] = [];

  for (const imp of importedStudents) {
    let prev: Student | undefined;
    if (imp.permanentId && byPermId.has(imp.permanentId)) {
      prev = byPermId.get(imp.permanentId);
    }
    if (!prev && imp.dob) {
      prev = byNameSexDob.get(`${imp.cname.trim()}|${imp.sex}|${imp.dob.trim()}`);
    }
    if (!prev) {
      const candidates = (byNameSex.get(`${imp.cname.trim()}|${imp.sex}`) || []).filter(
        (c) => !matchedExistingIds.has(c.id) && (c.status || 'ACTIVE') === 'ACTIVE'
      );
      if (candidates.length === 1) {
        prev = candidates[0];
      }
    }

    if (prev) {
      matchedCount++;
      matchedExistingIds.add(prev.id);
      const pid = getStudentPermanentId(prev);
      const history = [...(prev.classHistory || [])];
      if (!history.some((h) => h.schoolYear === currentSchoolYear)) {
        history.push({
          schoolYear: currentSchoolYear,
          clsLvl: imp.clsLvl,
          className: imp.className,
          classNo: imp.classNo,
        });
      }
      activeUpdated.push({
        ...imp,
        id: prev.id, // 保持原 id 避免與現有資料斷鏈
        permanentId: pid,
        status: 'ACTIVE',
        classHistory: history,
      });
    } else {
      newCount++;
      activeUpdated.push({
        ...imp,
        permanentId: imp.permanentId || `S_${currentSchoolYear.slice(0, 4)}_${imp.className}_${imp.classNo}_${newCount}`,
        status: 'ACTIVE',
        classHistory: [
          {
            schoolYear: currentSchoolYear,
            clsLvl: imp.clsLvl,
            className: imp.className,
            classNo: imp.classNo,
          },
        ],
      });
    }
  }

  // 保留既有的已畢業與離校學生永久檔案
  const preservedInactive = existingStudents.filter(
    (s) => (s.status || 'ACTIVE') !== 'ACTIVE' && !matchedExistingIds.has(s.id)
  );

  return {
    merged: [...activeUpdated, ...preservedInactive],
    matchedCount,
    newCount,
  };
}

export interface StudentPortfolio {
  student: Student;
  permanentId: string;
  records: HistoricalStudentResult[];
  totalScore: number;
  gold: number;
  silver: number;
  bronze: number;
  newRecords: number;
  yearsCount: number;
  progressions: Array<{
    category: string; // 例如 "100米"、"跳遠"、"擲木球/壘球"
    type: EventType;
    entries: Array<{ schoolYear: string; className: string; record: string; numeric: number | null; finalPos?: number }>;
  }>;
}

function normalizeEventCategory(eventName: string): string {
  if (eventName.includes('60米') || eventName.includes('60m')) return '60米短跑';
  if (eventName.includes('100米') || eventName.includes('100m')) return '100米短跑';
  if (eventName.includes('200米') || eventName.includes('200m')) return '200米';
  if (eventName.includes('跳遠')) return '跳遠';
  if (eventName.includes('跳高')) return '跳高';
  if (eventName.includes('擲木球')) return '擲木球';
  if (eventName.includes('擲壘球')) return '擲壘球';
  if (eventName.includes('接力')) return '接力賽';
  return eventName;
}

/**
 * 彙整單一學生整個小學 6 年的完整運動成長檔案（過去封存學年 + 本學年即時成績）
 */
export function buildStudentPortfolio(db: SportsDatabase, student: Student): StudentPortfolio {
  const permId = getStudentPermanentId(student);
  const eventMap = new Map(db.events.map((e) => [e.code, e]));

  // 1. 讀取歷屆已封存學年（排除與本學年重複者，以本學年即時資料為準）
  const pastRecords: HistoricalStudentResult[] = [];
  for (const arch of db.archives || []) {
    if (arch.schoolYear === db.config.schoolYear) continue;
    for (const rec of arch.studentRecords) {
      if (rec.permanentId === permId || rec.studentId === student.id) {
        pastRecords.push(rec);
      }
    }
  }

  // 2. 合併本學年即時成績
  const currentRecords: HistoricalStudentResult[] = [];
  for (const r of db.laneResults) {
    if (r.status !== 'OK' || !r.record) continue;
    if (r.studentId !== student.id) continue;
    const ev = eventMap.get(r.eventCode);
    if (!ev) continue;
    currentRecords.push({
      id: `cur_${r.id}`,
      schoolYear: db.config.schoolYear,
      meetTitle: db.config.meetTitle,
      permanentId: permId,
      studentId: student.id,
      cname: student.cname,
      ename: student.ename,
      clsLvl: student.clsLvl,
      className: student.className,
      grade: student.grade,
      sex: student.sex,
      eventCode: ev.code,
      eventName: ev.name,
      eventType: ev.type,
      isRelay: ev.isRelay,
      record: r.record,
      finalPos: r.finalPos,
      totalScore: r.totalScore,
      isNewRecord: r.isNewRecord,
      isStandard: r.isStandard,
      remarks: r.remarks,
    });
  }

  const allRecords = [...pastRecords, ...currentRecords].sort(
    (a, b) => a.schoolYear.localeCompare(b.schoolYear) || a.eventCode.localeCompare(b.eventCode)
  );

  let totalScore = 0;
  let gold = 0;
  let silver = 0;
  let bronze = 0;
  let newRecords = 0;
  const years = new Set<string>();

  for (const rec of allRecords) {
    years.add(rec.schoolYear);
    totalScore += rec.totalScore;
    if (rec.finalPos === 1) gold++;
    if (rec.finalPos === 2) silver++;
    if (rec.finalPos === 3) bronze++;
    if (rec.isNewRecord) newRecords++;
  }

  // 3. 按項目類別整理跨年進步軌跡（每個學年該類別取最佳成績）
  const catMap = new Map<
    string,
    {
      type: EventType;
      byYear: Map<string, { schoolYear: string; className: string; record: string; numeric: number | null; finalPos?: number }>;
    }
  >();

  for (const rec of allRecords) {
    if (rec.isRelay) continue;
    const cat = normalizeEventCategory(rec.eventName);
    if (!catMap.has(cat)) catMap.set(cat, { type: rec.eventType, byYear: new Map() });
    const entry = catMap.get(cat)!;
    const num = parsePerformance(rec.record, rec.eventType);
    const existing = entry.byYear.get(rec.schoolYear);
    if (
      !existing ||
      (num !== null &&
        (existing.numeric === null || comparePerformance(num, existing.numeric, rec.eventType) < 0))
    ) {
      entry.byYear.set(rec.schoolYear, {
        schoolYear: rec.schoolYear,
        className: rec.className,
        record: rec.record,
        numeric: num,
        finalPos: rec.finalPos,
      });
    }
  }

  const progressions = [...catMap.entries()].map(([category, val]) => ({
    category,
    type: val.type,
    entries: [...val.byYear.values()].sort((a, b) => a.schoolYear.localeCompare(b.schoolYear)),
  }));

  return {
    student,
    permanentId: permId,
    records: allRecords,
    totalScore: Number(totalScore.toFixed(2)),
    gold,
    silver,
    bronze,
    newRecords,
    yearsCount: years.size,
    progressions,
  };
}
