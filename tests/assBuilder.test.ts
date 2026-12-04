import { describe, expect, it } from 'vitest';
import { buildAssSubtitles, type AssBuilderSettings } from '../server/assBuilder';

function baseSettings(overrides: Partial<AssBuilderSettings> = {}): AssBuilderSettings {
  return {
    width: 1080,
    height: 1920,
    trimStart: 0,
    trimEnd: 10,
    speed: 1,
    subUpper: false,
    subSize: 64,
    subY: 68,
    subStroke: 4,
    subShadow: 2,
    subColor: '#ffffff',
    subHighlight: '#facc15',
    subStrokeColor: '#000000',
    subBgColor: '#000000',
    subBgMode: 'none',
    ...overrides,
  };
}

describe('buildAssSubtitles: cabecera y estilos', () => {
  it('incluye Script Info con la resolución y los estilos', () => {
    const ass = buildAssSubtitles([], baseSettings());
    expect(ass).toContain('[Script Info]');
    expect(ass).toContain('PlayResX: 1080');
    expect(ass).toContain('PlayResY: 1920');
    expect(ass).toContain('[V4+ Styles]');
    expect(ass).toContain('[Events]');
  });

  it('convierte los colores hex a formato ASS (AABBGGRR)', () => {
    const ass = buildAssSubtitles([], baseSettings({ subColor: '#ff0000' }));
    // Rojo en ASS: &H000000FF (alfa 00, azul 00, verde 00, rojo FF)
    expect(ass).toContain('&H000000FF');
  });

  it('limita el tamaño de fuente entre 24 y 120', () => {
    expect(buildAssSubtitles([], baseSettings({ subSize: 500 }))).toContain('Arial,120,');
    expect(buildAssSubtitles([], baseSettings({ subSize: 1 }))).toContain('Arial,24,');
  });

  it('con fondo de caja usa BorderStyle 3 y alfa de fondo 33', () => {
    const ass = buildAssSubtitles([], baseSettings({ subBgMode: 'line-box' }));
    expect(ass).toContain(',3,');
    expect(ass).toContain('&H33000000');
  });
});

describe('buildAssSubtitles: eventos', () => {
  it('genera un Dialogue por subtítulo dentro del rango', () => {
    const ass = buildAssSubtitles(
      [
        { start: 1.5, end: 2.25, text: 'hola' },
        { start: 20, end: 21, text: 'fuera de rango' },
      ],
      baseSettings(),
    );
    expect(ass).toContain('Dialogue: 0,0:00:01.50,0:00:02.25,Default');
    expect(ass).not.toContain('fuera de rango');
    expect(ass).toContain('{\\an5\\pos(540,1306)}hola');
  });

  it('escapa llaves y barras del texto', () => {
    const ass = buildAssSubtitles(
      [{ start: 0, end: 2, text: 'ojo {esto} y \\ barra' }],
      baseSettings(),
    );
    expect(ass).toContain('ojo \\{esto\\} y \\\\ barra');
  });

  it('los saltos de línea se convierten a \\N', () => {
    const ass = buildAssSubtitles([{ start: 0, end: 2, text: 'línea1\nlínea2' }], baseSettings());
    expect(ass).toContain('línea1\\Nlínea2');
  });

  it('resalta las palabras entre asteriscos con el color de resaltado', () => {
    const ass = buildAssSubtitles(
      [{ start: 0, end: 2, text: 'esto es *clave* hoy' }],
      baseSettings(),
    );
    // Amarillo #facc15 en ASS: &H0015CCFA
    expect(ass).toContain('{\\c&H0015CCFA}clave{\\c&H00FFFFFF}');
  });

  it('subUpper pasa el texto a mayúsculas', () => {
    const ass = buildAssSubtitles(
      [{ start: 0, end: 2, text: 'hola mundo' }],
      baseSettings({ subUpper: true }),
    );
    expect(ass).toContain('HOLA MUNDO');
  });

  it('la velocidad divide los tiempos de salida', () => {
    const ass = buildAssSubtitles(
      [{ start: 2, end: 4, text: 'rápido' }],
      baseSettings({ speed: 2 }),
    );
    expect(ass).toContain('Dialogue: 0,0:00:01.00,0:00:02.00,Default');
  });

  it('con segmentos de voz, el tiempo se comprime saltando los cortes', () => {
    const ass = buildAssSubtitles(
      [{ start: 4.5, end: 5.5, text: 'tras el corte' }],
      baseSettings({
        speechSegments: [
          { start: 0, end: 2 },
          { start: 4, end: 6 },
        ],
      }),
    );
    expect(ass).toContain('Dialogue: 0,0:00:02.50,0:00:03.50,Default');
  });

  it('un subtítulo entero dentro de un corte desaparece', () => {
    const ass = buildAssSubtitles(
      [{ start: 2.5, end: 3.5, text: 'en el hueco' }],
      baseSettings({
        speechSegments: [
          { start: 0, end: 2 },
          { start: 4, end: 6 },
        ],
      }),
    );
    expect(ass).not.toContain('en el hueco');
  });
});

describe('buildAssSubtitles: gancho (hook)', () => {
  it('sin gancho no hay eventos en la capa 2', () => {
    const ass = buildAssSubtitles([{ start: 0, end: 2, text: 'x' }], baseSettings());
    expect(ass).not.toContain('Dialogue: 2,');
  });

  it('con gancho activado aparece con estilo Hook y su duración', () => {
    const ass = buildAssSubtitles(
      [],
      baseSettings({
        hook: { enabled: true, text: '¡No te lo pierdas!', durationSec: 3 },
      }),
    );
    expect(ass).toContain('Dialogue: 2,0:00:00.00,0:00:03.00,Hook');
    expect(ass).toContain('¡No te lo pierdas!');
  });

  it('gancho sin texto no se emite aunque esté activado', () => {
    const ass = buildAssSubtitles([], baseSettings({ hook: { enabled: true, text: '  ' } }));
    expect(ass).not.toContain('Dialogue: 2,');
  });
});
