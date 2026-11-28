'use client';

import { useLayoutEffect } from 'react';
import { usePathname } from 'next/navigation';

/** Pages that are always dark, whatever the stored theme. */
const DARK = ['/', '/asteroids'];

/**
 * Keeps data-theme right across client-side navigation: Home and Asteroid Field are always dark, other pages use the
 * stored choice. Also clears the marker the rise between those two pages leaves behind (see RiseLink).
 */
export default function ThemeSync() {
  const pathname = usePathname();
  useLayoutEffect(() => {
    const root = document.documentElement;
    if (DARK.includes(pathname)) {
      root.dataset.theme = 'dark';
      return;
    }
    delete root.dataset.rise;
    let t: string | null = null;
    try {
      t = localStorage.getItem('theme');
    } catch {}
    if (t !== 'light' && t !== 'dark') t = matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    root.dataset.theme = t;
  }, [pathname]);
  return null;
}
