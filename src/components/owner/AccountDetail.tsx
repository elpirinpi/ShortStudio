import { useState } from 'react';
import {
  STATE_BADGE,
  badgeKey,
  canRevokeLicense,
  formatDate,
  formatDateTime,
  isRepeatTrial,
  remainingLabel,
  visibleStateLabel,
  type Account,
  type AccountExtra,
} from './types';

const control =
  'rounded bg-slate-800 border border-slate-600 px-3 py-2 disabled:opacity-50';
const chip =
  'rounded-full bg-slate-800 border border-slate-600 px-3 py-1.5 text-sm disabled:opacity-50 hover:bg-slate-700';

interface Props {
  account: Account;
  extra: AccountExtra | null;
  extrasAvailable: boolean;
  busy: boolean;
  onClose: () => void;
  /** Acciones del RPC studio_panel_change: trial (minutos), renew (meses), suspend, resume. */
  onChange: (action: string, amount: number, description: string) => Promise<void>;
  /** Extensión exacta en días (RPC studio_panel_extend, SQL opcional). */
  onExtend: (days: number, description: string) => Promise<void>;
  /** Aprobar o revocar la aprobación de la cuenta (SQL opcional). */
  onSetApproved: (approved: boolean) => Promise<void>;
  /** Dar otra prueba a una cuenta que ya tuvo una (RPC studio_panel_grant_trial, SQL opcional). */
  onGrantTrial: (minutes: number, description: string) => Promise<void>;
  /** Quitar la licencia por completo (RPC studio_panel_revoke_license, SQL opcional). */
  onRevoke: () => Promise<void>;
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function AccountDetail({
  account,
  extra,
  extrasAvailable,
  busy,
  onClose,
  onChange,
  onExtend,
  onSetApproved,
  onGrantTrial,
  onRevoke,
}: Props) {
  const [qty, setQty] = useState('3');
  const [unit, setUnit] = useState(1440); // por defecto: días
  const [months, setMonths] = useState(1);
  const [targetDate, setTargetDate] = useState('');

  const minutes = Number(qty) * (unit === 1 ? 1 : unit === 60 ? 60 : 1440);
  const trialValid = Number.isInteger(Number(qty)) && minutes >= 1 && minutes <= 525600;

  // Días necesarios para que la licencia venza en la fecha elegida
  // (fin del día local), contando desde ahora o desde el vencimiento
  // vigente si aún está activa, igual que hace la renovación del servidor.
  const now = Date.now();
  const currentExpiry = account.expires_at
    ? new Date(account.expires_at).getTime()
    : null;
  const base = currentExpiry !== null && currentExpiry > now ? currentExpiry : now;
  let extendDays: number | null = null;
  if (targetDate) {
    const end = new Date(`${targetDate}T23:59:59`);
    if (!Number.isNaN(end.getTime())) {
      extendDays = Math.ceil((end.getTime() - base) / DAY_MS);
    }
  }

  // La prueba está siempre disponible: para una cuenta sin licencia es su
  // primera prueba (RPC base studio_panel_change); para una que ya tuvo
  // una, es una repetición que sustituye a la licencia actual y necesita
  // el RPC extra del SQL opcional.
  const repeatTrial = isRepeatTrial(account);
  const trialNeedsSql = repeatTrial && !extrasAvailable;
  const giveTrial = (mins: number, label: string) =>
    repeatTrial
      ? onGrantTrial(
          mins,
          `¿Dar otra prueba de ${label} desde el primer acceso? Sustituye a la licencia actual de la cuenta.`,
        )
      : onChange('trial', mins, `¿Dar una prueba de ${label} desde el primer acceso?`);

  return (
    <div
      className="fixed inset-0 z-[110] flex items-start justify-center overflow-y-auto bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Detalle de la cuenta ${account.email}`}
      onClick={onClose}
    >
      <div
        className="w-full max-w-xl space-y-5 rounded-2xl border border-slate-700 bg-slate-950 p-5 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <header className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="truncate text-xl font-bold" title={account.email}>
              {account.email}
            </h2>
            <p className="mt-1 flex flex-wrap gap-1">
              <span
                className={`inline-block rounded-full border px-2 py-0.5 text-xs ${STATE_BADGE[badgeKey(account)]}`}
              >
                {visibleStateLabel(account)}
              </span>
              {extra && !extra.approved && (
                <span
                  className={`inline-block rounded-full border px-2 py-0.5 text-xs ${STATE_BADGE.unapproved}`}
                >
                  Pendiente de aprobación
                </span>
              )}
            </p>
          </div>
          <button type="button" className={control} disabled={busy} onClick={onClose}>
            Cerrar
          </button>
        </header>

        <dl className="grid grid-cols-2 gap-3 text-sm">
          <div className="rounded-lg bg-slate-900 px-3 py-2">
            <dt className="text-slate-400">Vencimiento</dt>
            <dd>
              {account.expires_at ? formatDateTime(account.expires_at) : 'Sin licencia'}
              {account.expires_at && (
                <span className="block text-xs text-slate-400">
                  {remainingLabel(account)}
                </span>
              )}
            </dd>
          </div>
          <div className="rounded-lg bg-slate-900 px-3 py-2">
            <dt className="text-slate-400">Fecha de alta</dt>
            <dd>{extra ? formatDate(extra.created_at) : 'No disponible'}</dd>
          </div>
          <div className="rounded-lg bg-slate-900 px-3 py-2">
            <dt className="text-slate-400">Cuenta aprobada</dt>
            <dd>
              {!extrasAvailable
                ? 'No disponible'
                : extra
                  ? extra.approved
                    ? 'Sí'
                    : 'No'
                  : 'Sin perfil'}
            </dd>
          </div>
          <div className="rounded-lg bg-slate-900 px-3 py-2">
            <dt className="text-slate-400">ID de la cuenta</dt>
            <dd className="break-all text-xs">{account.account_id}</dd>
          </div>
        </dl>

        <fieldset disabled={busy} className="space-y-5">
          {extrasAvailable && extra && !extra.approved && (
            <section className="space-y-2 rounded-xl border border-orange-500/40 bg-orange-500/5 p-4">
              <h3 className="font-semibold text-orange-200">Aprobación de la cuenta</h3>
              <p className="text-sm text-slate-300">
                Sin aprobación, la app bloquea el acceso tras iniciar sesión aunque
                tenga licencia.
              </p>
              <button
                type="button"
                className={control}
                onClick={() => void onSetApproved(true)}
              >
                Aprobar cuenta
              </button>
            </section>
          )}
          {extrasAvailable && extra && extra.approved && (
            <section className="space-y-2 rounded-xl border border-slate-700 p-4">
              <h3 className="font-semibold">Aprobación de la cuenta</h3>
              <button
                type="button"
                className={control}
                onClick={() => void onSetApproved(false)}
              >
                Revocar aprobación
              </button>
            </section>
          )}

          <section className="space-y-3 rounded-xl border border-slate-700 p-4">
            <h3 className="font-semibold">
              {repeatTrial ? 'Dar otra prueba' : 'Iniciar prueba'}
            </h3>
            {trialNeedsSql ? (
              <p className="text-sm text-slate-400">
                Esta cuenta ya tuvo una licencia o prueba. Darle otra prueba se
                activa ejecutando una vez <code>supabase/admin-panel.sql</code>{' '}
                en el SQL Editor de Supabase.
              </p>
            ) : (
              <>
                {repeatTrial && (
                  <p className="text-sm text-slate-300">
                    La nueva prueba sustituye a la licencia actual y empieza a
                    contar desde el primer acceso, como la primera vez.
                  </p>
                )}
                <div className="flex flex-wrap gap-2">
                  <button type="button" className={chip} onClick={() => void giveTrial(120, '2 horas')}>
                    2 horas
                  </button>
                  <button type="button" className={chip} onClick={() => void giveTrial(1440, '1 día')}>
                    1 día
                  </button>
                  <button type="button" className={chip} onClick={() => void giveTrial(4320, '3 días')}>
                    3 días
                  </button>
                  <button type="button" className={chip} onClick={() => void giveTrial(10080, '7 días')}>
                    7 días
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label>
                    Duración{' '}
                    <input
                      className={`${control} w-20`}
                      type="number"
                      min={1}
                      value={qty}
                      onChange={(e) => setQty(e.target.value)}
                    />
                  </label>
                  <select
                    aria-label="Unidad de la prueba"
                    className={control}
                    value={unit}
                    onChange={(e) => setUnit(Number(e.target.value))}
                  >
                    <option value={1}>minutos</option>
                    <option value={60}>horas</option>
                    <option value={1440}>días</option>
                  </select>
                  <button
                    type="button"
                    className={control}
                    disabled={!trialValid}
                    onClick={() =>
                      void giveTrial(
                        minutes,
                        `${qty} ${unit === 1 ? 'minutos' : unit === 60 ? 'horas' : 'días'}`,
                      )
                    }
                  >
                    Dar prueba personalizada
                  </button>
                </div>
              </>
            )}
          </section>

          <section className="space-y-3 rounded-xl border border-slate-700 p-4">
            <h3 className="font-semibold">Renovar o extender la licencia</h3>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Meses de renovación"
                className={control}
                value={months}
                onChange={(e) => setMonths(Number(e.target.value))}
              >
                {[1, 2, 3, 6].map((n) => (
                  <option key={n} value={n}>
                    {n} {n === 1 ? 'mes' : 'meses'}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className={control}
                onClick={() =>
                  void onChange('renew', months, `¿Añadir ${months} mes(es) a la licencia?`)
                }
              >
                Renovar por meses
              </button>
            </div>
            {extrasAvailable ? (
              <>
                <div className="flex flex-wrap gap-2">
                  {[30, 90, 365].map((d) => (
                    <button
                      key={d}
                      type="button"
                      className={chip}
                      onClick={() =>
                        void onExtend(d, `¿Extender la licencia ${d} días exactos?`)
                      }
                    >
                      +{d} días
                    </button>
                  ))}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <label>
                    Vencer el{' '}
                    <input
                      className={control}
                      type="date"
                      value={targetDate}
                      onChange={(e) => setTargetDate(e.target.value)}
                    />
                  </label>
                  <button
                    type="button"
                    className={control}
                    disabled={extendDays === null || extendDays < 1 || extendDays > 3650}
                    onClick={() =>
                      extendDays !== null &&
                      void onExtend(
                        extendDays,
                        `¿Extender la licencia hasta el ${targetDate}?`,
                      )
                    }
                  >
                    Extender hasta la fecha
                  </button>
                  {targetDate && extendDays !== null && extendDays < 1 && (
                    <span className="text-sm text-amber-300">
                      Elige una fecha posterior al vencimiento actual.
                    </span>
                  )}
                </div>
              </>
            ) : (
              <p className="text-sm text-slate-400">
                La extensión exacta por días y hasta una fecha concreta se activa
                ejecutando una vez <code>supabase/admin-panel.sql</code> en el SQL
                Editor de Supabase.
              </p>
            )}
          </section>

          {account.state !== 'none' && (
            <section className="space-y-2 rounded-xl border border-slate-700 p-4">
              <h3 className="font-semibold">Suspensión</h3>
              <button
                type="button"
                className={control}
                onClick={() =>
                  void onChange(
                    account.state === 'suspended' ? 'resume' : 'suspend',
                    0,
                    account.state === 'suspended'
                      ? '¿Quitar la suspensión sin modificar el vencimiento?'
                      : '¿Suspender el acceso sin borrar los proyectos?',
                  )
                }
              >
                {account.state === 'suspended'
                  ? 'Quitar suspensión'
                  : 'Suspender acceso'}
              </button>
            </section>
          )}

          {canRevokeLicense(account) && (
            <section className="space-y-2 rounded-xl border border-rose-500/40 bg-rose-500/5 p-4">
              <h3 className="font-semibold text-rose-200">Quitar licencia</h3>
              <p className="text-sm text-slate-300">
                Elimina la licencia por completo: la cuenta quedará «Sin
                licencia», como si nunca se le hubiera dado. Úsalo si la diste
                por error. Es distinto de suspender: suspender bloquea el
                acceso pero conserva la licencia y su vencimiento.
              </p>
              {extrasAvailable ? (
                <button
                  type="button"
                  className="rounded bg-rose-700 border border-rose-500 px-3 py-2 text-white disabled:opacity-50 hover:bg-rose-600"
                  onClick={() => void onRevoke()}
                >
                  Revocar licencia
                </button>
              ) : (
                <p className="text-sm text-slate-400">
                  Quitar una licencia se activa ejecutando una vez{' '}
                  <code>supabase/admin-panel.sql</code> en el SQL Editor de
                  Supabase.
                </p>
              )}
            </section>
          )}
        </fieldset>
      </div>
    </div>
  );
}
