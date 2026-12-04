import {
  STATE_BADGE,
  formatDateTime,
  isPendingApproval,
  remainingLabel,
  visibleStateLabel,
  badgeKey,
  type Account,
  type AccountExtras,
  type SortDir,
  type SortKey,
} from './types';

interface Props {
  rows: Account[];
  extras: AccountExtras | null;
  selectedId: string | null;
  sortKey: SortKey;
  sortDir: SortDir;
  busy: boolean;
  onSort: (key: SortKey) => void;
  onSelect: (a: Account) => void;
}

function SortHeader({
  label,
  k,
  sortKey,
  sortDir,
  onSort,
}: {
  label: string;
  k: SortKey;
  sortKey: SortKey;
  sortDir: SortDir;
  onSort: (key: SortKey) => void;
}) {
  const active = sortKey === k;
  return (
    <th scope="col" className="px-3 py-2 text-left font-medium">
      <button
        type="button"
        onClick={() => onSort(k)}
        className="inline-flex items-center gap-1 hover:text-white"
        aria-sort={active ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined}
      >
        {label}
        <span aria-hidden="true" className="text-xs">
          {active ? (sortDir === 'asc' ? '▲' : '▼') : '↕'}
        </span>
      </button>
    </th>
  );
}

export function AccountTable({
  rows,
  extras,
  selectedId,
  sortKey,
  sortDir,
  busy,
  onSort,
  onSelect,
}: Props) {
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-700">
      <table className="w-full min-w-[640px] text-sm">
        <thead className="bg-slate-900 text-slate-300">
          <tr>
            <SortHeader
              label="Correo"
              k="email"
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={onSort}
            />
            <SortHeader
              label="Estado"
              k="state"
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={onSort}
            />
            <SortHeader
              label="Vencimiento"
              k="expires_at"
              sortKey={sortKey}
              sortDir={sortDir}
              onSort={onSort}
            />
            <th scope="col" className="px-3 py-2 text-left font-medium">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((a) => {
            const pending = isPendingApproval(a, extras);
            const selected = a.account_id === selectedId;
            return (
              <tr
                key={a.account_id}
                className={`border-t border-slate-800 ${
                  selected ? 'bg-indigo-950/60' : 'hover:bg-slate-900/70'
                }`}
              >
                <td className="px-3 py-2 break-all">{a.email}</td>
                <td className="px-3 py-2">
                  <span className="flex flex-wrap gap-1">
                    <span
                      className={`inline-block rounded-full border px-2 py-0.5 text-xs ${STATE_BADGE[badgeKey(a)]}`}
                    >
                      {visibleStateLabel(a)}
                    </span>
                    {pending && (
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-xs ${STATE_BADGE.unapproved}`}
                      >
                        Pendiente de aprobación
                      </span>
                    )}
                  </span>
                </td>
                <td className="px-3 py-2 whitespace-nowrap">
                  {a.expires_at ? (
                    <>
                      {formatDateTime(a.expires_at)}
                      <span className="block text-xs text-slate-400">{remainingLabel(a)}</span>
                    </>
                  ) : (
                    '—'
                  )}
                </td>
                <td className="px-3 py-2 text-right">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onSelect(a)}
                    className="rounded bg-slate-800 border border-slate-600 px-3 py-1.5 disabled:opacity-50 hover:bg-slate-700"
                  >
                    {selected ? 'Gestionando…' : 'Gestionar'}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
