import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Award,
  Calendar,
  CheckCircle2,
  ClipboardCheck,
  Cloud,
  Flag,
  GraduationCap,
  LayoutDashboard,
  Lock,
  LogOut,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  RefreshCw,
  Settings,
  Smartphone,
  Trophy,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  AutoTimingHeatRecord,
  EntryRecord,
  LaneResult,
  RainyDecisionMode,
  ResultRole,
  SportEvent,
  SportsDatabase,
  StationPresence,
} from './types.ts';
import {
  fetchAuthStatus,
  fetchDbMeta,
  fetchServerInfo,
  loadDatabase,
  loginAdmin,
  logoutAdmin,
  mutateEntriesAtomic,
  patchEventRowsAtomic,
  saveDatabase,
  saveEventResultsAtomic,
  type AuthStatus,
  type ServerInfo,
} from './api.ts';
import { getDefaultTeacherEmail, isFirebaseEnabled } from './firebase/config.ts';
import { isAdminEmail } from './utils/roleHelpers.ts';
import {
  clearStationPresence,
  fetchFirebasePublicMeta,
  loadAllLaneResultsOnce,
  loadArchivesOnce,
  loadAuditLogsOnce,
  loadCoreDatabaseOnce,
  loadStudentsOnce,
  loginFirebaseTeacher,
  logoutFirebaseTeacher,
  mutateEntriesFirebase,
  patchEventRowsFirebase,
  registerStationPresence,
  replaceEventResultsFirebase,
  saveAutoTimingHeatFirebase,
  setAwardedItemFirebase,
  setHandledAnnouncementFirebase,
  setRainyDecisionFirebase,
  setRainyPlanActiveFirebase,
  subscribeAutoTiming,
  subscribeAwardedItems,
  subscribeFirebaseAuth,
  subscribeFirebaseConnection,
  subscribeHandledAnnouncements,
  subscribeLaneResultsIncremental,
  subscribeNewFinalEvents,
  subscribeRainyPlan,
  subscribeSingleEventLanes,
  subscribeStationPresence,
  type DbSectionKey,
} from './firebase/rtdb.ts';
import { createDemoDatabase } from './data/demoSeed.ts';
import { DashboardPage, type PageKey } from './pages/DashboardPage.tsx';
import { SetupPage } from './pages/SetupPage.tsx';
import { StudentsPage } from './pages/StudentsPage.tsx';
import { EventsPage } from './pages/EventsPage.tsx';
import { EntriesPage } from './pages/EntriesPage.tsx';
import { ProgrammePage } from './pages/ProgrammePage.tsx';
import { MarshallingPage } from './pages/MarshallingPage.tsx';
import { ResultsPage } from './pages/ResultsPage.tsx';
import { ChampionshipsPage } from './pages/ChampionshipsPage.tsx';
import { PortfolioPage } from './pages/PortfolioPage.tsx';
import { PrintCenterPage } from './pages/PrintCenterPage.tsx';
import { PublicPortalPage } from './pages/PublicPortalPage.tsx';
import { MobileEntryView } from './pages/MobileEntryView.tsx';

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: React.ElementType }> = [
  { key: 'dashboard', label: '總覽主頁', icon: LayoutDashboard },
  { key: 'setup', label: '系統設定', icon: Settings },
  { key: 'students', label: '學生資料', icon: Users },
  { key: 'events', label: '比賽項目', icon: Flag },
  { key: 'entries', label: '報名系統', icon: ClipboardCheck },
  { key: 'programme', label: '賽程編道', icon: Calendar },
  { key: 'results', label: '成績錄入／點名', icon: Award },
  { key: 'championships', label: '冠軍總榜', icon: Trophy },
  { key: 'portfolio', label: '歷年檔案／升班', icon: GraduationCap },
  { key: 'print', label: '場刊／列印中心', icon: Printer },
];

const TEACHER_ALLOWED_PAGES: ReadonlySet<PageKey> = new Set<PageKey>([
  'dashboard',
  'results',
  'championships',
  'print',
]);

export default function App() {
  // 若網址帶有 ?public=1，直接進入家長看台免登入唯讀查詢頁
  const isPublicMode =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('public') === '1';
  if (isPublicMode) {
    return <PublicPortalPage />;
  }

  return <TeacherApp />;
}

const OPERATOR_KEY = 'caps_operator_name_v1';
const DEFAULT_SCHOOL_LOGO_URL =
  'https://res.cloudinary.com/hjhjdlhk/image/upload/f_auto/q_auto/%E6%A0%A1%E5%BE%BDfsmall.png';

function TeacherApp() {
  const firebaseMode = isFirebaseEnabled();
  const defaultTeacherEmail = getDefaultTeacherEmail();
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const isAdmin = firebaseMode ? isAdminEmail(currentUserEmail) : true;
  const [firebaseOnline, setFirebaseOnline] = useState<boolean>(true);
  const [loginEmail, setLoginEmail] = useState<string>(defaultTeacherEmail);
  const [operatorName, setOperatorName] = useState<string>(() => {
    try {
      return localStorage.getItem(OPERATOR_KEY) || '';
    } catch {
      return '';
    }
  });
  const [loginPwd, setLoginPwd] = useState('');
  const [loginError, setLoginError] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [logoImgError, setLogoImgError] = useState(false);

  const updateOperatorName = useCallback((name: string) => {
    const trimmed = name.trim();
    setOperatorName(trimmed);
    try {
      localStorage.setItem(OPERATOR_KEY, trimmed);
    } catch {
      // ignore
    }
  }, []);

  const [db, setDb] = useState<SportsDatabase | null>(null);
  const hasDb = Boolean(db);
  const dbRef = useRef<SportsDatabase | null>(null);
  useEffect(() => {
    dbRef.current = db;
  }, [db]);
  const [page, setPage] = useState<PageKey>('dashboard');
  const [selectedRole, setSelectedRole] = useState<ResultRole | null>(null);
  const [overviewLiveSync, setOverviewLiveSync] = useState<boolean>(true);
  const [activeEventCode, setActiveEventCode] = useState<string | null>(null);
  const [stationPresence, setStationPresence] = useState<StationPresence[]>([]);
  const [presenceError, setPresenceError] = useState<string | null>(null);
  const presenceRegisteredRef = useRef<boolean>(false);
  const sessionIdRef = useRef<string>(
    `sess_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`
  );
  const [mobileMode, setMobileMode] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('mobile') === '1';
  });
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('caps_sidebar_open_v1');
      return saved === null ? true : saved === '1';
    } catch {
      return true;
    }
  });
  const toggleSidebar = useCallback(() => {
    setSidebarOpen((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('caps_sidebar_open_v1', next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  }, []);
  const archivesLoadedRef = useRef(false);
  const auditLogsLoadedRef = useRef(false);
  const dirtySectionsRef = useRef<Set<DbSectionKey>>(new Set());
  const [serverInfo, setServerInfo] = useState<ServerInfo | null>(null);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'error'>('saved');
  const [saveErrorDetail, setSaveErrorDetail] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const saveTimerRef = useRef<number | null>(null);
  const lastUpdatedAtRef = useRef<string | null>(null);
  const isSavingRef = useRef(false);
  const pendingRetryFnRef = useRef<(() => Promise<void>) | null>(null);

  // 行級別版本保護鎖：
  // - rowEditSeqRef：本地已編輯最新版本號
  // - ackedRowSeqRef：已獲伺服器確認之最新版本號（只要 editSeq > ackedSeq，任何舊回應絕不覆蓋該行！）
  // - sendQueueRef：前端序列化排隊送出，避免連打時後發先至
  const rowEditSeqRef = useRef<Map<string, number>>(new Map());
  const ackedRowSeqRef = useRef<Map<string, number>>(new Map());
  const pendingRowsByEventRef = useRef<Map<string, Map<string, LaneResult>>>(new Map());
  const rowTimersByEventRef = useRef<Map<string, number>>(new Map());
  const sendQueueRef = useRef<Promise<void>>(Promise.resolve());
  const inFlightCountRef = useRef(0);
  const lastLocalEditTimeRef = useRef(0);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((cur) => (cur === msg ? null : cur));
    }, 3500);
  }, []);

  const refreshServerInfo = useCallback(async () => {
    const info = await fetchServerInfo();
    setServerInfo(info);
  }, []);

  const bootData = useCallback(async () => {
    const loaded = await loadDatabase();
    if (loaded) {
      setDb(loaded);
      lastUpdatedAtRef.current = loaded.updatedAt || null;
    } else {
      const demo = createDemoDatabase();
      setDb(demo);
      lastUpdatedAtRef.current = demo.updatedAt;
      await saveDatabase(demo);
    }
    await refreshServerInfo();
  }, [refreshServerInfo]);

  useEffect(() => {
    if (firebaseMode) {
      let active = true;
      void fetchFirebasePublicMeta().then((meta) => {
        if (!active) return;
        setAuth((prev) => ({
          authRequired: true,
          authenticated: prev?.authenticated ?? false,
          storageMode: 'firebase',
          schoolName: meta.schoolName || prev?.schoolName || '小學陸運會綜合管理系統',
          meetTitle: meta.meetTitle || prev?.meetTitle || '',
        }));
      });
      const unsubAuth = subscribeFirebaseAuth((user) => {
        if (!active) return;
        setCurrentUserEmail(user?.email || null);
        setAuth((prev) => ({
          authRequired: true,
          authenticated: Boolean(user),
          storageMode: 'firebase',
          schoolName: prev?.schoolName || '小學陸運會綜合管理系統',
          meetTitle: prev?.meetTitle || '',
        }));
        if (!user) {
          setDb(null);
        }
      });
      const unsubConn = subscribeFirebaseConnection((connected) => {
        if (active) setFirebaseOnline(connected);
      });
      return () => {
        active = false;
        unsubAuth();
        unsubConn();
      };
    }

    (async () => {
      const status = await fetchAuthStatus();
      setAuth(status);
      if (!status.authRequired || status.authenticated) {
        await bootData();
      }
    })();
  }, [bootData, firebaseMode]);

  // Firebase 模式：登入後只執行一次輕量核心讀取（不下載龐大的歷屆檔案與審計日誌，極大節省 RTDB 流量）
  useEffect(() => {
    if (!firebaseMode || !auth?.authenticated) return;
    let active = true;
    archivesLoadedRef.current = false;
    auditLogsLoadedRef.current = false;
    void refreshServerInfo();
    (async () => {
      try {
        const core = await loadCoreDatabaseOnce();
        if (!active) return;
        if (!core) {
          const demo = createDemoDatabase();
          setDb(demo);
          lastUpdatedAtRef.current = demo.updatedAt;
          archivesLoadedRef.current = true;
          auditLogsLoadedRef.current = true;
          await saveDatabase(demo, { includeArchives: true, includeAuditLogs: true });
        } else {
          setDb(core);
          lastUpdatedAtRef.current = core.updatedAt || null;
        }
      } catch (err) {
        console.error('[Firebase RTDB] 載入核心資料失敗:', err);
        setSaveState('error');
      }
    })();
    return () => {
      active = false;
    };
  }, [auth?.authenticated, firebaseMode, refreshServerInfo]);

  // Firebase 模式：徑項起點／終點即時接收「新晉級決賽名單」，項目欄立刻亮起紫色脈衝邊框與 (已入決賽名單)
  useEffect(() => {
    const isTrackRole = selectedRole === 'TRACK_START' || selectedRole === 'TRACK_FINISH';
    const isInResultsContext = mobileMode || page === 'results' || page === 'marshalling';
    if (!firebaseMode || !auth?.authenticated || !hasDb || !isTrackRole || !isInResultsContext) {
      return;
    }
    const currentDb = dbRef.current;
    if (!currentDb) return;
    const unsub = subscribeNewFinalEvents(
      currentDb.events,
      currentDb.config,
      (finalCode, rows) => {
        setDb((cur) => {
          if (!cur) return cur;
          return {
            ...cur,
            laneResults: [...cur.laneResults.filter((r) => r.eventCode !== finalCode), ...rows],
          };
        });
      },
      (err) => console.error('[Firebase RTDB] 新決賽名單訂閱錯誤:', err)
    );
    return () => unsub();
  }, [auth?.authenticated, firebaseMode, hasDb, mobileMode, page, selectedRole]);

  // Firebase 模式：徑項自動計時 (iPad) 與徑項終點名次即時同步各組自動計時數據（極輕量 ~1 KB）
  useEffect(() => {
    const isAutoTimingRole =
      selectedRole === 'TRACK_AUTO_TIMING' || selectedRole === 'TRACK_FINISH';
    const isInResultsContext = mobileMode || page === 'results' || page === 'marshalling';
    if (!firebaseMode || !auth?.authenticated || !hasDb || !isAutoTimingRole || !isInResultsContext) {
      return;
    }
    const unsub = subscribeAutoTiming(
      (autoMap) => {
        setDb((cur) => (cur ? { ...cur, autoTiming: autoMap } : cur));
      },
      (err) => console.error('[Firebase RTDB] 自動計時同步錯誤:', err)
    );
    return () => unsub();
  }, [auth?.authenticated, firebaseMode, hasDb, mobileMode, page, selectedRole]);

  // Firebase 模式：單一項目精準即時訂閱（電腦版與手機版同步監聽目前點選項目）
  useEffect(() => {
    if (!firebaseMode || !auth?.authenticated || !activeEventCode || !hasDb) return;
    const currentDb = dbRef.current;
    if (!currentDb) return;
    const ev = currentDb.events.find((e) => e.code === activeEventCode);
    const unsub = subscribeSingleEventLanes(
      activeEventCode,
      ev,
      currentDb.config,
      (freshEventRows) => {
        setDb((cur) => {
          if (!cur) return cur;
          const localById = new Map(
            cur.laneResults.filter((r) => r.eventCode === activeEventCode).map((r) => [r.id, r])
          );
          const mergedEventRows = freshEventRows.map((srvRow) => {
            const editSeq = rowEditSeqRef.current.get(srvRow.id) || 0;
            const ackSeq = ackedRowSeqRef.current.get(srvRow.id) || 0;
            const hasPending = pendingRowsByEventRef.current.get(activeEventCode)?.has(srvRow.id);
            if ((editSeq > ackSeq || hasPending) && localById.has(srvRow.id)) {
              return localById.get(srvRow.id)!;
            }
            return srvRow;
          });
          return {
            ...cur,
            laneResults: [
              ...cur.laneResults.filter((r) => r.eventCode !== activeEventCode),
              ...mergedEventRows,
            ],
          };
        });
      },
      (err) => {
        console.error('[Firebase RTDB] 單項目即時同步錯誤:', err);
      }
    );
    return () => unsub();
  }, [activeEventCode, auth?.authenticated, firebaseMode, hasDb]);

  // 註冊目前老師在線崗位（監聽 firebaseOnline，連線／重連時自動重新註冊 onDisconnect 與在線名單）
  useEffect(() => {
    const sid = sessionIdRef.current;
    const inRole = Boolean(selectedRole && (mobileMode || page === 'results' || page === 'marshalling'));
    if (!firebaseMode) {
      if (inRole && selectedRole) {
        setStationPresence([
          {
            sessionId: sid,
            name: operatorName.trim() || '未填姓名',
            role: selectedRole,
            eventCode: activeEventCode || undefined,
            device: mobileMode ? 'mobile' : 'desktop',
            updatedAt: new Date().toISOString(),
          },
        ]);
      } else {
        setStationPresence([]);
      }
      return;
    }

    if (!auth?.authenticated || !inRole || !selectedRole) {
      if (presenceRegisteredRef.current) {
        presenceRegisteredRef.current = false;
        void clearStationPresence(sid);
      }
      return;
    }

    if (!firebaseOnline) return;

    presenceRegisteredRef.current = true;
    void registerStationPresence({
      sessionId: sid,
      name: operatorName.trim() || '未填姓名',
      role: selectedRole,
      eventCode: activeEventCode || undefined,
      device: mobileMode ? 'mobile' : 'desktop',
      updatedAt: new Date().toISOString(),
    })
      .then(() => {
        setPresenceError(null);
      })
      .catch((err: unknown) => {
        const msg = (err as Error)?.message || String(err);
        console.error('[Firebase RTDB] 寫入在線崗位失敗:', msg);
        setPresenceError(
          /permission/i.test(msg)
            ? '寫入在線人手被 Firebase 規則拒絕，請確認已在 Firebase Console → Rules 發佈最新的 database.rules.json（含 presence 規則）。'
            : `在線狀態同步失敗：${msg}`
        );
      });
  }, [
    activeEventCode,
    auth?.authenticated,
    firebaseMode,
    firebaseOnline,
    mobileMode,
    operatorName,
    page,
    selectedRole,
  ]);

  // 觀測員即時監聽所有崗位目前在線老師名單（~1-2 KB）
  useEffect(() => {
    const isObserver = selectedRole === 'OBSERVER' && (mobileMode || page === 'results' || page === 'marshalling');
    if (!firebaseMode || !auth?.authenticated || !isObserver) return;
    const unsub = subscribeStationPresence(
      (list) => setStationPresence(list),
      (err) => {
        console.error('[Firebase RTDB] 崗位在線人手訂閱錯誤:', err);
        setPresenceError(`讀取在線人手失敗：${err.message}`);
      }
    );
    return () => unsub();
  }, [auth?.authenticated, firebaseMode, mobileMode, page, selectedRole]);

  // Firebase 模式：全體登入老師即時監聽「雨天小王子計時方案 (~1 KB)」
  // 只要管理員開啟介入或決定單一項目為計時決賽，司令台／起點／終點／頒獎 1 秒內同步！
  useEffect(() => {
    if (!firebaseMode || !auth?.authenticated || !hasDb) return;
    const unsub = subscribeRainyPlan(
      (rainyPlan) => {
        setDb((cur) => (cur ? { ...cur, rainyPlan } : cur));
      },
      (err) => console.error('[Firebase RTDB] 雨天方案訂閱錯誤:', err)
    );
    return () => unsub();
  }, [auth?.authenticated, firebaseMode, hasDb]);

  // 非管理員禁止停留在「雨天小王子」角色
  useEffect(() => {
    if (!isAdmin && selectedRole === 'RAINY_PRINCE') {
      setSelectedRole(null);
    }
  }, [isAdmin, selectedRole]);

  // Firebase 模式：電腦版與手機版的「司令台／觀測員／頒獎／雨天小王子／總覽主頁／冠軍總榜」皆啟用單項目增量實時訂閱 (onChildChanged)
  // 任何裝置一寫入成績，所有電腦版與手機版畫面 1 秒內同步更新，且只傳變動的單一項目（~3-5 KB）！
  useEffect(() => {
    const isOverviewRole =
      selectedRole === 'COMMAND' ||
      selectedRole === 'OBSERVER' ||
      selectedRole === 'AWARDS' ||
      selectedRole === 'RAINY_PRINCE';
    const isInResultsContext = mobileMode || page === 'results' || page === 'marshalling';
    const isBoardPage = !mobileMode && (page === 'dashboard' || page === 'championships');
    const shouldLiveSync = (isOverviewRole && isInResultsContext && overviewLiveSync) || isBoardPage;
    if (!firebaseMode || !auth?.authenticated || !hasDb || !shouldLiveSync) {
      return;
    }
    const currentDb = dbRef.current;
    if (!currentDb) return;

    const unsubLanes = subscribeLaneResultsIncremental(
      currentDb.events,
      currentDb.config,
      (updatedByEvent, removedEventCodes) => {
        setDb((cur) => {
          if (!cur) return cur;
          const touched = new Set<string>([...updatedByEvent.keys(), ...removedEventCodes]);
          const kept = cur.laneResults.filter((r) => !touched.has(r.eventCode));
          const added: LaneResult[] = [];
          for (const rows of updatedByEvent.values()) {
            added.push(...rows);
          }
          return {
            ...cur,
            laneResults: [...kept, ...added],
          };
        });
      },
      (err) => {
        console.error('[Firebase RTDB] 增量實時訂閱錯誤:', err);
      }
    );

    const unsubAnn = subscribeHandledAnnouncements(
      (handledAnnouncements) => {
        setDb((cur) => (cur ? { ...cur, handledAnnouncements } : cur));
      },
      (err) => {
        console.error('[Firebase RTDB] 已處理消息訂閱錯誤:', err);
      }
    );

    const unsubAwards = subscribeAwardedItems(
      (awardedItems) => {
        setDb((cur) => (cur ? { ...cur, awardedItems } : cur));
      },
      (err) => {
        console.error('[Firebase RTDB] 已頒獎記錄訂閱錯誤:', err);
      }
    );

    return () => {
      unsubLanes();
      unsubAnn();
      unsubAwards();
    };
  }, [auth?.authenticated, firebaseMode, hasDb, mobileMode, overviewLiveSync, page, selectedRole]);

  // Firebase 模式：按需載入（切到「歷年檔案」才抓 archives；切到「總覽／冠軍榜」才按需刷新全體成績）
  useEffect(() => {
    if (!firebaseMode || !auth?.authenticated || mobileMode) return;
    const cur = dbRef.current;
    if (!cur) return;
    if (page === 'portfolio' && !archivesLoadedRef.current) {
      archivesLoadedRef.current = true;
      void loadArchivesOnce().then((archives) => {
        setDb((prev) => (prev ? { ...prev, archives } : prev));
      });
    } else if (page === 'students') {
      // 進入「學生資料」頁自動拉取最新學生名單，避免看到其他管理員修改前的舊名字
      void loadStudentsOnce().then((students) => {
        if (students.length > 0) {
          setDb((prev) => (prev ? { ...prev, students } : prev));
        }
      });
    } else if (page === 'dashboard' || page === 'championships' || page === 'print') {
      void loadAllLaneResultsOnce(cur.events, cur.config).then((laneResults) => {
        setDb((prev) => (prev ? { ...prev, laneResults } : prev));
      });
    }
  }, [auth?.authenticated, firebaseMode, mobileMode, page]);

  const handleLoadAuditLogs = useCallback(() => {
    if (!firebaseMode || auditLogsLoadedRef.current) return;
    auditLogsLoadedRef.current = true;
    void loadAuditLogsOnce().then((auditLogs) => {
      setDb((prev) => (prev ? { ...prev, auditLogs } : prev));
    });
  }, [firebaseMode]);

  const handleRefreshAllLanes = useCallback(() => {
    if (firebaseMode) {
      const cur = dbRef.current;
      if (!cur) return;
      void loadAllLaneResultsOnce(cur.events, cur.config).then((laneResults) => {
        setDb((prev) => (prev ? { ...prev, laneResults } : prev));
        notify('已更新全場最新成績與點名進度');
      });
    } else {
      void syncFromServer(true).then(() => notify('已同步最新資料'));
    }
  }, [firebaseMode, notify]);

  const handleToggleAnnouncementHandled = useCallback(
    (key: string, handled: boolean) => {
      const record = handled
        ? { handledAt: new Date().toISOString(), handledBy: operatorName || '司令台' }
        : null;
      setDb((prev) => {
        if (!prev) return prev;
        const nextMap = { ...(prev.handledAnnouncements || {}) };
        if (record) nextMap[key] = record;
        else delete nextMap[key];
        return { ...prev, handledAnnouncements: nextMap };
      });
      if (firebaseMode) {
        void setHandledAnnouncementFirebase(key, record).catch(() => setSaveState('error'));
      } else {
        updateDb((prev) => {
          const nextMap = { ...(prev.handledAnnouncements || {}) };
          if (record) nextMap[key] = record;
          else delete nextMap[key];
          return { ...prev, handledAnnouncements: nextMap };
        });
      }
      notify(handled ? '已標記為「已處理」' : '已移回「待處理」消息');
    },
    [firebaseMode, notify, operatorName]
  );

  const handleToggleAwarded = useCallback(
    (key: string, awarded: boolean) => {
      const record = awarded
        ? { awardedAt: new Date().toISOString(), awardedBy: operatorName || '頒獎組' }
        : null;
      setDb((prev) => {
        if (!prev) return prev;
        const nextMap = { ...(prev.awardedItems || {}) };
        if (record) nextMap[key] = record;
        else delete nextMap[key];
        return { ...prev, awardedItems: nextMap };
      });
      if (firebaseMode) {
        void setAwardedItemFirebase(key, record).catch(() => setSaveState('error'));
      } else {
        updateDb((prev) => {
          const nextMap = { ...(prev.awardedItems || {}) };
          if (record) nextMap[key] = record;
          else delete nextMap[key];
          return { ...prev, awardedItems: nextMap };
        });
      }
      notify(awarded ? '已標記為「已頒獎」🏆' : '已移回「待頒獎」名單');
    },
    [firebaseMode, notify, operatorName]
  );

  // 雨天小王子：切換總開關「啟用雨天計時方案」
  const handleToggleRainyActive = useCallback(
    (active: boolean) => {
      if (!isAdmin) return;
      setDb((prev) =>
        prev
          ? {
              ...prev,
              rainyPlan: {
                active,
                decisions: prev.rainyPlan?.decisions || {},
              },
            }
          : prev
      );
      if (firebaseMode) {
        void setRainyPlanActiveFirebase(active).catch((err) => {
          setSaveErrorDetail((err as Error)?.message || String(err));
          setSaveState('error');
        });
      } else {
        updateDb((prev) => ({
          ...prev,
          rainyPlan: {
            active,
            decisions: prev.rainyPlan?.decisions || {},
          },
        }));
      }
      notify(
        active
          ? '☔ 已啟用雨天計時方案！司令台已顯示「(雨天小王子介入)」'
          : '已關閉雨天計時方案，後續徑賽恢復正常流程'
      );
    },
    [firebaseMode, isAdmin, notify]
  );

  // 雨天小王子：對單一徑賽初賽做出決定（「一鍵晉級決賽」或「以計時成績為決賽成績」）
  const handleDecideRainyEvent = useCallback(
    (
      heatEvent: SportEvent,
      mode: RainyDecisionMode,
      heatRowsScored: LaneResult[],
      finalCode: string | undefined,
      finalRows: LaneResult[] | null
    ) => {
      if (!isAdmin) return;
      const decision = {
        eventCode: heatEvent.code,
        mode,
        decidedAt: new Date().toISOString(),
        decidedBy: operatorName || '雨天小王子',
      };

      setDb((prev) => {
        if (!prev) return prev;
        let nextLanes = [
          ...prev.laneResults.filter((r) => r.eventCode !== heatEvent.code),
          ...heatRowsScored,
        ];
        if (finalCode && finalRows !== null) {
          nextLanes = [...nextLanes.filter((r) => r.eventCode !== finalCode), ...finalRows];
        }
        return {
          ...prev,
          laneResults: nextLanes,
          rainyPlan: {
            active: Boolean(prev.rainyPlan?.active),
            decisions: {
              ...(prev.rainyPlan?.decisions || {}),
              [heatEvent.code]: decision,
            },
          },
        };
      });

      // 儲存初賽重算後的成績（計時決賽時含 1-8 名分數）與決賽名單（晉級或清空取回）
      saveSingleEventResults(heatEvent.code, heatRowsScored);
      if (finalCode && finalRows !== null) {
        saveSingleEventResults(finalCode, finalRows);
      }
      if (firebaseMode) {
        void setRainyDecisionFirebase(heatEvent.code, decision).catch((err) => {
          setSaveErrorDetail((err as Error)?.message || String(err));
          setSaveState('error');
        });
      } else {
        updateDb((prev) => ({
          ...prev,
          rainyPlan: {
            active: Boolean(prev.rainyPlan?.active),
            decisions: {
              ...(prev.rainyPlan?.decisions || {}),
              [heatEvent.code]: decision,
            },
          },
        }));
      }

      notify(
        mode === 'TIMED_FINAL'
          ? `🔵 「${heatEvent.name}」已改為計時決賽（1-8 名計分），已推送至司令台並取消原決賽！`
          : `🟣 「${heatEvent.name}」已一鍵晉級至 ${finalCode || '決賽'}並推送至司令台！`
      );
    },
    [firebaseMode, isAdmin, notify, operatorName]
  );

  // iPad 徑項自動計時：儲存單一組衝線時間並即時推給「徑項 (終點名次)」
  const handleSaveAutoTiming = useCallback(
    async (record: AutoTimingHeatRecord) => {
      setDb((prev) =>
        prev
          ? {
              ...prev,
              autoTiming: {
                ...(prev.autoTiming || {}),
                [record.key]: record,
              },
            }
          : prev
      );
      if (firebaseMode) {
        try {
          await saveAutoTimingHeatFirebase(record);
        } catch (err) {
          setSaveErrorDetail((err as Error)?.message || String(err));
          setSaveState('error');
        }
      } else {
        updateDb((prev) => ({
          ...prev,
          autoTiming: {
            ...(prev.autoTiming || {}),
            [record.key]: record,
          },
        }));
      }
      notify(`已送出自動計時數據（共 ${record.entries.length} 筆）至終點名次組`);
    },
    [firebaseMode, notify]
  );

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError('');
    if (!operatorName.trim()) {
      setLoginError('請輸入您的老師姓名或崗位（用於成績錄入追蹤）');
      return;
    }
    updateOperatorName(operatorName);
    setLoginBusy(true);
    if (firebaseMode) {
      const targetEmail = (defaultTeacherEmail || loginEmail).trim();
      if (!targetEmail) {
        setLoginBusy(false);
        setLoginError('請輸入老師登入電郵地址');
        return;
      }
      const res = await loginFirebaseTeacher(targetEmail, loginPwd);
      setLoginBusy(false);
      if (!res.ok) {
        setLoginError(res.error || '登入失敗');
        return;
      }
      setLoginPwd('');
      return;
    }
    const res = await loginAdmin(loginPwd);
    setLoginBusy(false);
    if (!res.ok) {
      setLoginError(res.error || '登入失敗');
      return;
    }
    setLoginPwd('');
    setAuth((prev) => ({
      authRequired: prev?.authRequired ?? true,
      authenticated: true,
      storageMode: prev?.storageMode,
      schoolName: prev?.schoolName,
      meetTitle: prev?.meetTitle,
    }));
    await bootData();
  };

  const handleLogout = async () => {
    if (firebaseMode) {
      if (presenceRegisteredRef.current) {
        presenceRegisteredRef.current = false;
        await clearStationPresence(sessionIdRef.current);
      }
      await logoutFirebaseTeacher();
      setDb(null);
      return;
    }
    await logoutAdmin();
    setDb(null);
    setAuth((prev) => (prev ? { ...prev, authenticated: false } : prev));
  };

  // 智慧合併雲端最新資料庫：即使游標正停在輸入框，也即時拉入其他老師的新成績，只保護本機未確認的行！
  const syncFromServer = useCallback(async (force = false) => {
    if (!force && (isSavingRef.current || inFlightCountRef.current > 0)) return;
    if (!firebaseMode) {
      const meta = await fetchDbMeta();
      if (!meta || !meta.exists || !meta.updatedAt) return;
      if (!force && lastUpdatedAtRef.current && meta.updatedAt === lastUpdatedAtRef.current) return;
    }

    const fresh = await loadDatabase();
    if (!fresh) return;

    lastUpdatedAtRef.current = fresh.updatedAt || null;
    setDb((cur) => {
      if (!cur) return fresh;
      const localLaneMap = new Map(cur.laneResults.map((r) => [r.id, r]));
      const mergedLaneResults = fresh.laneResults.map((srvRow) => {
        const editSeq = rowEditSeqRef.current.get(srvRow.id) || 0;
        const ackSeq = ackedRowSeqRef.current.get(srvRow.id) || 0;
        const hasPending = pendingRowsByEventRef.current.get(srvRow.eventCode)?.has(srvRow.id);
        if ((editSeq > ackSeq || hasPending) && localLaneMap.has(srvRow.id)) {
          return localLaneMap.get(srvRow.id)!;
        }
        return srvRow;
      });
      return {
        ...fresh,
        laneResults: mergedLaneResults,
      };
    });
  }, []);

  // 多機自動同步：非 Firebase 模式每 3 秒檢查伺服器版本時間戳（Firebase 模式已改由 WebSocket 即時推送）
  useEffect(() => {
    if (firebaseMode) return;
    if (!auth || (auth.authRequired && !auth.authenticated)) return;
    const timer = window.setInterval(() => {
      void syncFromServer(false);
    }, 3000);
    return () => window.clearInterval(timer);
  }, [auth, firebaseMode, syncFromServer]);

  const updateDb = useCallback((updater: (prev: SportsDatabase) => SportsDatabase) => {
    setDb((prev) => {
      if (!prev) return prev;
      const updated = updater(prev);
      const next = { ...updated, updatedAt: new Date().toISOString() };

      // 精準偵測實際被改動的資料區塊（只寫入有變動的區塊，絕不把舊分頁的 students 覆蓋回雲端！）
      const checkKeys: DbSectionKey[] = [
        'config',
        'students',
        'events',
        'entries',
        'programme',
        'laneResults',
        'brokenRecords',
        'serviceTeams',
        'archives',
        'auditLogs',
        'handledAnnouncements',
        'awardedItems',
        'rainyPlan',
        'autoTiming',
      ];
      for (const k of checkKeys) {
        if (updated[k] !== prev[k]) {
          dirtySectionsRef.current.add(k);
        }
      }

      lastUpdatedAtRef.current = next.updatedAt;
      setSaveState('saving');
      isSavingRef.current = true;
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      const doSave = async () => {
        const changedSections = [...dirtySectionsRef.current];
        const res = await saveDatabase(next, {
          includeArchives: archivesLoadedRef.current,
          includeAuditLogs: auditLogsLoadedRef.current,
          changedSections: changedSections.length > 0 ? changedSections : undefined,
        });
        isSavingRef.current = false;
        if (res.ok) {
          dirtySectionsRef.current.clear();
          pendingRetryFnRef.current = null;
          setSaveErrorDetail(null);
          setSaveState('saved');
        } else {
          pendingRetryFnRef.current = doSave;
          setSaveErrorDetail(res.error || null);
          setSaveState('error');
        }
      };
      saveTimerRef.current = window.setTimeout(doSave, 250);
      return next;
    });
  }, []);

  // 行級別原子儲存（專為多人同時輸入同一項目設計）：
  // 1. 只送出有變動的單一／數筆運動員 row，不覆蓋同項目中其他老師剛改的學生
  // 2. 記錄每行 seq 版本，若伺服器回應回來時該行已被老師繼續打字改新，絕不把輸入框覆蓋回舊字！
  const patchEventRows = useCallback(
    (eventCode: string, changedRows: LaneResult[], allLocalEventRows: LaneResult[], immediate = false) => {
      const currentOp = operatorName.trim() || '未具名老師';
      lastLocalEditTimeRef.current = Date.now();

      // 遞增受影響 row 的版本號並暫存至待送隊列
      const sentSeqs = new Map<string, number>();
      if (!pendingRowsByEventRef.current.has(eventCode)) {
        pendingRowsByEventRef.current.set(eventCode, new Map());
      }
      const evPending = pendingRowsByEventRef.current.get(eventCode)!;
      for (const r of changedRows) {
        const nextSeq = (rowEditSeqRef.current.get(r.id) || 0) + 1;
        rowEditSeqRef.current.set(r.id, nextSeq);
        sentSeqs.set(r.id, nextSeq);
        evPending.set(r.id, r);
      }

      // 立即更新本地畫面（打字零延遲）
      setDb((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          laneResults: [
            ...prev.laneResults.filter((r) => r.eventCode !== eventCode),
            ...allLocalEventRows,
          ],
        };
      });
      setSaveState('saving');

      const existingTimer = rowTimersByEventRef.current.get(eventCode);
      if (existingTimer) window.clearTimeout(existingTimer);

      const flush = async () => {
        rowTimersByEventRef.current.delete(eventCode);
        const batchMap = pendingRowsByEventRef.current.get(eventCode);
        if (!batchMap || batchMap.size === 0) return;

        const batchRows = [...batchMap.values()];
        const batchSeqSnapshot = new Map<string, number>();
        for (const r of batchRows) {
          batchSeqSnapshot.set(r.id, rowEditSeqRef.current.get(r.id) || 0);
        }
        // 清空待送隊列（若之後又打字會再產生新批次）
        pendingRowsByEventRef.current.delete(eventCode);

        inFlightCountRef.current += 1;
        const doSend = async () => {
          let res: {
            ok: boolean;
            updatedAt?: string;
            laneResults?: LaneResult[];
            newLogs?: SportsDatabase['auditLogs'];
          };
          if (firebaseMode) {
            try {
              const snapshot = dbRef.current;
              const prevEventRows = (snapshot?.laneResults || []).filter(
                (r) => r.eventCode === eventCode
              );
              const ev = snapshot?.events.find((e) => e.code === eventCode);
              const fbRes = await patchEventRowsFirebase(
                eventCode,
                batchRows,
                prevEventRows,
                ev,
                currentOp,
                snapshot?.config.publicPortalEnabled !== false
              );
              res = {
                ok: fbRes.ok,
                updatedAt: fbRes.updatedAt,
                newLogs: fbRes.newLogs,
              };
            } catch {
              res = { ok: false };
            }
          } else {
            res = await patchEventRowsAtomic(eventCode, batchRows, currentOp);
          }
          inFlightCountRef.current = Math.max(0, inFlightCountRef.current - 1);
          if (res.ok) {
            if (res.updatedAt) lastUpdatedAtRef.current = res.updatedAt;
            // 標記本批次所有 row 的已確認版本號
            for (const [rid, seq] of batchSeqSnapshot.entries()) {
              const prevAck = ackedRowSeqRef.current.get(rid) || 0;
              if (seq > prevAck) ackedRowSeqRef.current.set(rid, seq);
            }
            if (res.laneResults || (res.newLogs && res.newLogs.length > 0)) {
              setDb((cur) => {
                if (!cur) return cur;
                let nextLaneResults = cur.laneResults;
                if (res.laneResults) {
                  // 嚴格合併：只要任一 row 仍有「尚未被伺服器確認的本地編輯」(editSeq > ackedSeq)，
                  // 就絕對保留本地值，絕不會出現「短暫消失再出現」！
                  const localById = new Map(
                    cur.laneResults.filter((r) => r.eventCode === eventCode).map((r) => [r.id, r])
                  );
                  const mergedEventRows = res.laneResults.map((srvRow) => {
                    const editSeq = rowEditSeqRef.current.get(srvRow.id) || 0;
                    const ackSeq = ackedRowSeqRef.current.get(srvRow.id) || 0;
                    const isUnacked =
                      editSeq > ackSeq ||
                      pendingRowsByEventRef.current.get(eventCode)?.has(srvRow.id);
                    if (isUnacked && localById.has(srvRow.id)) {
                      return localById.get(srvRow.id)!;
                    }
                    return srvRow;
                  });
                  nextLaneResults = [
                    ...cur.laneResults.filter((r) => r.eventCode !== eventCode),
                    ...mergedEventRows,
                  ];
                }
                return {
                  ...cur,
                  laneResults: nextLaneResults,
                  auditLogs:
                    res.newLogs && res.newLogs.length > 0
                      ? [...res.newLogs, ...(cur.auditLogs || [])].slice(0, 1000)
                      : cur.auditLogs,
                };
              });
            }
            pendingRetryFnRef.current = null;
            if (inFlightCountRef.current === 0 && pendingRowsByEventRef.current.size === 0) {
              setSaveState('saved');
            }
          } else {
            pendingRetryFnRef.current = async () => {
              inFlightCountRef.current += 1;
              await doSend();
            };
            setSaveState('error');
          }
        };
        // 依序排隊送出，確保連打多筆時嚴格按順序寫入與確認
        sendQueueRef.current = sendQueueRef.current.then(doSend, doSend);
        await sendQueueRef.current;
      };

      if (immediate) {
        void flush();
      } else {
        const t = window.setTimeout(() => {
          void flush();
        }, 550);
        rowTimersByEventRef.current.set(eventCode, t);
      }
    },
    [operatorName]
  );

  // 單一項目整組替換（用於晉級決賽等產生全新名單之操作）
  const saveSingleEventResults = useCallback(
    (eventCode: string, nextEventRows: LaneResult[]) => {
      const currentOp = operatorName.trim() || '未具名老師';
      setDb((prev) => {
        if (!prev) return prev;
        const next: SportsDatabase = {
          ...prev,
          updatedAt: new Date().toISOString(),
          laneResults: [
            ...prev.laneResults.filter((r) => r.eventCode !== eventCode),
            ...nextEventRows,
          ],
        };
        lastUpdatedAtRef.current = next.updatedAt;
        setSaveState('saving');
        isSavingRef.current = true;
        if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
        const doSave = async () => {
          let res: {
            ok: boolean;
            updatedAt?: string;
            laneResults?: LaneResult[];
            newLogs?: SportsDatabase['auditLogs'];
          };
          if (firebaseMode) {
            try {
              const prevEventRows = prev.laneResults.filter((r) => r.eventCode === eventCode);
              const ev = prev.events.find((e) => e.code === eventCode);
              const fbRes = await replaceEventResultsFirebase(
                eventCode,
                nextEventRows,
                prevEventRows,
                ev,
                currentOp,
                prev.config.publicPortalEnabled !== false
              );
              res = {
                ok: fbRes.ok,
                updatedAt: fbRes.updatedAt,
                laneResults: fbRes.stampedRows,
                newLogs: fbRes.newLogs,
              };
            } catch {
              res = { ok: false };
            }
          } else {
            res = await saveEventResultsAtomic(eventCode, nextEventRows, currentOp);
          }
          isSavingRef.current = false;
          if (res.ok) {
            if (res.updatedAt) lastUpdatedAtRef.current = res.updatedAt;
            if (res.laneResults || (res.newLogs && res.newLogs.length > 0)) {
              setDb((cur) => {
                if (!cur) return cur;
                return {
                  ...cur,
                  laneResults: res.laneResults
                    ? [...cur.laneResults.filter((r) => r.eventCode !== eventCode), ...res.laneResults]
                    : cur.laneResults,
                  auditLogs:
                    res.newLogs && res.newLogs.length > 0
                      ? [...res.newLogs, ...(cur.auditLogs || [])].slice(0, 1000)
                      : cur.auditLogs,
                };
              });
            }
            pendingRetryFnRef.current = null;
            setSaveState('saved');
          } else {
            pendingRetryFnRef.current = doSave;
            setSaveState('error');
          }
        };
        saveTimerRef.current = window.setTimeout(doSave, 200);
        return next;
      });
    },
    [operatorName]
  );

  // 報名系統單筆原子增刪：多位班主任同時幫不同班級報名時絕不互蓋
  const handleMutateEntries = useCallback(
    (ops: { add?: EntryRecord[]; remove?: Array<{ studentId: string; eventCode: string }> }) => {
      const addList = ops.add || [];
      const removeList = ops.remove || [];
      const removeSet = new Set(removeList.map((r) => `${r.studentId}__${r.eventCode}`));

      setDb((prev) => {
        if (!prev) return prev;
        const kept = prev.entries.filter(
          (e) => !removeSet.has(`${e.studentId}__${e.eventCode}`)
        );
        const existingKeys = new Set(kept.map((e) => `${e.studentId}__${e.eventCode}`));
        const toAdd = addList.filter((a) => !existingKeys.has(`${a.studentId}__${a.eventCode}`));
        return {
          ...prev,
          updatedAt: new Date().toISOString(),
          entries: [...kept, ...toAdd],
        };
      });

      setSaveState('saving');
      isSavingRef.current = true;
      const doMutate = async () => {
        let res: { ok: boolean; updatedAt?: string; entries?: EntryRecord[] };
        if (firebaseMode) {
          try {
            res = await mutateEntriesFirebase(ops);
          } catch {
            res = { ok: false };
          }
        } else {
          res = await mutateEntriesAtomic(ops);
        }
        isSavingRef.current = false;
        if (res.ok) {
          if (res.updatedAt) lastUpdatedAtRef.current = res.updatedAt;
          if (res.entries) {
            setDb((cur) => (cur ? { ...cur, entries: res.entries! } : cur));
          }
          pendingRetryFnRef.current = null;
          setSaveState('saved');
        } else {
          pendingRetryFnRef.current = doMutate;
          setSaveState('error');
        }
      };
      void doMutate();
    },
    []
  );

  const visibleNavItems = isAdmin
    ? NAV_ITEMS
    : NAV_ITEMS.filter((item) => TEACHER_ALLOWED_PAGES.has(item.key));

  const safeSetPage = useCallback(
    (nextPage: PageKey) => {
      if (!isAdmin && !TEACHER_ALLOWED_PAGES.has(nextPage)) {
        notify('此頁面僅限管理員帳號存取');
        return;
      }
      setPage(nextPage);
    },
    [isAdmin, notify]
  );

  // 若非管理員目前停留在受限頁面，自動導回總覽主頁
  useEffect(() => {
    if (!isAdmin && !TEACHER_ALLOWED_PAGES.has(page)) {
      setPage('dashboard');
    }
  }, [isAdmin, page]);

  const activeLogoUrl = (db?.config?.schoolLogoUrl || '').trim() || DEFAULT_SCHOOL_LOGO_URL;
  useEffect(() => {
    setLogoImgError(false);
  }, [activeLogoUrl]);

  if (!auth) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        正在連線至小學陸運會管理系統...
      </div>
    );
  }

  if (auth.authRequired && !auth.authenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-gradient-to-br from-teal-900 via-slate-900 to-slate-950 p-4">
        <form
          onSubmit={handleLoginSubmit}
          className="w-full max-w-md rounded-3xl border border-white/10 bg-white p-8 shadow-2xl"
        >
          <div className="mb-6 text-center">
            {!logoImgError ? (
              <div className="mx-auto flex h-20 w-20 items-center justify-center overflow-hidden rounded-2xl border border-slate-100 bg-white p-1.5 shadow-md">
                <img
                  src={activeLogoUrl}
                  alt="學校校徽"
                  onError={() => setLogoImgError(true)}
                  className="h-full w-full object-contain"
                />
              </div>
            ) : (
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-600 text-white shadow-md">
                <Lock className="h-7 w-7" />
              </div>
            )}
            <div className="mt-4 text-xs font-bold tracking-wider text-teal-700">
              {auth.schoolName || '小學陸運會綜合管理系統'}
            </div>
            <h1 className="mt-1 text-2xl font-extrabold text-slate-900">老師安全登入</h1>
            <p className="mt-1.5 text-xs text-slate-500">
              為保護學生個人資料與比賽成績，請輸入管理員密碼進入系統
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                老師姓名 / 崗位（必填，用於成績錄入追蹤）
              </label>
              <input
                type="text"
                autoFocus
                required
                placeholder="例如：陳老師（終點計時）"
                value={operatorName}
                onChange={(e) => setOperatorName(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            {firebaseMode && !defaultTeacherEmail && (
              <div>
                <label className="mb-1.5 block text-xs font-semibold text-slate-700">
                  老師登入電郵（Firebase Auth）
                </label>
                <input
                  type="email"
                  required
                  placeholder="teacher@school.edu.hk"
                  value={loginEmail}
                  onChange={(e) => setLoginEmail(e.target.value)}
                  className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:border-blue-500 focus:outline-none"
                />
              </div>
            )}
            <div>
              <label className="mb-1.5 block text-xs font-semibold text-slate-700">老師登入密碼</label>
              <input
                type="password"
                required
                placeholder="請輸入密碼"
                value={loginPwd}
                onChange={(e) => setLoginPwd(e.target.value)}
                className="w-full rounded-xl border border-slate-300 px-4 py-3 text-sm focus:border-blue-500 focus:outline-none"
              />
            </div>
            {loginError && (
              <div className="rounded-xl bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700">
                {loginError}
              </div>
            )}
            <button
              type="submit"
              disabled={loginBusy}
              className="w-full rounded-xl bg-teal-600 py-3 text-sm font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-60"
            >
              {loginBusy ? '正在驗證...' : '登入陸運會管理系統'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  if (!db) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 text-slate-600">
        正在載入小學陸運會管理系統...
      </div>
    );
  }

  if (mobileMode) {
    return (
      <>
        <MobileEntryView
          db={db}
          isAdmin={isAdmin}
          operatorName={operatorName}
          selectedRole={selectedRole}
          onSelectRole={setSelectedRole}
          saveState={saveState}
          online={firebaseMode ? firebaseOnline : true}
          onChangeOperatorName={updateOperatorName}
          onPatchEventRows={patchEventRows}
          onToggleAnnouncementHandled={handleToggleAnnouncementHandled}
          onToggleAwarded={handleToggleAwarded}
          onToggleRainyActive={handleToggleRainyActive}
          onDecideRainyEvent={handleDecideRainyEvent}
          onSaveAutoTiming={handleSaveAutoTiming}
          stationPresence={stationPresence}
          presenceError={presenceError}
          overviewLiveSync={overviewLiveSync}
          onToggleOverviewLiveSync={() => setOverviewLiveSync((v) => !v)}
          onRefreshAllLanes={handleRefreshAllLanes}
          onActiveEventChange={setActiveEventCode}
          onExitMobileMode={() => setMobileMode(false)}
          onLogout={auth.authRequired ? handleLogout : undefined}
          onNotify={notify}
        />
        {toast && (
          <div className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-xl">
            <CheckCircle2 className="h-4 w-4 text-teal-400" />
            {toast}
          </div>
        )}
      </>
    );
  }

  return (
    <div className="flex min-h-screen flex-col bg-slate-50 md:flex-row">
      {/* 側邊導覽列（支援手動隱藏，列印時隱藏） */}
      {sidebarOpen && (
        <aside className="no-print w-full shrink-0 border-b border-slate-200 bg-white md:w-64 md:border-b-0 md:border-r">
          <div className="flex h-full flex-col">
            <div className="border-b border-slate-100 p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  {!logoImgError ? (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-200 bg-white p-1 shadow-xs">
                      <img
                        src={activeLogoUrl}
                        alt="學校校徽"
                        onError={() => setLogoImgError(true)}
                        className="h-full w-full object-contain"
                      />
                    </div>
                  ) : (
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-600 text-white shadow-sm">
                      <Trophy className="h-5 w-5" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <div className="truncate text-sm font-extrabold text-slate-900">
                      小學陸運會系統
                    </div>
                    <div className="truncate text-[11px] text-slate-500">
                      {db.config.schoolName}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={toggleSidebar}
                  title="隱藏左側選單"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-teal-50 hover:text-teal-700"
                >
                  <PanelLeftClose className="h-4 w-4" />
                </button>
              </div>
              <button
                type="button"
                onClick={() => setMobileMode(true)}
                className="mt-3 inline-flex w-full items-center justify-center gap-1.5 rounded-xl bg-teal-50 px-3 py-2 text-xs font-bold text-teal-800 ring-1 ring-teal-200 transition hover:bg-teal-100"
              >
                <Smartphone className="h-3.5 w-3.5" /> 一鍵切換手機錄入模式
              </button>
            </div>

            <nav className="flex gap-1 overflow-x-auto p-3 md:flex-1 md:flex-col md:overflow-visible">
              {visibleNavItems.map((item) => {
                const Icon = item.icon;
                const active = page === item.key;
                return (
                  <button
                    key={item.key}
                    onClick={() => safeSetPage(item.key)}
                    className={`flex shrink-0 items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                      active
                        ? 'bg-teal-600 text-white shadow-sm'
                        : 'text-slate-600 hover:bg-teal-50/70 hover:text-teal-900'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="hidden border-t border-slate-100 p-4 text-xs text-slate-500 md:block">
              <div
                className={`flex items-center gap-1.5 font-medium ${
                  saveState === 'error' ? 'text-red-600' : 'text-teal-700'
                }`}
              >
                {saveState === 'error' ? (
                  <AlertTriangle className="h-3.5 w-3.5" />
                ) : (
                  <CheckCircle2 className="h-3.5 w-3.5" />
                )}
                {saveState === 'saving'
                  ? '正在同步至雲端...'
                  : saveState === 'error'
                    ? '同步失敗，請按重試'
                    : '資料已自動安全儲存'}
              </div>
              {firebaseMode ? (
                <div
                  className={`mt-1 flex items-center gap-1.5 text-[11px] font-bold ${
                    firebaseOnline ? 'text-emerald-700' : 'text-amber-600'
                  }`}
                >
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    {firebaseOnline && (
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    )}
                    <span
                      className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                        firebaseOnline ? 'bg-emerald-500' : 'bg-amber-500'
                      }`}
                    />
                  </span>
                  {firebaseOnline ? '即時同步中（雲端已連線）' : '離線暫存中（恢復連線自動同步）'}
                </div>
              ) : serverInfo?.storageMode === 'postgres' ? (
                <div className="mt-1 flex items-center gap-1.5 text-[11px] font-bold text-emerald-700">
                  <span className="relative flex h-2.5 w-2.5 shrink-0">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                  </span>
                  即時同步中（雲端資料庫）
                </div>
              ) : null}
              <div className="mt-2 flex items-center justify-between rounded-lg bg-slate-100 px-2.5 py-1.5 text-[11px]">
                <span className="truncate font-semibold text-slate-700">
                  操作者：{operatorName || '未填姓名'}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    const next = window.prompt('請輸入目前操作老師姓名或崗位（如：陳老師-跳遠）：', operatorName);
                    if (next !== null && next.trim()) {
                      updateOperatorName(next);
                      notify(`已切換目前操作者為：${next.trim()}`);
                    }
                  }}
                  className="ml-1 shrink-0 font-bold text-teal-700 hover:underline"
                >
                  切換
                </button>
              </div>
              <div className="mt-1.5 text-[11px] text-slate-400">
                {db.config.schoolYear} · {db.config.meetTitle}
              </div>
              <div className="mt-2 flex items-center justify-between gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    void syncFromServer(true).then(() => notify('已同步雲端最新資料'));
                  }}
                  className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50 py-1.5 text-[11px] font-bold text-teal-700 hover:bg-teal-100"
                >
                  <RefreshCw className="h-3 w-3" /> 立即同步
                </button>
                {auth.authRequired && (
                  <button
                    onClick={handleLogout}
                    className="inline-flex flex-1 items-center justify-center gap-1 rounded-lg border border-slate-200 py-1.5 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                  >
                    <LogOut className="h-3 w-3" /> 登出
                  </button>
                )}
              </div>
            </div>
          </div>
        </aside>
      )}

      {/* 主內容區 */}
      <main className="flex-1 overflow-auto p-4 md:p-6">
        <div className="mx-auto max-w-7xl">
          {/* 頂部快捷列：選單開關 + 手機錄入一鍵切換 */}
          <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {!sidebarOpen && (
                <button
                  type="button"
                  onClick={toggleSidebar}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-200 bg-white px-3 py-1.5 text-xs font-bold text-teal-800 shadow-xs hover:bg-teal-50"
                >
                  <PanelLeftOpen className="h-4 w-4" /> 展開選單
                </button>
              )}
              <button
                type="button"
                onClick={() => setMobileMode(true)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:bg-teal-700"
              >
                <Smartphone className="h-3.5 w-3.5" /> 手機錄入模式
              </button>
            </div>
            <div className="flex items-center gap-2.5 text-xs">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-bold ${
                  firebaseMode && !firebaseOnline
                    ? 'bg-amber-100 text-amber-800'
                    : saveState === 'error'
                      ? 'bg-red-100 text-red-700'
                      : 'bg-emerald-100 text-emerald-800'
                }`}
              >
                <span className="relative flex h-2.5 w-2.5">
                  {(!firebaseMode || firebaseOnline) && saveState !== 'error' && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                  )}
                  <span
                    className={`relative inline-flex h-2.5 w-2.5 rounded-full ${
                      firebaseMode && !firebaseOnline
                        ? 'bg-amber-500'
                        : saveState === 'error'
                          ? 'bg-red-500'
                          : 'bg-emerald-500'
                    }`}
                  />
                </span>
                {firebaseMode && !firebaseOnline
                  ? '離線暫存中'
                  : saveState === 'saving'
                    ? '同步中...'
                    : saveState === 'error'
                      ? '待重試'
                      : '即時同步中'}
              </span>
              {!sidebarOpen && (
                <span className="text-slate-500">· {operatorName || '未填姓名'}</span>
              )}
            </div>
          </div>
          {saveState === 'error' && (
            <div className="no-print mb-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border-2 border-red-400 bg-red-50 px-4 py-3 text-sm text-red-900 shadow-sm">
              <div className="flex items-start gap-2 font-bold">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
                <div>
                  {saveErrorDetail && /permission/i.test(saveErrorDetail) ? (
                    <>
                      權限不足（Firebase 拒絕寫入）：目前登入帳號為{' '}
                      <span className="font-mono underline">{currentUserEmail || '未知'}</span>
                      ，修改學生名單／系統設定僅限管理員帳號（admin@bcklas.edu.hk、ckysams@bcklas.edu.hk 或
                      lwysams@bcklas.edu.hk）操作！
                    </>
                  ) : (
                    <>
                      同步至雲端失敗！{saveErrorDetail ? `（原因：${saveErrorDetail}）` : '請待訊號恢復後按右側按鈕重試。'}
                    </>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSaveState('saving');
                  if (pendingRetryFnRef.current) {
                    void pendingRetryFnRef.current();
                  } else if (db) {
                    void saveDatabase(db, {
                      includeArchives: archivesLoadedRef.current,
                      includeAuditLogs: auditLogsLoadedRef.current,
                    }).then((r) => {
                      setSaveErrorDetail(r.error || null);
                      setSaveState(r.ok ? 'saved' : 'error');
                    });
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-4 py-1.5 text-xs font-bold text-white hover:bg-red-700"
              >
                <RefreshCw className="h-3.5 w-3.5" /> 立即重試儲存
              </button>
            </div>
          )}
          {page === 'dashboard' && (
            <DashboardPage db={db} serverInfo={serverInfo} onNavigate={safeSetPage} />
          )}
          {page === 'setup' && (
            <SetupPage
              db={db}
              serverInfo={serverInfo}
              isAdmin={isAdmin}
              currentUserEmail={currentUserEmail}
              onUpdateDb={updateDb}
              onRefreshServerInfo={refreshServerInfo}
              onNotify={notify}
            />
          )}
          {page === 'students' && (
            <StudentsPage db={db} onUpdateDb={updateDb} onNotify={notify} />
          )}
          {page === 'events' && (
            <EventsPage db={db} onUpdateDb={updateDb} onNotify={notify} />
          )}
          {page === 'entries' && (
            <EntriesPage
              db={db}
              onUpdateDb={updateDb}
              onMutateEntries={handleMutateEntries}
              onNotify={notify}
            />
          )}
          {page === 'programme' && (
            <ProgrammePage
              db={db}
              onUpdateDb={updateDb}
              onSaveEventResults={saveSingleEventResults}
              onNotify={notify}
            />
          )}
          {(page === 'results' || page === 'marshalling') && (
            <ResultsPage
              db={db}
              isAdmin={isAdmin}
              operatorName={operatorName}
              selectedRole={selectedRole}
              onSelectRole={setSelectedRole}
              onChangeOperatorName={updateOperatorName}
              onUpdateDb={updateDb}
              onSaveEventResults={saveSingleEventResults}
              onPatchEventRows={patchEventRows}
              onToggleAnnouncementHandled={handleToggleAnnouncementHandled}
              onToggleAwarded={handleToggleAwarded}
              onToggleRainyActive={handleToggleRainyActive}
              onDecideRainyEvent={handleDecideRainyEvent}
              onSaveAutoTiming={handleSaveAutoTiming}
              stationPresence={stationPresence}
              presenceError={presenceError}
              overviewLiveSync={overviewLiveSync}
              onToggleOverviewLiveSync={() => setOverviewLiveSync((v) => !v)}
              onRefreshAllLanes={handleRefreshAllLanes}
              onActiveEventChange={setActiveEventCode}
              onLoadAuditLogs={handleLoadAuditLogs}
              onNotify={notify}
            />
          )}
          {page === 'championships' && <ChampionshipsPage db={db} />}
          {page === 'portfolio' && (
            <PortfolioPage
              db={db}
              onUpdateDb={updateDb}
              onRefreshServerInfo={refreshServerInfo}
              onNotify={notify}
            />
          )}
          {page === 'print' && (
            <PrintCenterPage db={db} isAdmin={isAdmin} onUpdateDb={updateDb} onNotify={notify} />
          )}
        </div>
      </main>

      {/* 通知提示條 */}
      {toast && (
        <div className="no-print fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl bg-slate-900 px-4 py-3 text-sm font-medium text-white shadow-xl">
          <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          {toast}
        </div>
      )}
    </div>
  );
}
