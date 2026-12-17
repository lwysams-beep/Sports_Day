import React, { useEffect, useState } from 'react';
import { Ban, Check, Delete, X } from 'lucide-react';
import type { EventType } from '../types.ts';
import { formatScoreOnCommit } from '../utils/roleHelpers.ts';

interface ScoreKeypadModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  eventType: EventType;
  initialValue: string;
  isCurrentlyDq?: boolean;
  onConfirmValue: (formattedValue: string) => void;
  onMarkDq: () => void;
  onClose: () => void;
}

export const ScoreKeypadModal: React.FC<ScoreKeypadModalProps> = ({
  open,
  title,
  subtitle,
  eventType,
  initialValue,
  isCurrentlyDq,
  onConfirmValue,
  onMarkDq,
  onClose,
}) => {
  const [val, setVal] = useState('');

  useEffect(() => {
    if (open) {
      // 去除尾部單位 m / s 方便直接編輯
      const clean = isCurrentlyDq ? '' : (initialValue || '').replace(/[ms]$/i, '').trim();
      setVal(clean);
    }
  }, [open, initialValue, isCurrentlyDq]);

  const appendChar = (ch: string) => {
    setVal((prev) => {
      if (ch === '.' && prev.includes('.')) return prev;
      if (ch === ':' && prev.includes(':')) return prev;
      if (prev.length >= 10) return prev;
      return prev + ch;
    });
  };

  const handleBackspace = () => {
    setVal((prev) => prev.slice(0, -1));
  };

  const handleConfirm = () => {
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

  if (!open) return null;

  const previewFormatted = val.trim() ? formatScoreOnCommit(val, eventType) : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl bg-white p-4 shadow-2xl sm:rounded-3xl"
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

        {/* 0-9、小數點、Backspace 數字鍵盤 */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {['7', '8', '9', '4', '5', '6', '1', '2', '3', '.', '0'].map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => appendChar(key)}
              className="flex h-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-50 font-mono text-2xl font-extrabold text-slate-900 shadow-2xs active:scale-95 active:bg-teal-100"
            >
              {key}
            </button>
          ))}
          <button
            type="button"
            onClick={handleBackspace}
            className="flex h-14 items-center justify-center rounded-2xl border border-slate-200 bg-slate-200/80 text-slate-800 shadow-2xs active:scale-95 active:bg-slate-300"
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
            onClick={() => setVal('')}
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
};
