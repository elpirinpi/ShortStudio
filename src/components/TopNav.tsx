import { Download, LogOut, Plus } from 'lucide-react';
import type { AppView } from '../types/editor';

interface TopNavProps {
  activeView: AppView;
  onNewProject: () => void;
  onExportFromHeader: () => void;
  isExporting: boolean;
  canExport: boolean;
  userEmail?: string | null;
  onSignOut?: () => void;
}

const META: Record<string, { title: string; sub: string }> = {
  create: { title: 'Crear', sub: 'Sube un video y genera clips con IA local' },
  projects: { title: 'Proyectos', sub: 'Todos tus cortos y ediciones' },
  results: { title: 'Resultados', sub: 'Clips generados listos para editar' },
  editor: { title: 'Editor 9:16', sub: 'Ajusta subtítulos, audio y encuadre' },
  scheduler: { title: 'Programador', sub: 'Planifica tus publicaciones' },
  settings: { title: 'Ajustes', sub: 'Cuenta, IA y preferencias' },
};

/**
 * Barra superior (Cobalt Pro 2.0): título de la vista, cuenta y acción
 * primaria. La navegación ahora vive en el LeftRail.
 */
export function TopNav({
  activeView,
  onNewProject,
  onExportFromHeader,
  isExporting,
  canExport,
  userEmail,
  onSignOut,
}: TopNavProps) {
  const meta = META[activeView] ?? { title: 'ShortStudio', sub: '' };

  return (
    <header className="h-14 shrink-0 bg-[#10131a] border-b border-white/[0.06] px-5 flex items-center gap-4">
      <div className="flex flex-col min-w-0">
        <h1 className="text-sm font-bold tracking-tight text-slate-100 truncate">{meta.title}</h1>
        {meta.sub && <span className="text-[11px] text-slate-500 truncate">{meta.sub}</span>}
      </div>

      <div className="flex-1" />

      {userEmail && (
        <button
          type="button"
          onClick={onSignOut}
          title={`Cerrar sesión (${userEmail})`}
          className="hidden sm:inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-100 hover:bg-white/[0.05] transition-colors whitespace-nowrap cursor-pointer"
        >
          <span className="w-5 h-5 rounded-full bg-gradient-to-br from-blue-500 to-violet-500 text-white text-[10px] font-bold grid place-items-center">
            {userEmail.slice(0, 1).toUpperCase()}
          </span>
          <span className="max-w-[150px] truncate">{userEmail}</span>
          <LogOut className="w-3.5 h-3.5 text-slate-500" />
        </button>
      )}

      {activeView === 'editor' ? (
        <button
          type="button"
          onClick={onExportFromHeader}
          disabled={isExporting || !canExport}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>Exportar 1080p</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={onNewProject}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-semibold text-white bg-blue-600 hover:bg-blue-500 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Nuevo proyecto</span>
        </button>
      )}
    </header>
  );
}
