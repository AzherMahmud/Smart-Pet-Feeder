import { createContext, use, useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { createApi, type Api } from './api';
import { storage } from './storage';

interface Session { token: string; email: string }
interface SessionValue {
  loading: boolean;
  session: Session | null;
  api: Api;
  enter(mode: 'login' | 'signup', email: string, password: string): Promise<void>;
  logout(): Promise<void>;
}

const Context = createContext<SessionValue | null>(null);
export const useSession = () => use(Context)!;

export function SessionProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const saved = await storage.get('session');
        if (saved) setSession(JSON.parse(saved));
      } catch { /* unreadable storage: show the login screen */ }
      setLoading(false);
    })();
  }, []);

  const forget = useCallback(() => { setSession(null); void storage.remove('session'); }, []);
  const api = useMemo(() => createApi(session?.token ?? null, forget), [session, forget]);

  const value = useMemo<SessionValue>(() => ({
    loading, session, api,
    async enter(mode, email, password) {
      const res = await createApi(null)<{ token: string; user: { email: string } }>('POST', `/auth/${mode}`, { email, password });
      const next = { token: res.token, email: res.user.email };
      await storage.set('session', JSON.stringify(next));
      setSession(next);
    },
    async logout() {
      await api('POST', '/auth/logout').catch(() => {}); // offline: still log out on this phone
      forget();
    },
  }), [loading, session, api, forget]);

  return <Context value={value}>{children}</Context>;
}
