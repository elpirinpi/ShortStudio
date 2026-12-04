import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/lib/supabase', () => ({ supabase: null }));
import { libraryName, getAllProjects } from '../src/utils/db';
describe('biblioteca privada', () => {
  it('separa usuarios y no abre el almacén compartido antiguo', () => {
    const a = libraryName('00000000-0000-4000-8000-000000000001');
    expect(a).not.toBe(libraryName('00000000-0000-4000-8000-000000000002'));
    expect(a).not.toBe('kellyclip_studio_v1');
  });
  it('no abre una biblioteca sin sesión', async () => {
    await expect(getAllProjects()).rejects.toThrow('Inicia sesión');
  });
});
