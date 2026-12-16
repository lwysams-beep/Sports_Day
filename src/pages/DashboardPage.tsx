import React, { useEffect, useMemo, useState } from 'react';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Award,
  Calendar,
  ClipboardCheck,
  Copy,
  ExternalLink,
  Flame,
  Flag,
  Printer,
  QrCode,
  Settings,
  Trophy,
  UserCheck,
  Users,
  Wifi,
} from 'lucide-react';
import type { SportsDatabase } from '../types.ts';
import type { ServerInfo } from '../api.ts';
import { computeStandings } from '../engine/sportsEngine.ts';

export type PageKey =
  | 'dashboard'
  | 'setup'
  | 'students'
  | 'events'
  | 'entries'
  | 'programme'
  | 'marshalling'
  | 'results'
  | 'championships'
  | 'portfolio'
  | 'print';

interface DashboardPageProps {
  db: SportsDatabase;
  serverInfo: ServerInfo | null;
  onNavigate: (page: PageKey) => void;
}

export const DashboardPage: React.FC<DashboardPageProps> = ({ db, serverInfo, onNavigate }) => {
  const standings = useMemo(() => computeStandings(db), [db]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [copiedQr, setCopiedQr] = useState(false);

  const publicUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?public=1`;
  }, []);

  useEffect(() => {
    if (!publicUrl) return;
    QRCode.toDataURL(publicUrl, { width: 260, margin: 1 })
      .then(setQrDataUrl)
      .catch(() => {});
  }, [publicUrl]);

  const handleCopyPublicUrl = () => {
    if (!publicUrl) return;
    navigator.clipboard?.writeText(publicUrl);
    setCopiedQr(true);
    window.setTimeout(() => setCopiedQr(false), 2000);
  };

  const handlePrintQrPoster = () => {
    const win = window.open('', '_blank', 'width=800,height=950');
    if (!win) return;
    win.document.write(`<!doctype html><html lang="zh-Hant-HK"><head><meta charset="utf-8" /><title>家長即時查詢 QR Code 海報</title>
      <style>
        body { font-family: "Microsoft JhengHei", "PingFang HK", sans-serif; text-align: center; padding: 36px; color: #0f172a; }
        .box { border: 4px solid #1d4ed8; border-radius: 24px; padding: 40px 28px; max-width: 620px; margin: 0 auto; }
        h1 { font-size: 28px; margin: 0 0 8px; }
        h2 { font-size: 22px; color: #1d4ed8; margin: 0 0 20px; }
        img { width: 320px; height: 320px; margin: 16px auto; display: block; }
        p { font-size: 18px; line-height: 1.7; margin: 12px 0; }
        .url { font-family: monospace; font-size: 13px; color: #475569; word-break: break-all; margin-top: 18px; }
      </style></head><body>
      <div class="box">
        <h1>${db.config.schoolName}</h1>
        <h2>${db.config.meetTitle} (${db.config.schoolYear})</h2>
        <p><strong>📱 家長掃描 QR Code（免登入）</strong><br/>即時查詢子女比賽時間、組別線道及最新班際成績！</p>
        <img src="${qrDataUrl}" alt="QR Code" />
        <p style="font-size:15px;color:#334155;">打開手機相機掃描上方二維碼即可使用</p>
        <div class="url">${publicUrl}</div>
      </div>
      <script>window.onload = function() { window.print(); };</script>
      </body></html>`);
    win.document.close();
  };

  const completedLanes = db.laneResults.filter((r) => r.status !== '').length;
  const totalLanes = db.laneResults.length;
  const progressPct = totalLanes > 0 ? Math.round((completedLanes / totalLanes) * 100) : 0;

  const workflowSteps: Array<{
    step: number;
    title: string;
    desc: string;
    page: PageKey;
    icon: React.ElementType;
    stat: string;
  }> = [
    {
      step: 1,
      title: '系統與計分設定',
      desc: '設定學校名稱、屆數、跑道數及計分規則',
      page: 'setup',
      icon: Settings,
      stat: `${db.config.numLanes} 線道`,
    },
    {
      step: 2,
      title: '匯入學生名單',
      desc: '支援 WebSAMS CSV 或舊 CAPS STUDENT.DBF',
      page: 'students',
      icon: Users,
      stat: `${db.students.length} 名學生`,
    },
    {
      step: 3,
      title: '項目與大會紀錄',
      desc: '管理 60m/100m、跳遠、擲球、班際接力與紀錄',
      page: 'events',
      icon: Flag,
      stat: `${db.events.length} 個項目`,
    },
    {
      step: 4,
      title: '學生報名管理',
      desc: '班級矩陣勾選、自動檢查限項或開啟網上報名',
      page: 'entries',
      icon: ClipboardCheck,
      stat: `${db.entries.length} 人次報名`,
    },
    {
      step: 5,
      title: '賽程與自動分組',
      desc: '一鍵均勻分組分散同班、初賽一鍵晉級決賽',
      page: 'programme',
      icon: Calendar,
      stat: `${db.programme.length} 個賽程`,
    },
    {
      step: 6,
      title: '錄入成績與即時計分',
      desc: '支援徑賽時間、田賽三次試跳、自動破紀錄提示',
      page: 'results',
      icon: Award,
      stat: `進度 ${progressPct}%`,
    },
  ];

  return (
    <div className="space-y-6">
      {/* 歡迎橫幅 */}
      <div className="rounded-3xl bg-gradient-to-br from-teal-600 via-teal-700 to-slate-900 p-7 text-white shadow-lg">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full bg-white/15 px-3 py-1 text-xs font-semibold text-teal-100">
              香港小學陸運會綜合管理系統 · 現代版 CAPS
            </div>
            <h1 className="mt-3 text-3xl font-extrabold tracking-tight">
              {db.config.schoolName} — {db.config.meetTitle}
            </h1>
            <p className="mt-1.5 text-sm text-teal-100/90">
              學年：{db.config.schoolYear}　｜　日期：{db.config.heatsDate}　｜　場地：{db.config.venue}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onNavigate('championships')}
              className="inline-flex items-center gap-2 rounded-xl bg-amber-400 px-4 py-2.5 text-sm font-bold text-slate-950 shadow-sm hover:bg-amber-300"
            >
              <Trophy className="h-4 w-4" /> 即時冠軍榜 / 大螢幕
            </button>
            <button
              onClick={() => onNavigate('print')}
              className="inline-flex items-center gap-2 rounded-xl bg-white/15 px-4 py-2.5 text-sm font-semibold text-white backdrop-blur hover:bg-white/25"
            >
              <Printer className="h-4 w-4" /> 製作場刊與列印裁判紙
            </button>
          </div>
        </div>

        {/* 關鍵指標 */}
        <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
          <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
            <div className="text-xs text-teal-100">全校學生人數</div>
            <div className="mt-1 text-2xl font-black">{db.students.length}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
            <div className="text-xs text-teal-100">已報名人次</div>
            <div className="mt-1 text-2xl font-black">{db.entries.length}</div>
          </div>
          <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
            <div className="text-xs text-teal-100">成績錄入進度</div>
            <div className="mt-1 text-2xl font-black">
              {progressPct}% <span className="text-xs font-normal text-teal-100">({completedLanes}/{totalLanes})</span>
            </div>
          </div>
          <div className="rounded-2xl bg-white/10 p-4 backdrop-blur">
            <div className="text-xs text-teal-100">本屆破紀錄數</div>
            <div className="mt-1 flex items-center gap-1.5 text-2xl font-black text-amber-300">
              <Flame className="h-5 w-5" /> {standings.newRecordResults.length}
            </div>
          </div>
        </div>
      </div>

      {/* 運動會 6 步工作流程 */}
      <div>
        <h2 className="mb-3 text-base font-bold text-slate-800">陸運會籌備與現場操作流程</h2>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          {workflowSteps.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.step}
                onClick={() => onNavigate(s.page)}
                className="group flex flex-col justify-between rounded-2xl border border-slate-200 bg-white p-5 text-left shadow-sm transition hover:border-teal-400 hover:shadow-md"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl bg-teal-50 text-teal-700 group-hover:bg-teal-600 group-hover:text-white transition">
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-bold text-slate-600">
                      {s.stat}
                    </span>
                  </div>
                  <h3 className="mt-3 text-base font-bold text-slate-900">
                    {s.step}. {s.title}
                  </h3>
                  <p className="mt-1 text-xs leading-relaxed text-slate-500">{s.desc}</p>
                </div>
                <div className="mt-4 inline-flex items-center gap-1 text-xs font-semibold text-teal-600">
                  前往操作 <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-1" />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 即時班際領先 + 多機連線提示 */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-base font-bold text-slate-800">班際總分前 5 名（即時）</h3>
            <button
              onClick={() => onNavigate('championships')}
              className="text-xs font-semibold text-teal-600 hover:underline"
            >
              查看完整榜單 →
            </button>
          </div>
          <div className="space-y-2">
            {standings.classStandings.slice(0, 5).map((c, idx) => (
              <div
                key={c.className}
                className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-2.5 text-sm"
              >
                <div className="flex items-center gap-3">
                  <span className="font-black text-amber-600">#{idx + 1}</span>
                  <span className="font-bold text-slate-900">{c.className} 班</span>
                  <span className="text-xs text-slate-500">
                    🥇{c.gold} 🥈{c.silver} 🥉{c.bronze}
                  </span>
                </div>
                <span className="font-mono font-extrabold text-teal-700">{c.totalScore} 分</span>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-teal-200 bg-teal-50/50 p-5 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div className="flex-1">
              <h3 className="flex items-center gap-2 text-base font-bold text-teal-950">
                <QrCode className="h-5 w-5 text-teal-600" /> 家長看台 QR Code 唯讀查詢頁
              </h3>
              <p className="mt-1.5 text-xs leading-relaxed text-teal-900/80">
                家長用手機掃碼即可<strong>免密碼</strong>查詢子女的比賽時間、組別線道、是否已檢錄報到及即時班際總分（只讀不改、隱藏私隱）。
              </p>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={handlePrintQrPoster}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-teal-700"
                >
                  <Printer className="h-3.5 w-3.5" /> 列印 A4 看台海報
                </button>
                <button
                  type="button"
                  onClick={handleCopyPublicUrl}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-teal-300 bg-white px-3 py-2 text-xs font-semibold text-teal-800 hover:bg-teal-50"
                >
                  <Copy className="h-3.5 w-3.5" /> {copiedQr ? '已複製網址！' : '複製網址'}
                </button>
                <a
                  href={publicUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  預覽 <ExternalLink className="h-3 w-3" />
                </a>
                <button
                  type="button"
                  onClick={() => onNavigate('marshalling')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-xs font-bold text-white hover:bg-emerald-700"
                >
                  <UserCheck className="h-3.5 w-3.5" /> 開啟檢錄手機點名
                </button>
              </div>
            </div>
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt="家長查詢 QR Code"
                className="h-28 w-28 shrink-0 rounded-xl border border-blue-200 bg-white p-1.5 shadow-xs"
              />
            )}
          </div>
          {serverInfo && serverInfo.lanIps.length > 0 && (
            <div className="mt-3 flex items-center gap-1.5 border-t border-blue-200/70 pt-2.5 text-[11px] text-blue-800">
              <Wifi className="h-3.5 w-3.5" />
              區域網連線位址：{serverInfo.lanIps.map((ip) => `http://${ip}:${serverInfo.port}`).join(' ｜ ')}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
