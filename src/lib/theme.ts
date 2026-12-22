/**
 * Thème clair ou sombre.
 * « heure » (par défaut) : clair en journée, sombre le soir et la nuit, quel que soit le réglage du téléphone.
 */
export type ThemeMode = 'heure' | 'systeme' | 'clair' | 'sombre';
export const THEME_KEY = 'dayboost.theme';
export const DAY_START = 7; // 7 h
export const DAY_END = 20; // 20 h

export const THEME_LABEL: Record<ThemeMode, string> = {
  heure: `Selon l'heure (clair de ${DAY_START} h à ${DAY_END} h)`,
  systeme: 'Comme le téléphone ou l’ordinateur',
  clair: 'Toujours clair',
  sombre: 'Toujours sombre',
};

export const THEME_SHORT: Record<ThemeMode, string> = {
  heure: `Thème selon l'heure`,
  systeme: 'Thème du téléphone',
  clair: 'Toujours clair',
  sombre: 'Toujours sombre',
};

export const themeMode = (): ThemeMode => {
  const v = localStorage.getItem(THEME_KEY);
  return v === 'systeme' || v === 'clair' || v === 'sombre' ? v : 'heure';
};

function isDark(mode: ThemeMode, now = new Date()) {
  if (mode === 'clair') return false;
  if (mode === 'sombre') return true;
  if (mode === 'systeme') return window.matchMedia('(prefers-color-scheme: dark)').matches;
  const h = now.getHours();
  return h < DAY_START || h >= DAY_END;
}

export function applyTheme(mode = themeMode()) {
  const dark = isDark(mode);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#101220' : '#faf7f2');
}

export function setThemeMode(mode: ThemeMode) {
  localStorage.setItem(THEME_KEY, mode);
  applyTheme(mode);
}

/** Applique le thème maintenant, puis le revérifie chaque minute et au retour dans l'app. */
export function startTheme() {
  applyTheme();
  window.setInterval(() => applyTheme(), 60_000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && applyTheme());
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme());
}
