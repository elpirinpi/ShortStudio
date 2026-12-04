import { describe, expect, it } from 'vitest';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../src/types/editor';
import { groqConfigFromSettings, groqSettingsIssue } from '../src/utils/groqConfig';

function withGroq(overrides: Partial<AppSettings>): AppSettings {
  return { ...DEFAULT_APP_SETTINGS, ...overrides };
}

describe('groqConfigFromSettings', () => {
  it('devuelve null cuando Groq está desactivado', () => {
    expect(groqConfigFromSettings(withGroq({ groqEnabled: false, groqApiKey: 'k' }))).toBeNull();
  });

  it('devuelve null cuando no hay clave', () => {
    expect(groqConfigFromSettings(withGroq({ groqEnabled: true, groqApiKey: '   ' }))).toBeNull();
  });

  it('usa el modelo por defecto y recorta la clave', () => {
    expect(groqConfigFromSettings(withGroq({ groqEnabled: true, groqApiKey: '  abc  ' }))).toEqual({
      apiKey: 'abc',
      sttModel: 'whisper-large-v3-turbo',
    });
  });

  it('respeta el modelo indicado', () => {
    expect(
      groqConfigFromSettings(
        withGroq({ groqEnabled: true, groqApiKey: 'k', groqSttModel: 'whisper-large-v3' }),
      ),
    ).toEqual({ apiKey: 'k', sttModel: 'whisper-large-v3' });
  });
});

describe('groqSettingsIssue', () => {
  it('no reporta problema si Groq está desactivado', () => {
    expect(groqSettingsIssue(withGroq({ groqEnabled: false }))).toBeNull();
  });

  it('avisa cuando está activado y falta la clave', () => {
    expect(groqSettingsIssue(withGroq({ groqEnabled: true, groqApiKey: '   ' }))).toContain('Groq');
  });

  it('no reporta problema si hay clave', () => {
    expect(groqSettingsIssue(withGroq({ groqEnabled: true, groqApiKey: 'k' }))).toBeNull();
  });
});
