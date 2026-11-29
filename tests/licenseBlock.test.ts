import { describe, expect, it } from 'vitest';
import {
  SUPPORT_WHATSAPP_DISPLAY,
  SUPPORT_WHATSAPP_URL,
  licenseBlockContent,
} from '../src/components/licenseBlock';

describe('licenseBlockContent (pantalla de bloqueo del editor)', () => {
  it('el contacto es el WhatsApp de Kelly con su enlace wa.me', () => {
    expect(SUPPORT_WHATSAPP_DISPLAY).toBe('849-398-7411');
    expect(SUPPORT_WHATSAPP_URL).toBe('https://wa.me/18493987411');
  });

  it('sin licencia: pide contactar por WhatsApp para activarla', () => {
    const c = licenseBlockContent('none');
    expect(c.showContact).toBe(true);
    expect(c.title).toContain('no tiene licencia');
    expect(c.body).toContain('WhatsApp');
  });

  it('vencida: mensaje propio y contacto para renovar', () => {
    const c = licenseBlockContent('expired');
    expect(c.showContact).toBe(true);
    expect(c.title).toContain('vencido');
    expect(c.body).toContain('renovar');
  });

  it('suspendida: mensaje propio, distinto de los otros dos', () => {
    const c = licenseBlockContent('suspended');
    expect(c.showContact).toBe(true);
    expect(c.title).toContain('suspendida');
    expect(c.title).not.toBe(licenseBlockContent('none').title);
    expect(c.title).not.toBe(licenseBlockContent('expired').title);
  });

  it('avisos de conexión o comprobación no muestran el contacto', () => {
    const c = licenseBlockContent('info');
    expect(c.showContact).toBe(false);
    expect(c.body).toBeNull();
  });
});
