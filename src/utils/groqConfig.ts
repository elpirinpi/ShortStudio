import type { AppSettings, GroqConfig } from '../types/editor';

/**
 * Configuración efectiva de Groq: solo si la opción está activa y hay clave.
 * Extraída de App.tsx para reutilizarla y poder probarla de forma aislada.
 */
export function groqConfigFromSettings(s: AppSettings): GroqConfig | null {
  const key = s.groqApiKey?.trim();
  if (!s.groqEnabled || !key) return null;
  return { apiKey: key, sttModel: s.groqSttModel ?? 'whisper-large-v3-turbo' };
}

/** Motivo por el que Groq no puede usarse con estos ajustes, si lo hay. */
export function groqSettingsIssue(s: AppSettings): string | null {
  if (s.groqEnabled && !s.groqApiKey?.trim()) {
    return 'Groq está activado en Ajustes pero no hay clave guardada en este equipo: pégala en Ajustes → Groq y vuelve a intentarlo';
  }
  return null;
}
