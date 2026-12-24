import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createApi, type Api } from './api';
import { storage } from './storage';

interface Session { token: string; email: string }
interface SessionValue {
  loading: boolean;
  session: Session | null;
  server: string;
  api: Api;
  enter(mode: 'login' | 'signup', server: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
}

const DEFAULT_SERVER = process.env.EXPO_PUBLIC_API_URL ?? '';
const Context = createContext<SessionValue | null>(null);
export const useSession = () => use(Context)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);
  const [server, setServer] = useState(DEFAULT_SERVER);

  useEffect(() => {
    (async () => {
      try {
        const [saved, address] = await Promise.all([storage.get('session'), storage.get('server')]);
        if (address) setServer(address);
        if (saved) setSession(JSON.parse(saved));
      } catch { /* unreadable storage: show the login screen */ }
      setLoading(false);
    })();
  }, []);

  const forget = useCallback(() => { setSession(null); void storage.remove('session'); }, []);
  const api = useMemo(() => createApi(server, session?.token ?? null, forget), [server, session, forget]);

  const value = useMemo<SessionValue>(() => ({
    loading, session, server, api,
    async enter(mode, address, email, password) {
      const res = await createApi(address, null)<{ token: string; user: { email: string } }>('POST', `/auth/${mode}`, { email, password });
      const next = { token: res.token, email: res.user.email };
      await Promise.all([storage.set('session', JSON.stringify(next)), storage.set('server', address)]);
      setServer(address);
      setSession(next);
    },
    async logout() {
      await api('POST', '/auth/logout').catch(() => {}); // offline: still log out on this phone
      forget();
    },
  }), [loading, session, server, api, forget]);

  return <Context value={value}>{children}</Context>;
}
