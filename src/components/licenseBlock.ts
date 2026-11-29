// Textos y contacto de la pantalla de bloqueo por licencia del editor
// (LicensedStudio). La lógica de comprobación no vive aquí: esto solo
// decide qué se le dice al usuario según el motivo del bloqueo.

/** Motivo del bloqueo: los tres casos de licencia y el resto (avisos). */
export type LicenseBlockKind = 'none' | 'expired' | 'suspended' | 'info';

/** WhatsApp de contacto de Kelly para pedir o renovar la licencia. */
export const SUPPORT_WHATSAPP_DISPLAY = '849-398-7411';
export const SUPPORT_WHATSAPP_URL = 'https://wa.me/18493987411';

export interface LicenseBlockContent {
  title: string;
  /** Texto fijo del caso; null en «info», donde manda el motivo concreto. */
  body: string | null;
  /** Si se muestra el bloque de contacto por WhatsApp. */
  showContact: boolean;
}

export function licenseBlockContent(kind: LicenseBlockKind): LicenseBlockContent {
  switch (kind) {
    case 'none':
      return {
        title: 'Tu cuenta no tiene licencia todavía',
        body: 'Para usar ShortStudio necesitas una licencia activa. Escríbenos por WhatsApp y te la activamos enseguida para que puedas empezar a editar.',
        showContact: true,
      };
    case 'expired':
      return {
        title: 'Tu licencia ha vencido',
        body: 'No te preocupes: tus proyectos siguen guardados en este equipo. Escríbenos por WhatsApp para renovar tu licencia y seguir editando.',
        showContact: true,
      };
    case 'suspended':
      return {
        title: 'Tu cuenta está suspendida',
        body: 'El acceso de esta cuenta está suspendido por el momento. Si crees que es un error o quieres reactivarla, escríbenos por WhatsApp y lo revisamos contigo.',
        showContact: true,
      };
    default:
      return { title: 'Acceso a ShortStudio', body: null, showContact: false };
  }
}
