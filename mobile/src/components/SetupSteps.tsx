import { View } from 'react-native';
import { CopyBox } from '@/components/CopyBox';
import { Card, Notice, Txt } from '@/components/ui';
import { useDevice } from '@/lib/devices';
import { useTheme } from '@/lib/theme';

const STEPS = [
  'Copy the secret key above.',
  'Turn on the feeder. A new one opens its own Wi-Fi by itself. On one that was set up before, hold the setup button for 3 seconds.',
  'In your phone\'s Wi-Fi settings, join the network shown on the feeder screen (PetFeeder-…) with the password shown below it.',
  'If a page does not open by itself, go to http://192.168.4.1 in your browser.',
  'Choose your home Wi-Fi, enter its password, paste the key, then tap Check and connect.',
  'Go back to your normal Wi-Fi and return here.',
];

/** Shown after creating or replacing a key: everything needed to connect the ESP32. */
export function SetupSteps({ id, secret }: { id: string; secret: string }) {
  const t = useTheme();
  const device = useDevice(id);
  return (
    <>
      {device?.online
        ? <Notice tone="good">Your feeder is online. Setup is complete.</Notice>
        : <Notice tone="warning">This key is shown only once. Copy it before you leave this screen.</Notice>}
      <Card>
        <CopyBox label="Secret key" value={secret} />
      </Card>
      <Card>
        <Txt size="heading">Connect the feeder</Txt>
        {STEPS.map((step, i) => (
          <View key={i} style={{ flexDirection: 'row', gap: 12 }}>
            <Txt bold color={t.primary} style={{ width: 16 }}>{i + 1}</Txt>
            <Txt style={{ flex: 1 }}>{step}</Txt>
          </View>
        ))}
      </Card>
    </>
  );
}
