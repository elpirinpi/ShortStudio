// Tipos y utilidades puras del panel de administración de licencias.
// El servidor (Supabase) expone las cuentas con estos estados base:
// none, waiting, trial, paid, expired y suspended. «Por vencer» y
// «pendiente de aprobación» se derivan en el cliente.

export type LicenseState =
  | 'none'
  | 'waiting'
  | 'trial'
  | 'paid'
  | 'expired'
  | 'suspended';

export interface Account {
  account_id: string;
  email: string;
  state: LicenseState | string;
  expires_at: string | null;
}

/** Datos extra del perfil (RPC studio_panel_accounts_extra, SQL opcional). */
export interface AccountExtra {
  approved: boolean;
  created_at: string | null;
}

export type AccountExtras = Record<string, AccountExtra>;

/**
 * Cuenta registrada pendiente de aprobación, con su correo
 * (RPC studio_panel_pending_accounts, SQL opcional). Sirve para poder
 * aprobar a quien se acaba de registrar aunque la lista base de
 * licencias aún no lo incluya (todavía no tiene ninguna licencia).
 */
export interface PendingAccount {
  account_id: string;
  email: string;
  created_at: string | null;
}

/**
 * Lista de pendientes para mostrar en el panel: sin duplicados,
 * filtrada por el texto de búsqueda y ordenada por fecha de registro
 * (la más antigua primero: es la que más lleva esperando).
 */
export function buildPendingAccounts(
  pending: PendingAccount[],
  query: string,
): PendingAccount[] {
  const q = query.trim().toLowerCase();
  const seen = new Set<string>();
  const list: PendingAccount[] = [];
  for (const p of pending) {
    if (seen.has(p.account_id)) continue;
    seen.add(p.account_id);
    if (q && !p.email.toLowerCase().includes(q)) continue;
    list.push(p);
  }
  list.sort((a, b) => {
    const ta = a.created_at
      ? new Date(a.created_at).getTime()
      : Number.POSITIVE_INFINITY;
    const tb = b.created_at
      ? new Date(b.created_at).getTime()
      : Number.POSITIVE_INFINITY;
    return ta - tb || a.email.localeCompare(b.email);
  });
  return list;
}

export const EXPIRING_SOON_DAYS = 7;

export const STATE_LABELS: Record<string, string> = {
  none: 'Sin licencia',
  waiting: 'Prueba pendiente de primer acceso',
  expired: 'Vencida',
  suspended: 'Suspendida',
  trial: 'En prueba',
  paid: 'Licencia activa',
};

/** Clases del distintivo de estado (fondo + texto) según el estado visible. */
export const STATE_BADGE: Record<string, string> = {
  paid: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
  trial: 'bg-sky-500/15 text-sky-300 border-sky-500/40',
  expiring: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
  expired: 'bg-red-500/15 text-red-300 border-red-500/40',
  suspended: 'bg-purple-500/15 text-purple-300 border-purple-500/40',
  waiting: 'bg-yellow-500/15 text-yellow-200 border-yellow-500/40',
  none: 'bg-slate-500/15 text-slate-300 border-slate-500/40',
  unapproved: 'bg-orange-500/15 text-orange-300 border-orange-500/40',
};

const DAY_MS = 24 * 60 * 60 * 1000;

export function daysUntil(iso: string | null, now: number = Date.now()): number | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  return Math.ceil((t - now) / DAY_MS);
}

/** ¿La licencia está activa (prueba o pagada) y vence en 7 días o menos? */
export function isExpiringSoon(a: Account, now: number = Date.now()): boolean {
  if (a.state !== 'trial' && a.state !== 'paid') return false;
  const d = daysUntil(a.expires_at, now);
  return d !== null && d >= 0 && d <= EXPIRING_SOON_DAYS;
}

export function isPendingApproval(
  a: Account,
  extras: AccountExtras | null,
): boolean {
  if (!extras) return false;
  return extras[a.account_id]?.approved === false;
}

/**
 * La cuenta tiene una licencia registrada (activa, en prueba, vencida,
 * pendiente de activación o suspendida): se le puede quitar por completo.
 * Solo «none» significa que nunca ha tenido licencia.
 */
export function canRevokeLicense(a: Account): boolean {
  return a.state !== 'none';
}

/**
 * Dar una prueba a esta cuenta sería una repetición: ya tiene o tuvo una
 * licencia o prueba anterior, así que no es su primera prueba.
 */
export function isRepeatTrial(a: Account): boolean {
  return a.state !== 'none';
}

/** Clave del distintivo principal: estado base, «expiring» si está por vencer. */
export function badgeKey(a: Account, now: number = Date.now()): string {
  if (isExpiringSoon(a, now)) return 'expiring';
  return STATE_BADGE[a.state] ? a.state : 'none';
}

export function visibleStateLabel(a: Account, now: number = Date.now()): string {
  if (isExpiringSoon(a, now)) {
    return a.state === 'trial' ? 'En prueba · por vencer' : 'Activa · por vencer';
  }
  return STATE_LABELS[a.state] ?? a.state;
}

export interface PanelStats {
  total: number;
  active: number;
  trial: number;
  expiringSoon: number;
  expired: number;
  suspended: number;
  waiting: number;
  none: number;
  pendingApproval: number | null;
}

export function computeStats(
  rows: Account[],
  extras: AccountExtras | null,
  now: number = Date.now(),
): PanelStats {
  const stats: PanelStats = {
    total: rows.length,
    active: 0,
    trial: 0,
    expiringSoon: 0,
    expired: 0,
    suspended: 0,
    waiting: 0,
    none: 0,
    pendingApproval: extras ? 0 : null,
  };
  for (const a of rows) {
    if (a.state === 'paid') stats.active += 1;
    else if (a.state === 'trial') stats.trial += 1;
    else if (a.state === 'expired') stats.expired += 1;
    else if (a.state === 'suspended') stats.suspended += 1;
    else if (a.state === 'waiting') stats.waiting += 1;
    else if (a.state === 'none') stats.none += 1;
    if (isExpiringSoon(a, now)) stats.expiringSoon += 1;
    if (stats.pendingApproval !== null && isPendingApproval(a, extras)) {
      stats.pendingApproval += 1;
    }
  }
  return stats;
}

export type StateFilter =
  | 'all'
  | 'paid'
  | 'trial'
  | 'expiring'
  | 'expired'
  | 'suspended'
  | 'waiting'
  | 'none'
  | 'unapproved';

export const STATE_FILTERS: { key: StateFilter; label: string }[] = [
  { key: 'all', label: 'Todas' },
  { key: 'paid', label: 'Activas' },
  { key: 'trial', label: 'En prueba' },
  { key: 'expiring', label: 'Por vencer' },
  { key: 'expired', label: 'Vencidas' },
  { key: 'suspended', label: 'Suspendidas' },
  { key: 'waiting', label: 'Pendientes de activación' },
  { key: 'none', label: 'Sin licencia' },
  { key: 'unapproved', label: 'Pendientes de aprobación' },
];

export function matchesFilter(
  a: Account,
  filter: StateFilter,
  extras: AccountExtras | null,
  now: number = Date.now(),
): boolean {
  switch (filter) {
    case 'all':
      return true;
    case 'expiring':
      return isExpiringSoon(a, now);
    case 'unapproved':
      return isPendingApproval(a, extras);
    default:
      return a.state === filter;
  }
}

export type SortKey = 'email' | 'state' | 'expires_at';
export type SortDir = 'asc' | 'desc';

const STATE_ORDER: Record<string, number> = {
  expired: 0,
  suspended: 1,
  trial: 2,
  paid: 3,
  waiting: 4,
  none: 5,
};

export function sortAccounts(
  rows: Account[],
  key: SortKey,
  dir: SortDir,
): Account[] {
  const sign = dir === 'asc' ? 1 : -1;
  const sorted = [...rows];
  sorted.sort((a, b) => {
    if (key === 'expires_at') {
      const ta = a.expires_at ? new Date(a.expires_at).getTime() : null;
      const tb = b.expires_at ? new Date(b.expires_at).getTime() : null;
      let cmp: number;
      if (ta === null && tb === null) cmp = 0;
      else if (ta === null) cmp = 1; // sin vencimiento, al final al ascender
      else if (tb === null) cmp = -1;
      else cmp = ta - tb;
      return cmp * sign || a.email.localeCompare(b.email);
    }
    const cmp =
      key === 'email'
        ? a.email.localeCompare(b.email)
        : (STATE_ORDER[a.state] ?? 9) - (STATE_ORDER[b.state] ?? 9) ||
          a.email.localeCompare(b.email);
    return cmp * sign;
  });
  return sorted;
}

export function formatDateTime(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleString();
}

export function formatDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '—' : d.toLocaleDateString();
}

export function remainingLabel(a: Account, now: number = Date.now()): string {
  const d = daysUntil(a.expires_at, now);
  if (d === null) return '';
  if (d < 0) return `venció hace ${Math.abs(d)} día(s)`;
  if (d === 0) return 'vence hoy';
  return `quedan ${d} día(s)`;
}

function csvCell(value: string | number | null): string {
  const s = value === null || value === undefined ? '' : String(value);
  return `"${s.replace(/"/g, '""')}"`;
}

/** CSV con BOM para que Excel lo abra con los acentos correctos. */
export function accountsToCsv(
  rows: Account[],
  extras: AccountExtras | null,
  now: number = Date.now(),
): string {
  const header = [
    'correo',
    'estado',
    'vencimiento',
    'dias_restantes',
    'aprobada',
    'fecha_de_alta',
    'id_cuenta',
  ];
  const lines = rows.map((a) => {
    const extra = extras?.[a.account_id];
    return [
      csvCell(a.email),
      csvCell(visibleStateLabel(a, now)),
      csvCell(a.expires_at ? formatDateTime(a.expires_at) : ''),
      csvCell(daysUntil(a.expires_at, now)),
      csvCell(extra ? (extra.approved ? 'sí' : 'no') : ''),
      csvCell(extra?.created_at ? formatDate(extra.created_at) : ''),
      csvCell(a.account_id),
    ].join(',');
  });
  return '﻿' + [header.join(','), ...lines].join('\r\n');
}
