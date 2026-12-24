import { DarkTheme, DefaultTheme, Stack, ThemeProvider } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { useColorScheme } from 'react-native';
import { DevicesProvider } from '@/lib/devices';
import { SessionProvider, useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  return <SessionProvider><Navigation /></SessionProvider>;
}

function Navigation() {
  const { loading, session } = useSession();
  const t = useTheme();
  const base = useColorScheme() === 'dark' ? DarkTheme : DefaultTheme;
  useEffect(() => { if (!loading) SplashScreen.hide(); }, [loading]);
  if (loading) return null;
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: t.bg, card: t.bg, text: t.ink, primary: t.primary, border: t.line } }}>
      <StatusBar style="auto" />
      {/* The key gives every account a fresh store, so no data carries over after logging out. */}
      <DevicesProvider key={session?.token ?? 'none'}>
        <Stack screenOptions={{ headerShadowVisible: false, headerBackButtonDisplayMode: 'minimal' }}>
          <Stack.Protected guard={!!session}>
            <Stack.Screen name="(tabs)" options={{ headerShown: false, title: 'Feeders' }} />
            <Stack.Screen name="add" options={{ title: 'Add feeder', presentation: 'modal' }} />
            <Stack.Screen name="device/[id]/index" options={{ title: '' }} />
            <Stack.Screen name="device/[id]/feeding" options={{ title: 'Feed times' }} />
            <Stack.Screen name="device/[id]/history" options={{ title: 'History' }} />
            <Stack.Screen name="device/[id]/calibrate" options={{ title: 'Calibration' }} />
            <Stack.Screen name="device/[id]/settings" options={{ title: 'Settings' }} />
          </Stack.Protected>
          <Stack.Protected guard={!session}>
            <Stack.Screen name="login" options={{ headerShown: false, title: 'Log in' }} />
          </Stack.Protected>
        </Stack>
      </DevicesProvider>
    </ThemeProvider>
  );
}
