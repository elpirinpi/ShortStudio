import { describe, expect, it } from 'vitest';
import {
  signupOutcomeFromResult,
  signupSuccessMessage,
} from '../src/components/authFlow';

describe('signupOutcomeFromResult', () => {
  it('con sesión activa el resultado es «session»', () => {
    expect(signupOutcomeFromResult(true)).toBe('session');
  });

  it('sin sesión hay que confirmar el correo', () => {
    expect(signupOutcomeFromResult(false)).toBe('confirm-email');
  });
});

describe('signupSuccessMessage', () => {
  it('con sesión avisa de la aprobación pendiente, sin pedir confirmar el correo', () => {
    const msg = signupSuccessMessage('session');
    expect(msg).toContain('pendiente de aprobación');
    expect(msg).not.toContain('enlace de confirmación');
  });

  it('sin sesión pide confirmar el correo y después la aprobación', () => {
    const msg = signupSuccessMessage('confirm-email');
    expect(msg).toContain('enlace de confirmación');
    expect(msg).toContain('pendiente de aprobación');
  });

  it('ningún mensaje promete avisos automáticos', () => {
    for (const outcome of ['session', 'confirm-email'] as const) {
      const msg = signupSuccessMessage(outcome).toLowerCase();
      expect(msg).not.toContain('te avisaremos');
      expect(msg).not.toContain('te notificaremos');
    }
  });
});
