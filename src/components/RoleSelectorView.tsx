import React from 'react';
import {
  Activity,
  Award,
  Camera,
  ClipboardCheck,
  CloudRain,
  Flag,
  Megaphone,
  Ruler,
  Target,
  Timer,
} from 'lucide-react';
import type { ResultRole } from '../types.ts';
import { RESULT_ROLES } from '../utils/roleHelpers.ts';

interface RoleSelectorViewProps {
  operatorName: string;
  isAdmin?: boolean;
  onSelectRole: (role: ResultRole) => void;
  compact?: boolean;
}

const ROLE_ICON_MAP: Record<ResultRole, React.ElementType> = {
  COMMAND: Megaphone,
  OBSERVER: Activity,
  AWARDS: Award,
  RAINY_PRINCE: CloudRain,
  TRACK_START: ClipboardCheck,
  TRACK_AUTO_TIMING: Camera,
  TRACK_FINISH: Timer,
  LONG_JUMP_M: Ruler,
  LONG_JUMP_F: Ruler,
  THROW_M: Target,
  THROW_F: Target,
};

const ROLE_STYLE_MAP: Record<ResultRole, string> = {
  COMMAND: 'bg-teal-600 text-white',
  OBSERVER: 'bg-amber-500 text-white',
  AWARDS: 'bg-yellow-500 text-slate-950',
  RAINY_PRINCE: 'bg-blue-600 text-white',
  TRACK_START: 'bg-sky-600 text-white',
  TRACK_AUTO_TIMING: 'bg-slate-800 text-amber-300',
  TRACK_FINISH: 'bg-emerald-600 text-white',
  LONG_JUMP_M: 'bg-indigo-600 text-white',
  LONG_JUMP_F: 'bg-pink-600 text-white',
  THROW_M: 'bg-cyan-700 text-white',
  THROW_F: 'bg-rose-600 text-white',
};

export const RoleSelectorView: React.FC<RoleSelectorViewProps> = ({
  operatorName,
  isAdmin = false,
  onSelectRole,
  compact = false,
}) => {
  const visibleRoles = RESULT_ROLES.filter((r) => !r.adminOnly || isAdmin);
  return (
    <div className={compact ? 'space-y-3' : 'space-y-6'}>
      <div className="rounded-3xl bg-gradient-to-r from-teal-700 to-teal-600 p-5 text-white shadow-md">
        <div className="flex items-center gap-2 text-xs font-bold text-teal-100">
          <Flag className="h-4 w-4" />
          目前操作者：{operatorName || '未填姓名'}
        </div>
        <h2 className="mt-1.5 text-xl font-extrabold sm:text-2xl">
          請選擇您目前負責的崗位角色
        </h2>
        <p className="mt-1 text-xs text-teal-50 sm:text-sm">
          選擇崗位後，系統會自動篩選專屬項目並啟用對應的點名、錄入或監察介面（可隨時切換）。
        </p>
      </div>

      <div
        className={`grid gap-3 ${
          compact ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-4'
        }`}
      >
        {visibleRoles.map((role) => {
          const Icon = ROLE_ICON_MAP[role.id] || Award;
          const badgeClass = ROLE_STYLE_MAP[role.id];
          return (
            <button
              key={role.id}
              type="button"
              onClick={() => onSelectRole(role.id)}
              className="group flex flex-col items-start rounded-2xl border-2 border-slate-200 bg-white p-4 text-left shadow-xs transition hover:border-teal-500 hover:shadow-md active:scale-[0.99]"
            >
              <div className="flex w-full items-center justify-between">
                <span
                  className={`inline-flex h-11 w-11 items-center justify-center rounded-2xl shadow-xs ${badgeClass}`}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-bold text-teal-700 group-hover:bg-teal-600 group-hover:text-white">
                  進入崗位 →
                </span>
              </div>
              <div className="mt-3 text-base font-extrabold text-slate-900">{role.label}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-500">{role.desc}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
};
