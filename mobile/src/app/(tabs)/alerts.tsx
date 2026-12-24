import { useFocusEffect } from 'expo-router';
import { useCallback } from 'react';
import { View } from 'react-native';
import { Card, Pill, Screen, Txt } from '@/components/ui';
import { useDevices } from '@/lib/devices';
import { ago } from '@/lib/format';

export default function Alerts() {
  const { alerts, refresh, markAlertsRead } = useDevices();
  // Marked as read when leaving, so the new ones still stand out while looking.
  useFocusEffect(useCallback(() => () => { void markAlertsRead().catch(() => {}); }, [markAlertsRead]));
  return (
    <Screen onRefresh={refresh}>
      {alerts.map((a) => (
        <Card key={a.id} style={{ gap: 6 }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            {a.resolvedAt && a.kind !== 'feed_failed'
              ? <Pill tone="good" label="Resolved" />
              : <Pill tone={a.severity === 'info' ? 'neutral' : a.severity} label={a.severity === 'critical' ? 'Needs attention' : a.severity === 'warning' ? 'Warning' : 'Info'} />}
            <Txt size="small" soft>{a.readAt ? '' : 'New · '}{ago(a.createdAt)}</Txt>
          </View>
          <Txt bold>{a.message}</Txt>
          <Txt size="small" soft>{a.deviceName}</Txt>
        </Card>
      ))}
      {!alerts.length && (
        <Card style={{ alignItems: 'center', paddingVertical: 36 }}>
          <Txt size="heading">No alerts</Txt>
          <Txt soft style={{ textAlign: 'center' }}>Low food, low water, sensor problems and failed feeds will appear here.</Txt>
        </Card>
      )}
    </Screen>
  );
}
