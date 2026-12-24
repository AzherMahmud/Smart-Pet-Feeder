import * as Clipboard from 'expo-clipboard';
import { useState } from 'react';
import { View } from 'react-native';
import { Button, Txt } from '@/components/ui';
import { useTheme } from '@/lib/theme';

export function CopyBox({ label, value }: { label: string; value: string }) {
  const t = useTheme();
  const [copied, setCopied] = useState(false);
  return (
    <View style={{ gap: 6 }}>
      <Txt size="small" bold>{label}</Txt>
      <View style={{ backgroundColor: t.sunken, borderRadius: 12, padding: 14 }}>
        <Txt selectable style={{ fontFamily: 'monospace', fontSize: 15 }}>{value}</Txt>
      </View>
      <Button kind="secondary" icon={copied ? 'checkmark' : 'copy-outline'} label={copied ? 'Copied' : `Copy ${label.toLowerCase()}`}
        onPress={async () => { await Clipboard.setStringAsync(value); setCopied(true); setTimeout(() => setCopied(false), 2000); }} />
    </View>
  );
}
