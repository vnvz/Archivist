/** Cores por elemento (só visual; valores de `/option/search` → `element`). */
export const ELEMENT_COLORS: Readonly<Record<string, string>> = {
  NORM: '#a3adb8',
  FIRE: '#e5583f',
  WATER: '#3f8fe0',
  WIND: '#46c27f',
  ARCANE: '#b36ad8',
  LUXEM: '#e9c44c',
  UMBRA: '#7b55c0',
  CRUX: '#c96a3c',
  EXALTED: '#f1e3b8',
  NEOS: '#4fd1d1',
  TERA: '#a88054',
  ASTRA: '#7084e0',
  EXIA: '#d86ea0',
};
export const elementColor = (id: string) => ELEMENT_COLORS[id] ?? '#8090a0';
