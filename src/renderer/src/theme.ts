import { useEffect, useState } from 'react';
import type { Theme } from '../../shared/api';

/**
 * Chart colours. The categorical slots are the validated reference palette
 * (dataviz skill, palette.md): use them in slot order so neighbouring series
 * stay distinguishable for colour-blind readers; dark mode uses the same hues
 * stepped for the dark surface.
 */

export interface ChartTheme {
  mode: 'light' | 'dark';
  surface: string;
  page: string;
  text: string;
  text2: string;
  grid: string;
  axis: string;
  border: string;
  series: string[];
  status: { good: string; warning: string; serious: string; critical: string };
}

const LIGHT: ChartTheme = {
  mode: 'light',
  surface: '#ffffff',
  page: '#f9f9f9',
  text: '#191919',
  text2: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  border: 'rgba(11,11,11,0.10)',
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
  status: { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' },
};

const DARK: ChartTheme = {
  mode: 'dark',
  surface: '#191919',
  page: '#0b0b0b',
  text: '#efefef',
  text2: '#9c9c9c',
  grid: '#303030',
  axis: '#474747',
  border: 'rgba(255,255,255,0.10)',
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  status: { good: '#0aac23', warning: '#fbb315', serious: '#f18a59', critical: '#dc3c3d' },
};

/**
 * Fixed colour per utility: Ρεύμα yellow, Νερό blue, Καύσιμα purple, Ίντερνετ green, Κινητό red
 * (palette slots 4, 1, 7, 6, 8). Stacked in the order Ρεύμα, Νερό, Κινητό, Καύσιμα, Ίντερνετ,
 * which keeps every neighbouring pair apart for colour-blind readers (validated, light and dark).
 */
export const UTILITY_SLOT = { electricity: 3, water: 0, fuel: 6, internet: 5, mobile: 7 } as const;
export const UTILITY_STACK = ['electricity', 'water', 'mobile', 'fuel', 'internet'] as const;

export function chartTheme(mode: 'light' | 'dark'): ChartTheme {
  return mode === 'dark' ? DARK : LIGHT;
}

function systemDark(): boolean {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

/** Resolves the user's theme setting to light/dark and keeps <html data-theme> in sync. */
export function useResolvedTheme(setting: Theme): 'light' | 'dark' {
  const [sys, setSys] = useState(systemDark());
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const fn = () => setSys(mq.matches);
    mq.addEventListener('change', fn);
    return () => mq.removeEventListener('change', fn);
  }, []);
  const mode = setting === 'system' ? (sys ? 'dark' : 'light') : setting;
  useEffect(() => {
    document.documentElement.dataset.theme = mode;
  }, [mode]);
  return mode;
}
