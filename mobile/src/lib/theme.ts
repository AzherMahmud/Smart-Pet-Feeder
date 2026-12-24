import { useColorScheme } from 'react-native';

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
export type Theme = typeof light;
export const useTheme = (): Theme => (useColorScheme() === 'dark' ? dark : light);
