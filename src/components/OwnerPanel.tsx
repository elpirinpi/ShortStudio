import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../lib/supabase';
import { AccountDetail } from './owner/AccountDetail';
import { AccountTable } from './owner/AccountTable';
import { ExpiringBanner, StatsCards } from './owner/StatsCards';
import {
  STATE_FILTERS,
  accountsToCsv,
  buildPendingAccounts,
  computeStats,
  formatDateTime,
  matchesFilter,
  sortAccounts,
  type Account,
  type AccountExtras,
  type PendingAccount,
  type SortDir,
  type SortKey,
  type StateFilter,
} from './owner/types';

const control = 'rounded bg-slate-800 border border-slate-600 px-3 py-2 disabled:opacity-50';
const ROW_CAP = 50;

export function OwnerPanel() {
  const [owner, setOwner] = useState(false);
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const client = supabase;
    if (!client) return;
    let generation = 0;
    let disposed = false;
    let timer: ReturnType<typeof setTimeout>;
    const { data } = client.auth.onAuthStateChange((_event, session) => {
      const check = ++generation;
      clearTimeout(timer);
      if (!session) {
        setOwner(false);
        setOpen(false);
        return;
      }
      // Run outside the auth listener so the RPC can acquire its session lock.
      timer = setTimeout(async () => {
        const { data: allowed, error } = await client.rpc('studio_is_owner');
        if (!disposed && check === generation) {
          setOwner(!error && allowed === true);
          if (error || allowed !== true) setOpen(false);
        }
      }, 0);
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      data.subscription.unsubscribe();
    };
  }, []);
  if (!owner) return null;
  if (!open)
    return (
      <button
        className="fixed top-2 right-2 z-50 rounded bg-indigo-700 text-white px-3 py-2"
        onClick={() => setOpen(true)}
      >
        Administrar licencias
      </button>
    );
  return <Panel close={() => setOpen(false)} />;
}

function Panel({ close }: { close: () => void }) {
  const [query, setQuery] = useState('');
  const [rows, setRows] = useState<Account[]>([]);
  const [allRows, setAllRows] = useState<Account[]>([]);
  const [extras, setExtras] = useState<AccountExtras | null>(null);
  const [pending, setPending] = useState<PendingAccount[] | null>(null);
  const [filter, setFilter] = useState<StateFilter>('all');
  const [sortKey, setSortKey] = useState<SortKey>('expires_at');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [selected, select] = useState<Account | null>(null);
  const [loading, setLoading] = useState(false);
  const [msg, message] = useState('');
  const [error, setError] = useState('');
  const [revision, refresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const retry = useRef<{ key: string; id: string } | null>(null);

  const fetchAccounts = useCallback(async (searchText: string) => {
    const result = await supabase!.rpc('studio_panel_accounts', {
      search_text: searchText,
    });
    if (result.error) throw result.error;
    return (result.data ?? []) as Account[];
  }, []);

  // Lista visible (con búsqueda) y lista completa (para estadísticas).
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setError('');
    const timer = setTimeout(async () => {
      try {
        const [list, all] = await Promise.all([
          fetchAccounts(query),
          query === '' ? Promise.resolve(null) : fetchAccounts(''),
        ]);
        if (!alive) return;
        setRows(list);
        setAllRows(all ?? list);
      } catch {
        if (!alive) return;
        setRows([]);
        setError('No se pudieron cargar las cuentas. Comprueba tu conexión y permiso.');
      } finally {
        if (alive) setLoading(false);
      }
    }, 200);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query, revision, fetchAccounts]);

  useEffect(() => {
    let alive = true;
    (async () => {
      const result = await supabase!.rpc('studio_panel_accounts_extra');
      if (!alive) return;
      if (result.error) {
        setExtras(null);
        return;
      }
      const map: AccountExtras = {};
      for (const r of (result.data ?? []) as {
        account_id: string;
        approved: boolean;
        created_at: string | null;
      }[]) {
        map[r.account_id] = { approved: r.approved, created_at: r.created_at };
      }
      setExtras(map);
    })();
    return () => {
      alive = false;
    };
  }, [revision]);

  // Cuentas pendientes de aprobación con su correo (RPC opcional):
  // incluye a quien se acaba de registrar y aún no tiene licencia,
  // aunque la lista base de licencias no lo traiga.
  useEffect(() => {
    let alive = true;
    (async () => {
      const result = await supabase!.rpc('studio_panel_pending_accounts');
      if (!alive) return;
      if (result.error) {
        setPending(null);
        return;
      }
      setPending((result.data ?? []) as PendingAccount[]);
    })();
    return () => {
      alive = false;
    };
  }, [revision]);

  const visiblePending = useMemo(
    () => (pending ? buildPendingAccounts(pending, query) : []),
    [pending, query],
  );

  const stats = useMemo(() => computeStats(allRows, extras), [allRows, extras]);
  const visible = useMemo(
    () =>
      sortAccounts(
        rows.filter((a) => matchesFilter(a, filter, extras)),
        sortKey,
        sortDir,
      ),
    [rows, filter, extras, sortKey, sortDir],
  );
  const selectedFresh = selected
    ? (rows.find((a) => a.account_id === selected.account_id) ?? selected)
    : null;

  function onSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortKey(key);
      setSortDir('asc');
    }
  }

  /** Ejecuta una acción con confirmación, bloqueo e idempotencia por reintento. */
  async function runAction(
    keyParts: (string | number)[],
    description: string,
    call: (requestId: string) => PromiseLike<{ error: unknown }>,
    doneText: string,
  ) {
    if (
      !selectedFresh ||
      lock.current ||
      !window.confirm(`${description}\nCuenta: ${selectedFresh.email}`)
    )
      return;
    lock.current = true;
    setBusy(true);
    message('');
    setError('');
    const key = JSON.stringify([selectedFresh.account_id, ...keyParts]);
    try {
      if (retry.current?.key !== key) retry.current = { key, id: crypto.randomUUID() };
      const result = await call(retry.current.id);
      if (result.error) throw result.error;
      retry.current = null;
      message(doneText);
      select(null);
      refresh((x) => x + 1);
    } catch {
      setError(
        'No se pudo confirmar el cambio. Reintenta la misma acción o actualiza la lista para comprobar el estado.',
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  const onChange = (action: string, amount: number, description: string) =>
    runAction(
      [action, amount],
      description,
      (requestId) =>
        supabase!.rpc('studio_panel_change', {
          request_id: requestId,
          target: selectedFresh!.account_id,
          action,
          amount,
        }),
      `Cambio guardado para ${selectedFresh!.email}.`,
    );

  const onExtend = (days: number, description: string) =>
    runAction(
      ['extend', days],
      description,
      (requestId) =>
        supabase!.rpc('studio_panel_extend', {
          request_id: requestId,
          target: selectedFresh!.account_id,
          days,
        }),
      `Licencia extendida ${days} días para ${selectedFresh!.email}.`,
    );

  const onGrantTrial = (minutes: number, description: string) =>
    runAction(
      ['grant_trial', minutes],
      description,
      (requestId) =>
        supabase!.rpc('studio_panel_grant_trial', {
          request_id: requestId,
          target: selectedFresh!.account_id,
          minutes,
        }),
      `Nueva prueba guardada para ${selectedFresh!.email}.`,
    );

  const onRevoke = () =>
    runAction(
      ['revoke'],
      '¿Quitar la licencia por completo? La cuenta quedará «Sin licencia», como si nunca se le hubiera dado. No es una suspensión: no quedará ninguna licencia que reactivar.',
      (requestId) =>
        supabase!.rpc('studio_panel_revoke_license', {
          request_id: requestId,
          target: selectedFresh!.account_id,
        }),
      `Licencia eliminada para ${selectedFresh!.email}. La cuenta quedó sin licencia.`,
    );

  async function onSetApproved(approved: boolean) {
    if (
      !selectedFresh ||
      lock.current ||
      !window.confirm(
        `${approved ? '¿Aprobar' : '¿Revocar la aprobación de'} la cuenta?\nCuenta: ${selectedFresh.email}`,
      )
    )
      return;
    lock.current = true;
    setBusy(true);
    message('');
    setError('');
    try {
      const result = await supabase!.rpc('studio_panel_set_approved', {
        target: selectedFresh.account_id,
        approved_value: approved,
      });
      if (result.error) throw result.error;
      message(
        approved
          ? `Cuenta aprobada: ${selectedFresh.email}.`
          : `Aprobación revocada: ${selectedFresh.email}.`,
      );
      select(null);
      refresh((x) => x + 1);
    } catch {
      setError('No se pudo guardar la aprobación. Reintenta o actualiza la lista.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  /** Aprueba una cuenta recién registrada desde la lista de pendientes. */
  async function onApprovePending(p: PendingAccount) {
    if (lock.current || !window.confirm(`¿Aprobar la cuenta?\nCuenta: ${p.email}`)) return;
    lock.current = true;
    setBusy(true);
    message('');
    setError('');
    try {
      const result = await supabase!.rpc('studio_panel_set_approved', {
        target: p.account_id,
        approved_value: true,
      });
      if (result.error) throw result.error;
      message(`Cuenta aprobada: ${p.email}.`);
      refresh((x) => x + 1);
    } catch {
      setError('No se pudo guardar la aprobación. Reintenta o actualiza la lista.');
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }

  function exportCsv() {
    const csv = accountsToCsv(visible, extras);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cuentas-shortstudio-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <main
      aria-label="Administración de licencias"
      className="fixed inset-0 z-[100] overflow-y-auto bg-slate-950 text-white p-4 sm:p-6"
    >
      <div className="max-w-5xl mx-auto space-y-4">
        <header className="flex flex-wrap justify-between items-center gap-3">
          <h1 className="text-2xl font-bold">Administrar licencias</h1>
          <button className={control} disabled={busy} onClick={close}>
            Cerrar panel
          </button>
        </header>

        <StatsCards stats={stats} />
        <ExpiringBanner count={stats.expiringSoon} onShow={() => setFilter('expiring')} />

        {pending !== null && visiblePending.length > 0 && (
          <section
            aria-label="Cuentas pendientes de aprobación"
            className="rounded-xl border border-orange-500/40 bg-orange-500/10 p-4 space-y-3"
          >
            <h2 className="font-semibold text-orange-200">
              Cuentas pendientes de aprobación ({visiblePending.length})
            </h2>
            <p className="text-sm text-slate-300">
              Se registraron solos y están esperando tu aprobación. Sin aprobarlas no pueden entrar,
              aunque les des una licencia.
            </p>
            <ul className="space-y-2">
              {visiblePending.map((p) => (
                <li
                  key={p.account_id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-700 bg-slate-900/70 px-3 py-2"
                >
                  <div>
                    <p className="text-sm">{p.email}</p>
                    <p className="text-xs text-slate-400">
                      Registrada el {formatDateTime(p.created_at)}
                    </p>
                  </div>
                  <button
                    className={control}
                    disabled={busy}
                    onClick={() => void onApprovePending(p)}
                  >
                    Aprobar cuenta
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="flex flex-wrap items-end gap-3">
          <label className="block grow min-w-56">
            Buscar por correo o nombre
            <input
              className={`${control} block w-full mt-1`}
              disabled={busy}
              value={query}
              placeholder="Escribe un correo"
              onChange={(e) => {
                setQuery(e.target.value);
                select(null);
              }}
            />
          </label>
          <button
            className={control}
            disabled={busy}
            onClick={() => {
              select(null);
              refresh((x) => x + 1);
            }}
          >
            Actualizar lista
          </button>
          <button className={control} disabled={busy || visible.length === 0} onClick={exportCsv}>
            Exportar CSV
          </button>
        </div>

        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrar por estado">
          {STATE_FILTERS.filter((f) => f.key !== 'unapproved' || extras !== null).map((f) => (
            <button
              key={f.key}
              type="button"
              disabled={busy}
              onClick={() => setFilter(f.key)}
              className={`rounded-full border px-3 py-1.5 text-sm disabled:opacity-50 ${
                filter === f.key
                  ? 'bg-indigo-700 border-indigo-500 text-white'
                  : 'bg-slate-800 border-slate-600 hover:bg-slate-700'
              }`}
              aria-pressed={filter === f.key}
            >
              {f.label}
            </button>
          ))}
        </div>

        {msg && <p role="status">{msg}</p>}
        {error && (
          <p role="alert" className="text-amber-300">
            {error}
          </p>
        )}
        {!extras && (
          <p className="text-sm text-slate-400">
            Funciones extra sin activar: aprobar cuentas desde el panel, extender licencias por días
            exactos o hasta una fecha, quitar una licencia por completo y dar otra prueba a quien ya
            tuvo una. Se activan ejecutando una vez <code>supabase/admin-panel.sql</code> en el SQL
            Editor de Supabase.
          </p>
        )}
        {extras && pending === null && (
          <p className="text-sm text-slate-400">
            Para ver aquí las cuentas recién registradas que esperan aprobación, vuelve a ejecutar{' '}
            <code>supabase/admin-panel.sql</code> en el SQL Editor de Supabase (es idempotente: no
            se pierde ningún dato).
          </p>
        )}

        {loading ? (
          <p aria-busy="true">Cargando cuentas…</p>
        ) : error ? null : visible.length === 0 ? (
          <p className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-6 text-center text-slate-300">
            {rows.length === 0
              ? 'No se encontraron cuentas.'
              : 'Ninguna cuenta coincide con el filtro elegido.'}
          </p>
        ) : (
          <AccountTable
            rows={visible}
            extras={extras}
            selectedId={selected?.account_id ?? null}
            sortKey={sortKey}
            sortDir={sortDir}
            busy={busy}
            onSort={onSort}
            onSelect={(a) => {
              select(a);
              message('');
              setError('');
            }}
          />
        )}
        {!loading && rows.length >= ROW_CAP && (
          <p className="text-sm text-slate-400">
            Se muestran hasta {ROW_CAP} cuentas por búsqueda. Escribe un correo más específico si no
            ves la que buscas.
          </p>
        )}
      </div>

      {selectedFresh && (
        <AccountDetail
          account={selectedFresh}
          extra={extras?.[selectedFresh.account_id] ?? null}
          extrasAvailable={extras !== null}
          busy={busy}
          onClose={() => select(null)}
          onChange={onChange}
          onExtend={onExtend}
          onSetApproved={onSetApproved}
          onGrantTrial={onGrantTrial}
          onRevoke={onRevoke}
        />
      )}
    </main>
  );
}
