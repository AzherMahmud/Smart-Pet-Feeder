import Ionicons from '@expo/vector-icons/Ionicons';
import { Tabs } from 'expo-router';
import { Platform } from 'react-native';
import type { IconName } from '@/components/ui';
import { useDevices } from '@/lib/devices';
import { useTheme } from '@/lib/theme';

const icon = (name: IconName) => function TabIcon({ color, size }: { color: any; size: number }) {
  return <Ionicons name={name} color={color} size={size} />;
};

export default function TabsLayout() {
  const t = useTheme();
  const unread = useDevices().alerts.filter((a) => !a.readAt).length;
  return (
    <Tabs screenOptions={{
      headerShadowVisible: false, headerTitleAlign: 'left', headerTitleStyle: { fontSize: 26, fontWeight: '700' },
      tabBarActiveTintColor: t.primary, tabBarInactiveTintColor: t.soft, tabBarLabelStyle: { fontSize: 12, lineHeight: 15 },
      tabBarStyle: Platform.OS === 'web' ? { height: 62 } : undefined,
    }}>
      <Tabs.Screen name="index" options={{ title: 'Feeders', tabBarIcon: icon('paw') }} />
      <Tabs.Screen name="alerts" options={{ title: 'Alerts', tabBarIcon: icon('notifications'), tabBarBadge: unread || undefined }} />
      <Tabs.Screen name="account" options={{ title: 'Account', tabBarIcon: icon('person') }} />
    </Tabs>
  );
}
