import { defineConfig } from 'vitest/config';

/**
 * Pruebas unitarias de la lógica pura (tiempos de clip, SRT, limpieza
 * de audio, constructor ASS y perfil de audio). Entorno Node: los
 * módulos probados no necesitan DOM; el perfil de audio se prueba con
 * fetch simulado y su ruta de demostración.
 */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
  },
});
