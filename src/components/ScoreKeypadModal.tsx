import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Ban, Check, Delete, X } from 'lucide-react';
import type { EventType } from '../types.ts';
import { formatScoreOnCommit } from '../utils/roleHelpers.ts';

interface ScoreKeypadModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  eventType: EventType;
  isRelay?: boolean;
  initialValue: string;
  isCurrentlyDq?: boolean;
  onConfirmValue: (formattedValue: string) => void;
  onMarkDq: () => void;
  onClose: () => void;
}

type RelayPart = 'min' | 'sec' | 'cs';

function parseInitialRelay(raw: string): { min: string; sec: string; cs: string } {
  const s = (raw || '').trim();
  if (!s) return { min: '', sec: '', cs: '' };
  if (s.includes(':')) {
    const [mPart, rest = ''] = s.split(':');
    const [sPart = '', csPart = ''] = rest.split('.');
    return {
      min: mPart.replace(/\D/g, '').slice(0, 2),
      sec: sPart.replace(/\D/g, '').slice(0, 2),
      cs: csPart.replace(/\D/g, '').slice(0, 2),
    };
  }
  const [sPart = '', csPart = ''] = s.split('.');
  return {
    min: '',
    sec: sPart.replace(/\D/g, '').slice(0, 2),
    cs: csPart.replace(/\D/g, '').slice(0, 2),
  };
}

function formatRelayCommit(min: string, sec: string, cs: string): string {
  if (!min && !sec && !cs) return '';
  const mNum = Number(min || '0') || 0;
  const sNum = Number(sec || '0') || 0;
  const csStr = (cs || '00').padEnd(2, '0').slice(0, 2);
  return `${String(mNum).padStart(2, '0')}:${String(sNum).padStart(2, '0')}.${csStr}`;
}

export const ScoreKeypadModal: React.FC<ScoreKeypadModalProps> = ({
  open,
  title,
  subtitle,
  eventType,
  isRelay = false,
  initialValue,
  isCurrentlyDq,
  onConfirmValue,
  onMarkDq,
  onClose,
}) => {
  const [val, setVal] = useState('');
  // 接力賽專用：分 / 秒 / 百分秒（秒後兩位小數）
  const [relayMin, setRelayMin] = useState('');
  const [relaySec, setRelaySec] = useState('');
  const [relayCs, setRelayCs] = useState('');
  const [activeRelayPart, setActiveRelayPart] = useState<RelayPart>('min');

  const useRelayMode = Boolean(isRelay && eventType === 'T');

  useEffect(() => {
    if (open) {
      if (useRelayMode) {
        const parsed = isCurrentlyDq
          ? { min: '', sec: '', cs: '' }
          : parseInitialRelay(initialValue);
        setRelayMin(parsed.min);
        setRelaySec(parsed.sec);
        setRelayCs(parsed.cs);
        setActiveRelayPart('min');
      } else {
        const clean = isCurrentlyDq ? '' : (initialValue || '').replace(/[ms]$/i, '').trim();
        setVal(clean);
      }
    }
  }, [open, initialValue, isCurrentlyDq, useRelayMode]);

  // 鎖定背景頁面捲動，避免手機長名單（30+人）下彈窗偏移或背景跟著滑動
  useEffect(() => {
    if (!open || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [open]);

  const appendChar = (ch: string) => {
    if (useRelayMode) {
      if (ch === ':' || ch === '.') {
        if (activeRelayPart === 'min') setActiveRelayPart('sec');
        else if (activeRelayPart === 'sec') setActiveRelayPart('cs');
        return;
      }
      if (!/^\d$/.test(ch)) return;
      if (activeRelayPart === 'min') {
        const next = (relayMin + ch).slice(0, 2);
        setRelayMin(next);
        if (next.length >= 2) setActiveRelayPart('sec');
      } else if (activeRelayPart === 'sec') {
        const next = (relaySec + ch).slice(0, 2);
        setRelaySec(next);
        if (next.length >= 2) setActiveRelayPart('cs');
      } else {
        setRelayCs((prev) => (prev + ch).slice(0, 2));
      }
      return;
    }

    setVal((prev) => {
      if (ch === '.' && prev.includes('.')) return prev;
      if (ch === ':' && prev.includes(':')) return prev;
      if (prev.length >= 10) return prev;
      return prev + ch;
    });
  };

  const handleBackspace = () => {
    if (useRelayMode) {
      if (activeRelayPart === 'cs') {
        if (relayCs.length > 0) setRelayCs((p) => p.slice(0, -1));
        else {
          setActiveRelayPart('sec');
          setRelaySec((p) => p.slice(0, -1));
        }
      } else if (activeRelayPart === 'sec') {
        if (relaySec.length > 0) setRelaySec((p) => p.slice(0, -1));
        else {
          setActiveRelayPart('min');
          setRelayMin((p) => p.slice(0, -1));
        }
      } else {
        setRelayMin((p) => p.slice(0, -1));
      }
      return;
    }
    setVal((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    if (useRelayMode) {
      setRelayMin('');
      setRelaySec('');
      setRelayCs('');
      setActiveRelayPart('min');
    } else {
      setVal('');
    }
  };

  const handleConfirm = () => {
    if (useRelayMode) {
      const formatted = formatRelayCommit(relayMin, relaySec, relayCs);
      onConfirmValue(formatted);
      onClose();
      return;
    }
    const formatted = formatScoreOnCommit(val, eventType);
    onConfirmValue(formatted);
    onClose();
  };

  const handleDq = () => {
    onMarkDq();
    onClose();
  };

  // 支援電腦實體鍵盤直接打字、Enter 確認、Esc 關閉
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        e.preventDefault();
        appendChar(e.key);
      } else if (e.key === '.' || e.key === ':') {
        e.preventDefault();
        appendChar(e.key);
      } else if (e.key === 'Backspace') {
        e.preventDefault();
        handleBackspace();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        handleConfirm();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!open || typeof document === 'undefined') return null;

  const previewFormatted = useRelayMode
    ? formatRelayCommit(relayMin, relaySec, relayCs)
    : val.trim()
      ? formatScoreOnCommit(val, eventType)
      : '';

  const modalNode = (
    <div
      className="fixed inset-0 z-[9999] flex h-[100dvh] w-screen items-end justify-center bg-slate-900/55 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-2xl sm:rounded-3xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 頂部學生資訊與關閉 */}
        <div className="flex items-start justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="min-w-0">
            <div className="truncate text-base font-extrabold text-slate-900">{title}</div>
            {subtitle && <div className="truncate text-xs text-slate-500">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* 數值顯示窗 */}
        {useRelayMode ? (
          <div className="mt-3 rounded-2xl border-2 border-teal-500 bg-teal-50/40 p-3">
            <div className="mb-1.5 flex items-center justify-between text-[11px] font-bold text-teal-800">
              <span>接力賽計時（分 : 秒 . 兩位小數）</span>
              {previewFormatted && <span className="font-mono">{previewFormatted}</span>}
            </div>
            <div className="flex items-center justify-center gap-1.5">
              {(
                [
                  { id: 'min', label: '分', value: relayMin, ph: '01' },
                  { id: 'sec', label: '秒', value: relaySec, ph: '04' },
                  { id: 'cs', label: '小數', value: relayCs, ph: '37' },
                ] as const
              ).map((part, idx) => (
                <React.Fragment key={part.id}>
                  {idx === 1 && <span className="font-mono text-2xl font-black text-slate-700">:</span>}
                  {idx === 2 && <span className="font-mono text-2xl font-black text-slate-700">.</span>}
                  <button
                    type="button"
                    onClick={() => setActiveRelayPart(part.id)}
                    className={`flex flex-1 flex-col items-center rounded-xl border-2 py-1.5 transition ${
                      activeRelayPart === part.id
                        ? 'border-teal-600 bg-white shadow-xs'
                        : 'border-slate-200 bg-slate-50'
                    }`}
                  >
                    <span className="text-[10px] font-bold text-slate-500">{part.label}</span>
                    <span className="font-mono text-2xl font-black text-black">
                      {part.value || <span className="text-slate-300">{part.ph}</span>}
                    </span>
                  </button>
                </React.Fragment>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-3 rounded-2xl border-2 border-teal-500 bg-teal-50/40 px-4 py-3 text-right">
            <div className="font-mono text-3xl font-black tracking-wider text-black">
              {val || (
                <span className="text-slate-400">
                  {eventType === 'T' ? '如 12.34' : '如 3.25'}
                </span>
              )}
            </div>
            <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
              <span>{eventType === 'T' ? '徑賽時間（秒）' : '田賽距離（米）'}</span>
              {previewFormatted && previewFormatted !== val && (
                <span className="font-bold text-teal-700">確認後自動補為：{previewFormatted}</span>
              )}
            </div>
          </div>
        )}

        {/* 0-9、小數點／下一欄、Backspace 數字鍵盤 */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => appendChar(key)}
              className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 font-mono text-2xl font-extrabold text-slate-900 shadow-2xs active:scale-95 active:bg-teal-100"
            >
              {key}
            </button>
          ))}
          <button
            type="button"
            onClick={() => appendChar(useRelayMode ? ':' : '.')}
            className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 font-mono text-xl font-extrabold text-slate-900 shadow-2xs active:scale-95 active:bg-teal-100"
          >
            {useRelayMode ? '下一格 →' : '.'}
          </button>
          <button
            type="button"
            onClick={() => appendChar('0')}
            className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 font-mono text-2xl font-extrabold text-slate-900 shadow-2xs active:scale-95 active:bg-teal-100"
          >
            0
          </button>
          <button
            type="button"
            onClick={handleBackspace}
            className="flex h-13 items-center justify-center rounded-2xl border border-slate-200 bg-slate-200/80 text-slate-800 shadow-2xs active:scale-95 active:bg-slate-300"
            title="退格 (Backspace)"
          >
            <Delete className="h-6 w-6" />
          </button>
        </div>

        {/* 底部操作列：犯規 (DQ)、清空、確認 */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          <button
            type="button"
            onClick={handleDq}
            className="inline-flex h-12 items-center justify-center gap-1 rounded-2xl bg-red-300 text-sm font-black text-black ring-1 ring-red-500 active:scale-95 active:bg-red-400"
          >
            <Ban className="h-4 w-4" /> 犯規
          </button>
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex h-12 items-center justify-center rounded-2xl border border-slate-300 bg-white text-sm font-bold text-slate-700 active:scale-95 active:bg-slate-100"
          >
            清空
          </button>
          <button
            type="button"
            onClick={handleConfirm}
            className="inline-flex h-12 items-center justify-center gap-1 rounded-2xl bg-teal-600 text-sm font-extrabold text-white shadow-sm active:scale-95 active:bg-teal-700"
          >
            <Check className="h-4 w-4" /> 確認
          </button>
        </div>
      </div>
    </div>
  );

  return createPortal(modalNode, document.body);
};
