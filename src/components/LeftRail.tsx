import {
  CalendarDays,
  Film,
  FolderOpen,
  LayoutGrid,
  Plus,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import type { AppView } from '../types/editor';

interface LeftRailProps {
  activeView: AppView;
  onNavigate: (view: AppView) => void;
  projectsCount: number;
  scheduledCount: number;
  hasActiveProject: boolean;
}

interface RailItem {
  id: AppView;
  label: string;
  icon: LucideIcon;
  badge?: number;
  disabled?: boolean;
}

/**
 * Rail lateral de navegación (Cobalt Pro 2.0). Sustituye a la nav horizontal
 * del TopNav y libera espacio vertical para el canvas 9:16.
 */
export function LeftRail({
  activeView,
  onNavigate,
  projectsCount,
  scheduledCount,
  hasActiveProject,
}: LeftRailProps) {
  const items: RailItem[] = [
    { id: 'create', label: 'Crear', icon: Plus },
    { id: 'projects', label: 'Proyectos', icon: FolderOpen, badge: projectsCount },
    { id: 'results', label: 'Resultados', icon: LayoutGrid, disabled: !hasActiveProject },
    { id: 'editor', label: 'Editor 9:16', icon: Film },
    { id: 'scheduler', label: 'Programador', icon: CalendarDays, badge: scheduledCount },
    { id: 'settings', label: 'Ajustes', icon: Settings },
  ];

  return (
    <aside className="w-16 shrink-0 bg-[#0d0f15] border-r border-white/[0.06] flex flex-col items-center py-3.5 gap-1.5">
      <button
        type="button"
        onClick={() => onNavigate('create')}
        title="ShortStudio"
        className="w-9 h-9 rounded-xl bg-gradient-to-br from-blue-600 to-cyan-400 text-white font-extrabold grid place-items-center mb-3 shadow-[0_0_20px_rgba(37,99,235,0.35)] cursor-pointer"
      >
        S
      </button>

      {items.map((item) => {
        const Icon = item.icon;
        const active = activeView === item.id;
        return (
          <button
            key={item.id}
            type="button"
            title={item.label}
            aria-label={item.label}
            aria-current={active ? 'page' : undefined}
            disabled={item.disabled}
            onClick={() => onNavigate(item.id)}
            className={`relative w-11 h-11 rounded-xl grid place-items-center border transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed ${
              active
                ? 'bg-[#181c25] text-blue-100 border-white/[0.06]'
                : 'text-slate-500 border-transparent hover:text-slate-100 hover:bg-white/[0.04]'
            }`}
          >
            {active && (
              <span
                className="absolute -left-3.5 top-2.5 bottom-2.5 w-[3px] rounded-r bg-blue-500"
                aria-hidden="true"
              />
            )}
            <Icon className="w-5 h-5" />
            {typeof item.badge === 'number' && item.badge > 0 && (
              <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-blue-600 text-[9px] font-bold text-white grid place-items-center">
                {item.badge > 99 ? '99+' : item.badge}
              </span>
            )}
          </button>
        );
      })}
    </aside>
  );
}
