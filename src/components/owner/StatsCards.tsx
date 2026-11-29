import type { PanelStats } from './types';

interface CardDef {
  label: string;
  value: number | null;
  accent: string;
  hint?: string;
}

export function StatsCards({ stats }: { stats: PanelStats }) {
  const cards: CardDef[] = [
    { label: 'Cuentas totales', value: stats.total, accent: 'text-white' },
    { label: 'Licencias activas', value: stats.active, accent: 'text-emerald-300' },
    { label: 'En prueba', value: stats.trial, accent: 'text-sky-300' },
    {
      label: 'Por vencer en 7 días',
      value: stats.expiringSoon,
      accent: 'text-amber-300',
    },
    { label: 'Vencidas', value: stats.expired, accent: 'text-red-300' },
    { label: 'Suspendidas', value: stats.suspended, accent: 'text-purple-300' },
    {
      label: 'Pendientes',
      value: stats.waiting + stats.none,
      accent: 'text-yellow-200',
      hint: `${stats.waiting} sin activar · ${stats.none} sin licencia`,
    },
  ];
  if (stats.pendingApproval !== null) {
    cards.push({
      label: 'Pendientes de aprobación',
      value: stats.pendingApproval,
      accent: 'text-orange-300',
    });
  }
  return (
    <section
      aria-label="Resumen de cuentas"
      className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
    >
      {cards.map((c) => (
        <article
          key={c.label}
          className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-3"
        >
          <p className={`text-3xl font-bold ${c.accent}`}>{c.value ?? '—'}</p>
          <p className="mt-1 text-sm text-slate-300">{c.label}</p>
          {c.hint && <p className="text-xs text-slate-500">{c.hint}</p>}
        </article>
      ))}
    </section>
  );
}

export function ExpiringBanner({
  count,
  onShow,
}: {
  count: number;
  onShow: () => void;
}) {
  if (count === 0) return null;
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3"
    >
      <p className="text-amber-200">
        ⚠ {count === 1 ? 'Hay 1 licencia que vence' : `Hay ${count} licencias que vencen`}{' '}
        en los próximos 7 días.
      </p>
      <button
        type="button"
        onClick={onShow}
        className="rounded bg-amber-500/20 px-3 py-1 text-sm text-amber-100 border border-amber-500/50 hover:bg-amber-500/30"
      >
        Verlas
      </button>
    </div>
  );
}
