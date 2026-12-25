import { View } from 'react-native';
import { Button, Notice, useAction } from '@/components/ui';
import { useDevices } from '@/lib/devices';
import type { Device } from '@/lib/types';

/** Open and Close for the food gate or the cage door. */
export function ServoButtons({ device: d, what, disabled }: { device: Device; what: 'gate' | 'door'; disabled?: boolean }) {
  const { command } = useDevices();
  const { busy, error, run } = useAction();
  const old = what === 'door' && d.online && !!d.live && d.live.door === undefined;
  const off = disabled || !d.online || old || !!busy || (what === 'gate' && d.live?.gate === 'feeding');
  const name = what === 'gate' ? 'food gate' : 'cage door';
  return (
    <>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <Button kind="secondary" style={{ flex: 1 }} icon="lock-open-outline" label="Open" hint={`Open ${name}`} busy={busy === 'open'} disabled={off}
          onPress={() => void run('open', () => command(d.id, `${what}_open`))} />
        <Button kind="secondary" style={{ flex: 1 }} icon="lock-closed-outline" label="Close" hint={`Close ${name}`} busy={busy === 'close'} disabled={off}
          onPress={() => void run('close', () => command(d.id, `${what}_close`))} />
      </View>
      {old && <Notice tone="warning">Upload the newest firmware to the ESP32 to use the cage door.</Notice>}
      {error && <Notice tone="critical">{error}</Notice>}
    </>
  );
}
