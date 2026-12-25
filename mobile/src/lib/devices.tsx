import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';
import { errorText, SERVER } from './api';
import { useSession } from './session';
import type { Alert, Command, Device, DeviceConfig } from './types';

interface DevicesValue {
  devices: Device[] | null; // null until first loaded
  alerts: Alert[];
  error: string | null;
  connected: boolean;       // live connection to the server
  feedVersion: number;      // goes up when a feed is recorded, so history can reload
  refresh(): Promise<void>;
  markAlertsRead(): Promise<void>;
  add(name: string): Promise<{ device: Device; key: string }>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
  saveConfig(id: string, changes: Partial<DeviceConfig>): Promise<void>;
  command(id: string, name: Command): Promise<void>;
  newKey(id: string): Promise<string>;
  revokeKey(id: string): Promise<void>;
}

/** Fills in what an older server does not send, so a missing value can never crash a screen. */
const complete = (d: Device): Device => ({
  ...d,
  config: { ...d.config, dailyLimitG: d.config.dailyLimitG ?? 0 },
  served: d.served ?? { day: '', todayG: 0, totalG: 0, lastG: null, lastAt: null },
});

const Context = createContext<DevicesValue | null>(null);
export const useDevices = () => use(Context)!;
export const useDevice = (id: string) => useDevices().devices?.find((d) => d.id === id);

/** Holds every device and keeps it current through one WebSocket. */
export function DevicesProvider({ children }: { children: ReactNode }) {
  const { api, session } = useSession();
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [alerts, setAlerts] = useState<Alert[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [connected, setConnected] = useState(false);
  const [feedVersion, setFeedVersion] = useState(0);

  const patch = useCallback((id: string, change: Partial<Device>) => {
    setDevices((list) => list?.map((d) => (d.id === id ? { ...d, ...change } : d)) ?? null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const [d, a] = await Promise.all([api<Device[]>('GET', '/devices'), api<Alert[]>('GET', '/alerts')]);
      setDevices(d.map(complete));
      setAlerts(a);
      setError(null);
    } catch (e) { setError(errorText(e)); }
  }, [api]);

  const refreshRef = useRef(refresh);
  useEffect(() => { refreshRef.current = refresh; }, [refresh]);

  const token = session?.token;
  useEffect(() => {
    if (!token) return;
    let ws: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | undefined, delay = 1000, ended = false;

    const open = () => {
      clearTimeout(retry);
      const socket = new WebSocket(SERVER.replace(/^http/, 'ws') + '/ws/app');
      ws = socket;
      socket.onopen = () => socket.send(JSON.stringify({ token }));
      socket.onmessage = (e) => {
        let m;
        try { m = JSON.parse(String(e.data)); } catch { return; }
        if (m.t === 'ready') {
          delay = 1000;
          setConnected(true);
          void refreshRef.current(); // catch up on anything missed while disconnected
        } else if (m.t === 'live') patch(m.id, { live: m.live, online: true, lastSeen: new Date().toISOString() });
        else if (m.t === 'online') {
          if (m.online) void refreshRef.current();
          else patch(m.id, { online: false, lastSeen: m.lastSeen });
        } else if (m.t === 'applied') patch(m.id, { appliedRev: m.rev });
        else if (m.t === 'feed') {
          if (m.served) patch(m.id, { served: m.served });
          setFeedVersion((v) => v + 1);
        }
        else void refreshRef.current(); // alerts, and settings changed on another phone
      };
      socket.onclose = () => {
        if (ended || ws !== socket) return;
        setConnected(false);
        retry = setTimeout(open, delay);
        delay = Math.min(delay * 2, 30_000);
      };
    };
    open();
    // Phones freeze sockets in the background, so reconnect as soon as the app is opened again.
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active' && ws?.readyState !== WebSocket.OPEN && ws?.readyState !== WebSocket.CONNECTING) open();
    });
    return () => { ended = true; clearTimeout(retry); sub.remove(); ws?.close(); setConnected(false); };
  }, [token, patch]);

  const value = useMemo<DevicesValue>(() => ({
    devices, alerts, error, connected, feedVersion, refresh,
    async markAlertsRead() {
      await api('POST', '/alerts/read');
      setAlerts((list) => list.map((a) => ({ ...a, readAt: a.readAt ?? new Date().toISOString() })));
    },
    async add(name) {
      const res = await api<{ device: Device; key: string }>('POST', '/devices', { name });
      setDevices((list) => [...(list ?? []), complete(res.device)]);
      return res;
    },
    async rename(id, name) { patch(id, { name: (await api<Device>('PATCH', `/devices/${id}`, { name })).name }); },
    async remove(id) {
      await api('DELETE', `/devices/${id}`);
      setDevices((list) => list?.filter((d) => d.id !== id) ?? null);
      setAlerts((list) => list.filter((a) => a.deviceId !== id));
    },
    async saveConfig(id, changes) {
      const { config, configRev } = await api<Device>('PUT', `/devices/${id}/config`, changes);
      patch(id, { config: { ...config, dailyLimitG: config.dailyLimitG ?? 0 }, configRev });
    },
    async command(id, name) { await api('POST', `/devices/${id}/commands`, { name }); },
    async newKey(id) {
      const { key } = await api<{ key: string }>('POST', `/devices/${id}/key`);
      patch(id, { hasKey: true, paired: false, hardwareId: null, online: false });
      return key;
    },
    async revokeKey(id) {
      await api('DELETE', `/devices/${id}/key`);
      patch(id, { hasKey: false, paired: false, hardwareId: null, online: false });
    },
  }), [devices, alerts, error, connected, feedVersion, refresh, api, patch]);

  return <Context value={value}>{children}</Context>;
}
