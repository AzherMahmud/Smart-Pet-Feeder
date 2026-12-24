import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Button, Field, Notice, Screen, Txt, useAction } from '@/components/ui';
import { SetupSteps } from '@/components/SetupSteps';
import { useDevice, useDevices } from '@/lib/devices';

export default function AddFeeder() {
  const router = useRouter();
  const { add } = useDevices();
  const [name, setName] = useState('');
  const [created, setCreated] = useState<{ id: string; key: string } | null>(null);
  const online = useDevice(created?.id ?? '')?.online;
  const { busy, error, run } = useAction();

  if (created) {
    return (
      <Screen footer={<Button label={online ? 'Open feeder' : 'Done'} onPress={() => (online ? router.replace(`/device/${created.id}`) : router.back())} />}>
        <SetupSteps id={created.id} secret={created.key} />
      </Screen>
    );
  }
  const create = () => run('add', async () => {
    const { device, key } = await add(name.trim());
    setCreated({ id: device.id, key });
  });
  return (
    <Screen>
      <Txt soft>Name the feeder first. The app then creates a secret key that only this feeder can use.</Txt>
      <Field label="Feeder name" value={name} onChangeText={setName} placeholder="Kitchen feeder" maxLength={40} autoFocus onSubmitEditing={() => name.trim() && create()} />
      {error && <Notice tone="critical">{error}</Notice>}
      <Button icon="key-outline" label="Generate secret key" onPress={create} busy={!!busy} disabled={!name.trim()} />
    </Screen>
  );
}
