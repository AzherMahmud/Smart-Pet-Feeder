import { useState } from 'react';
import { Button, Card, confirm, Field, Notice, Row, Screen, Txt, useAction } from '@/components/ui';
import { useDevices } from '@/lib/devices';
import { useSession } from '@/lib/session';

export default function Account() {
  const { session, server, api, logout } = useSession();
  const { connected } = useDevices();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [saved, setSaved] = useState(false);
  const { busy, error, run } = useAction();
  return (
    <Screen>
      <Card style={{ gap: 0 }}>
        <Row icon="mail-outline" label="Email" value={session?.email} />
        <Row icon="server-outline" label="Server" value={server} />
        <Row icon="pulse-outline" label="Live updates" value={connected ? 'Connected' : 'Reconnecting'} last />
      </Card>
      <Card>
        <Txt size="heading">Change password</Txt>
        <Field label="Current password" value={current} onChangeText={setCurrent} secureTextEntry autoCapitalize="none" />
        <Field label="New password" value={next} onChangeText={setNext} secureTextEntry autoCapitalize="none" hint="At least 8 characters. Other phones will be logged out." />
        {error && <Notice tone="critical">{error}</Notice>}
        {saved && <Notice tone="good">Password changed.</Notice>}
        <Button kind="secondary" label="Change password" busy={busy === 'pw'} disabled={!current || next.length < 8}
          onPress={async () => {
            setSaved(false);
            if (await run('pw', () => api('POST', '/auth/password', { current, next }))) { setSaved(true); setCurrent(''); setNext(''); }
          }} />
      </Card>
      <Button kind="danger" icon="log-out-outline" label="Log out" busy={busy === 'out'}
        onPress={() => confirm('Log out?', 'Your feeders keep running.', 'Log out', () => void run('out', logout))} />
    </Screen>
  );
}
