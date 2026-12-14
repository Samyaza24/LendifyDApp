import { useCallback, useState } from 'react';

const KEY = 'lendify:theme';

function isDark() {
  return document.documentElement.classList.contains('dark');
}

/** Light/dark toggle. The initial theme is applied by public/theme.js before first paint. */
export function useTheme() {
  const [dark, setDark] = useState(isDark);
  const toggle = useCallback(() => {
    const next = !isDark();
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem(KEY, next ? 'dark' : 'light');
    } catch {
      // Private mode: the choice lasts for this page only
    }
    setDark(next);
  }, []);
  return { dark, toggle };
}
