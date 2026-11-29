/**
 * Utilidades compartidas por los stores de Zustand.
 *
 * `SetStateAction` replica la semántica del setter de `useState` de React:
 * acepta un valor directo o una función que recibe el valor anterior. Así,
 * el código que antes usaba `useState` puede migrar a un store sin cambiar
 * las llamadas existentes.
 */
export type SetStateAction<T> = T | ((prev: T) => T);

export function resolveSetStateAction<T>(prev: T, action: SetStateAction<T>): T {
  return typeof action === 'function' ? (action as (prev: T) => T)(prev) : action;
}
