import { createContext, createElement, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { Appearance, Platform, useColorScheme } from 'react-native';
import { storage } from './storage';

const light = {
  bg: '#F3F5F1', card: '#FFFFFF', sunken: '#E9EDE7', ink: '#17211B', soft: '#56655B', line: '#DCE3DC',
  primary: '#1F7A4D', onPrimary: '#FFFFFF',
  good: '#1F7A4D', warning: '#9A5B00', critical: '#B3261E', neutral: '#56655B',
  goodBg: '#E1F1E7', warningBg: '#FBEBCF', criticalBg: '#FBE4E1', neutralBg: '#E9EDE7',
  // One fixed colour per measurement, everywhere in the app. Validated for colour blindness.
  jar: '#F47230', tray: '#00B894', water: '#257DE0', temp: '#EE7FAC',
};
const dark: typeof light = {
  bg: '#0F1411', card: '#191F1B', sunken: '#242C27', ink: '#EAF1EC', soft: '#A3B3A9', line: '#2E3832',
  primary: '#4CB782', onPrimary: '#0B1A12',
  good: '#5CC692', warning: '#F0B457', critical: '#FF9D94', neutral: '#A3B3A9',
  goodBg: '#17352A', warningBg: '#3A2B10', criticalBg: '#3E1D1A', neutralBg: '#242C27',
  jar: '#E76624', tray: '#00A888', water: '#338CED', temp: '#E24D8B',
};
/** Light, on a sky blue background. */
const sky: typeof light = {
  ...light,
  bg: '#D6ECFB', sunken: '#E3F1FB', ink: '#0B2A3D', soft: '#446074', line: '#B5D6EB',
  primary: '#0369A1', neutral: '#446074', neutralBg: '#E3F1FB',
};
export type Theme = typeof light;

export const THEMES = [
  { value: 'auto', label: 'Auto' }, { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' }, { value: 'sky', label: 'Sky blue' },
] as const;
export type ThemeName = (typeof THEMES)[number]['value'];

const Context = createContext<{ name: ThemeName; dark: boolean; colors: Theme; setTheme(name: ThemeName): void } | null>(null);

/** Keeps the chosen theme on this phone. "Auto" follows the phone's own light or dark setting. */
export function AppearanceProvider({ children }: { children: ReactNode }) {
  const [name, setName] = useState<ThemeName | null>(null);
  const phoneDark = useColorScheme() === 'dark';
  useEffect(() => {
    storage.get('theme').catch(() => null)
      .then((saved) => setName(THEMES.find((t) => t.value === saved)?.value ?? 'auto'));
  }, []);
  // The keyboard and system dialogs follow the choice too.
  useEffect(() => {
    if (name && Platform.OS !== 'web') Appearance.setColorScheme(name === 'auto' ? 'unspecified' : name === 'dark' ? 'dark' : 'light');
  }, [name]);
  const setTheme = useCallback((next: ThemeName) => { setName(next); storage.set('theme', next).catch(() => {}); }, []);
  const value = useMemo(() => {
    const isDark = name === 'dark' || (name === 'auto' && phoneDark);
    return { name: name ?? 'auto', dark: isDark, colors: name === 'sky' ? sky : isDark ? dark : light, setTheme };
  }, [name, phoneDark, setTheme]);
  return name && createElement(Context, { value }, children); // nothing until loaded, so the wrong theme never flashes
}
export const useAppearance = () => use(Context)!;
/** Also works outside the provider, for the error screen. */
export const useTheme = (): Theme => {
  const phoneDark = useColorScheme() === 'dark';
  return use(Context)?.colors ?? (phoneDark ? dark : light);
};
