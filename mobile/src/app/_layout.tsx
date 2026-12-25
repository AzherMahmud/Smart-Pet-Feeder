import { DarkTheme, DefaultTheme, Stack, ThemeProvider, type ErrorBoundaryProps } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { View } from 'react-native';
import { Button, Txt } from '@/components/ui';
import { DevicesProvider } from '@/lib/devices';
import { SessionProvider, useSession } from '@/lib/session';
import { AppearanceProvider, useAppearance, useTheme } from '@/lib/theme';

SplashScreen.preventAutoHideAsync();

/** Shown instead of closing the app when a screen fails. */
export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  const t = useTheme();
  useEffect(() => { SplashScreen.hide(); }, []);
  return (
    <View style={{ flex: 1, justifyContent: 'center', gap: 16, padding: 24, backgroundColor: t.bg }}>
      <Txt size="title">Something went wrong</Txt>
      <Txt soft>Your feeder keeps working. Try again, or close and reopen the app.</Txt>
      <Txt size="small" soft selectable>{error.message}</Txt>
      <Button label="Try again" onPress={() => void retry()} />
    </View>
  );
}

export default function RootLayout() {
  return <AppearanceProvider><SessionProvider><Navigation /></SessionProvider></AppearanceProvider>;
}

function Navigation() {
  const { loading, session } = useSession();
  const { colors: t, dark } = useAppearance();
  const base = dark ? DarkTheme : DefaultTheme;
  useEffect(() => { if (!loading) SplashScreen.hide(); }, [loading]);
  if (loading) return null;
  return (
    <ThemeProvider value={{ ...base, colors: { ...base.colors, background: t.bg, card: t.bg, text: t.ink, primary: t.primary, border: t.line } }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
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
