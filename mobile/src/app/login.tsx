import Ionicons from '@expo/vector-icons/Ionicons';
import { useState } from 'react';
import { View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button, Field, Notice, Screen, Segments, Txt, useAction } from '@/components/ui';
import { normalizeServer } from '@/lib/api';
import { useSession } from '@/lib/session';
import { useTheme } from '@/lib/theme';

export default function Login() {
  const t = useTheme();
  const session = useSession();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [server, setServer] = useState(session.server);
  const { busy, error, run, setError } = useAction();

  const submit = () => {
    const address = normalizeServer(server);
    if (!address) return setError('Enter the server address, for example https://feeder.example.com');
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address');
    if (mode === 'signup' && password.length < 8) return setError('Use a password with at least 8 characters');
    void run('go', () => session.enter(mode, address, email.trim(), password));
  };

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.bg }}>
      <Screen>
        <View style={{ gap: 10, paddingTop: 40, paddingBottom: 8 }}>
          <View style={{ width: 60, height: 60, borderRadius: 18, backgroundColor: t.primary, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="paw" size={32} color={t.onPrimary} />
          </View>
          <Txt size="hero">Pet Feeder</Txt>
          <Txt soft>Feed your pet and check food and water from anywhere.</Txt>
        </View>
        <Segments value={mode} onChange={(m) => { setMode(m); setError(null); }}
          options={[{ value: 'login', label: 'Log in' }, { value: 'signup', label: 'Create account' }]} />
        <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" autoComplete="email" keyboardType="email-address" inputMode="email" />
        <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none"
          autoComplete={mode === 'login' ? 'current-password' : 'new-password'} hint={mode === 'signup' ? 'At least 8 characters.' : undefined}
          onSubmitEditing={submit} returnKeyType="go" />
        <Field label="Server address" value={server} onChangeText={setServer} autoCapitalize="none" autoCorrect={false} keyboardType="url" placeholder="https://"
          hint="The server prints its address when it starts." />
        {error && <Notice tone="critical">{error}</Notice>}
        <Button label={mode === 'login' ? 'Log in' : 'Create account'} onPress={submit} busy={!!busy} />
      </Screen>
    </SafeAreaView>
  );
}
