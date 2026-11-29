import { describe, expect, it } from 'vitest';
import {
  accountsToCsv,
  badgeKey,
  buildPendingAccounts,
  canRevokeLicense,
  computeStats,
  daysUntil,
  isExpiringSoon,
  isPendingApproval,
  isRepeatTrial,
  matchesFilter,
  sortAccounts,
  visibleStateLabel,
  type Account,
  type AccountExtras,
  type PendingAccount,
} from '../src/components/owner/types';

const NOW = new Date('2026-11-29T12:00:00Z').getTime();
const inDays = (d: number) => new Date(NOW + d * 86400000).toISOString();

const paid = (over: Partial<Account> = {}): Account => ({
  account_id: 'a1',
  email: 'uno@example.com',
  state: 'paid',
  expires_at: inDays(90),
  ...over,
});

describe('daysUntil e isExpiringSoon', () => {
  it('devuelve null sin fecha y días redondeando hacia arriba', () => {
    expect(daysUntil(null, NOW)).toBeNull();
    expect(daysUntil(inDays(3), NOW)).toBe(3);
    expect(daysUntil(inDays(-2), NOW)).toBe(-2);
  });

  it('marca por vencer solo activas a 7 días o menos', () => {
    expect(isExpiringSoon(paid({ expires_at: inDays(7) }), NOW)).toBe(true);
    expect(isExpiringSoon(paid({ expires_at: inDays(8) }), NOW)).toBe(false);
    expect(
      isExpiringSoon(paid({ state: 'trial', expires_at: inDays(1) }), NOW),
    ).toBe(true);
    expect(
      isExpiringSoon(paid({ state: 'expired', expires_at: inDays(1) }), NOW),
    ).toBe(false);
    expect(
      isExpiringSoon(paid({ state: 'paid', expires_at: inDays(-1) }), NOW),
    ).toBe(false);
  });

  it('la etiqueta visible y el distintivo reflejan el aviso de vencimiento', () => {
    const soon = paid({ expires_at: inDays(2) });
    expect(badgeKey(soon, NOW)).toBe('expiring');
    expect(visibleStateLabel(soon, NOW)).toContain('por vencer');
    expect(visibleStateLabel(paid(), NOW)).toBe('Licencia activa');
  });
});

describe('computeStats', () => {
  const rows: Account[] = [
    paid(),
    paid({ account_id: 'a2', email: 'dos@example.com', expires_at: inDays(3) }),
    paid({ account_id: 'a3', email: 'tres@example.com', state: 'trial', expires_at: inDays(30) }),
    paid({ account_id: 'a4', email: 'cuatro@example.com', state: 'expired', expires_at: inDays(-5) }),
    paid({ account_id: 'a5', email: 'cinco@example.com', state: 'suspended' }),
    paid({ account_id: 'a6', email: 'seis@example.com', state: 'waiting', expires_at: null }),
    paid({ account_id: 'a7', email: 'siete@example.com', state: 'none', expires_at: null }),
  ];
  const extras: AccountExtras = {
    a6: { approved: false, created_at: inDays(-1) },
    a7: { approved: true, created_at: inDays(-10) },
  };

  it('cuenta cada estado y las que vencen pronto', () => {
    const s = computeStats(rows, extras, NOW);
    expect(s.total).toBe(7);
    expect(s.active).toBe(2);
    expect(s.trial).toBe(1);
    expect(s.expiringSoon).toBe(1);
    expect(s.expired).toBe(1);
    expect(s.suspended).toBe(1);
    expect(s.waiting).toBe(1);
    expect(s.none).toBe(1);
    expect(s.pendingApproval).toBe(1);
  });

  it('sin datos extra, pendingApproval es null y no hay pendientes', () => {
    const s = computeStats(rows, null, NOW);
    expect(s.pendingApproval).toBeNull();
    expect(isPendingApproval(rows[5], null)).toBe(false);
    expect(isPendingApproval(rows[5], extras)).toBe(true);
  });
});

describe('matchesFilter y sortAccounts', () => {
  const rows: Account[] = [
    paid({ account_id: 'b', email: 'b@example.com', expires_at: inDays(50) }),
    paid({ account_id: 'a', email: 'a@example.com', state: 'expired', expires_at: inDays(-1) }),
    paid({ account_id: 'c', email: 'c@example.com', state: 'none', expires_at: null }),
  ];

  it('filtra por estado base y por vencer', () => {
    expect(rows.filter((r) => matchesFilter(r, 'all', null, NOW))).toHaveLength(3);
    expect(rows.filter((r) => matchesFilter(r, 'expired', null, NOW))).toHaveLength(1);
    expect(
      rows.filter((r) =>
        matchesFilter(r, 'expiring', null, NOW),
      ),
    ).toHaveLength(0);
  });

  it('ordena por vencimiento con los nulos al final y por correo', () => {
    const byExpiry = sortAccounts(rows, 'expires_at', 'asc');
    expect(byExpiry.map((r) => r.account_id)).toEqual(['a', 'b', 'c']);
    const byEmailDesc = sortAccounts(rows, 'email', 'desc');
    expect(byEmailDesc.map((r) => r.email)).toEqual([
      'c@example.com',
      'b@example.com',
      'a@example.com',
    ]);
  });
});

describe('canRevokeLicense e isRepeatTrial (visibilidad de acciones)', () => {
  const withState = (state: string): Account =>
    paid({ state, expires_at: state === 'none' || state === 'waiting' ? null : inDays(10) });

  it('sin licencia no se puede revocar ni es repetición de prueba', () => {
    const a = withState('none');
    expect(canRevokeLicense(a)).toBe(false);
    expect(isRepeatTrial(a)).toBe(false);
  });

  it('con licencia o prueba (activa, vencida, suspendida o pendiente) sí', () => {
    for (const state of ['paid', 'trial', 'expired', 'suspended', 'waiting']) {
      const a = withState(state);
      expect(canRevokeLicense(a)).toBe(true);
      expect(isRepeatTrial(a)).toBe(true);
    }
  });
});

describe('buildPendingAccounts (pendientes de aprobación)', () => {
  const pending: PendingAccount[] = [
    { account_id: 'p2', email: 'segunda@example.com', created_at: inDays(-1) },
    { account_id: 'p1', email: 'primera@example.com', created_at: inDays(-5) },
    { account_id: 'p3', email: 'sinfecha@example.com', created_at: null },
  ];

  it('ordena por fecha de registro, la más antigua primero y sin fecha al final', () => {
    expect(buildPendingAccounts(pending, '').map((p) => p.account_id)).toEqual([
      'p1',
      'p2',
      'p3',
    ]);
  });

  it('filtra por el texto de búsqueda sin distinguir mayúsculas', () => {
    expect(buildPendingAccounts(pending, 'PRIMERA').map((p) => p.account_id)).toEqual([
      'p1',
    ]);
    expect(buildPendingAccounts(pending, 'nadie')).toHaveLength(0);
  });

  it('elimina duplicados por cuenta', () => {
    const dup: PendingAccount[] = [
      ...pending,
      { account_id: 'p1', email: 'primera@example.com', created_at: inDays(-5) },
    ];
    expect(buildPendingAccounts(dup, '')).toHaveLength(3);
  });
});

describe('accountsToCsv', () => {
  it('incluye cabecera, BOM y escapa comillas', () => {
    const csv = accountsToCsv(
      [paid({ email: 'con"comilla@example.com' })],
      { a1: { approved: true, created_at: inDays(-20) } },
      NOW,
    );
    expect(csv.startsWith('﻿correo,')).toBe(true);
    expect(csv).toContain('"con""comilla@example.com"');
    expect(csv).toContain('Licencia activa');
    expect(csv).toContain('"sí"');
  });
});
