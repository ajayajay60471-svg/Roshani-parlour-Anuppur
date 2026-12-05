import { useCallback, useEffect, useRef, useState } from 'react';
import {
  buildInitialVisits,
  CLINIC_CONFIG,
  type AutomationConfig,
  type PatientVisit,
  type PrescriptionItem,
} from '../data/dentalData';

export type DeskRole = 'compounder' | 'doctor' | 'site';

export interface PresenceSummary {
  compounderCount: number;
  doctorCount: number;
  totalClients: number;
}

export interface VoiceRxResult {
  transcript: string;
  rx: {
    toothRef: string;
    diagnosis: string;
    prescriptions: PrescriptionItem[];
    followUpDays: number;
    followUpReason: string;
    notes: string;
  };
}

const DEFAULT_SETTINGS: AutomationConfig = {
  mode: 'whatsapp_direct',
  webhookUrl: '',
  clinicDoctorName: CLINIC_CONFIG.doctorDefault,
  doctorDegree: CLINIC_CONFIG.degreeDefault,
};

export function useClinicSync(activeRole: DeskRole) {
  const [visits, setVisits] = useState<PatientVisit[]>(buildInitialVisits);
  const [settings, setSettings] = useState<AutomationConfig>(DEFAULT_SETTINGS);
  const [presence, setPresence] = useState<PresenceSummary>({
    compounderCount: 0,
    doctorCount: 0,
    totalClients: 1,
  });

  // Session token kept strictly in JS/React memory (never localStorage/sessionStorage)
  const [authToken, setAuthToken] = useState<string | null>(null);
  const [requiresSetup, setRequiresSetup] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  const wsRef = useRef<WebSocket | null>(null);
  const roleRef = useRef<DeskRole>(activeRole);
  roleRef.current = activeRole;

  const authHeaders = useCallback(
    (extra: Record<string, string> = {}): Record<string, string> => {
      const headers: Record<string, string> = { ...extra };
      if (authToken) {
        headers.Authorization = `Bearer ${authToken}`;
      }
      return headers;
    },
    [authToken]
  );

  // Check whether first-time passcode setup is required (with cold-start retry)
  useEffect(() => {
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const checkStatus = async (attempt = 0) => {
      try {
        const res = await fetch('/api/auth/status');
        if (!res.ok) throw new Error('Auth status unavailable');
        const data = (await res.json()) as { requiresSetup?: boolean };
        if (cancelled) return;
        setRequiresSetup(Boolean(data.requiresSetup));
        setAuthChecked(true);
      } catch {
        if (cancelled) return;
        if (attempt < 2) {
          timer = setTimeout(() => void checkStatus(attempt + 1), 1200);
        } else {
          setAuthChecked(true);
        }
      }
    };

    void checkStatus();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, []);

  // Load clinic state + connect authenticated WebSocket once staff token is present
  useEffect(() => {
    if (!authToken) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      return;
    }

    let cancelled = false;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let retryDelay = 1200;

    const loadInitialState = async () => {
      try {
        const res = await fetch('/api/clinic/state', {
          headers: { Authorization: `Bearer ${authToken}` },
        });
        if (res.status === 401) {
          if (!cancelled) setAuthToken(null);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          visits?: PatientVisit[];
          settings?: AutomationConfig;
          presence?: PresenceSummary;
        };
        if (cancelled) return;
        if (Array.isArray(data.visits)) setVisits(data.visits);
        if (data.settings) setSettings({ ...DEFAULT_SETTINGS, ...data.settings });
        if (data.presence) setPresence(data.presence);
      } catch {
        // WebSocket reconnect handles recovery
      }
    };

    const connectWs = () => {
      if (cancelled) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws?role=${encodeURIComponent(
        roleRef.current
      )}&token=${encodeURIComponent(authToken)}`;

      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;

        ws.onopen = () => {
          retryDelay = 1200;
          ws.send(
            JSON.stringify({
              type: 'role:announce',
              role: roleRef.current,
            })
          );
        };

        ws.onmessage = (event) => {
          try {
            const payload = JSON.parse(String(event.data)) as {
              type?: string;
              visits?: PatientVisit[];
              visit?: PatientVisit;
              id?: string;
              settings?: AutomationConfig;
              presence?: PresenceSummary;
            };

            if (payload.type === 'state:sync') {
              if (Array.isArray(payload.visits)) setVisits(payload.visits);
              if (payload.settings) {
                setSettings({ ...DEFAULT_SETTINGS, ...payload.settings });
              }
              if (payload.presence) setPresence(payload.presence);
            } else if (payload.type === 'visit:created' && payload.visit) {
              const created = payload.visit;
              setVisits((prev) =>
                prev.some((v) => v.id === created.id) ? prev : [created, ...prev]
              );
            } else if (payload.type === 'visit:updated' && payload.visit) {
              const updated = payload.visit;
              setVisits((prev) =>
                prev.some((v) => v.id === updated.id)
                  ? prev.map((v) => (v.id === updated.id ? updated : v))
                  : [updated, ...prev]
              );
            } else if (payload.type === 'visit:deleted' && payload.id) {
              setVisits((prev) => prev.filter((v) => v.id !== payload.id));
            } else if (payload.type === 'settings:updated' && payload.settings) {
              setSettings({ ...DEFAULT_SETTINGS, ...payload.settings });
            } else if (payload.type === 'presence:updated' && payload.presence) {
              setPresence(payload.presence);
            }
          } catch {
            // Ignore malformed socket payloads
          }
        };

        ws.onclose = (evt) => {
          if (cancelled || evt.code === 4401) {
            if (evt.code === 4401 && !cancelled) setAuthToken(null);
            return;
          }
          reconnectTimer = setTimeout(() => {
            retryDelay = Math.min(retryDelay * 1.5, 5000);
            connectWs();
          }, retryDelay);
        };
      } catch {
        // Retry on transient error
      }
    };

    loadInitialState();
    connectWs();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [authToken]);

  // Announce active role whenever user switches between Compounder / Doctor / Site
  useEffect(() => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'role:announce', role: activeRole }));
    }
  }, [activeRole]);

  const setupPasscode = useCallback(async (passcode: string): Promise<void> => {
    const res = await fetch('/api/auth/setup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const text = await res.text();
    let data: { token?: string; error?: string } = {};
    try {
      data = JSON.parse(text) as { token?: string; error?: string };
    } catch {
      throw new Error('Server is starting up. Please try again in a few seconds.');
    }
    if (!res.ok || !data.token) {
      throw new Error(data.error || 'Could not save passcode.');
    }
    setRequiresSetup(false);
    setAuthToken(data.token);
  }, []);

  const loginPasscode = useCallback(async (passcode: string): Promise<void> => {
    const res = await fetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ passcode }),
    });
    const text = await res.text();
    let data: { token?: string; error?: string } = {};
    try {
      data = JSON.parse(text) as { token?: string; error?: string };
    } catch {
      throw new Error('Server is starting up. Please try again in a few seconds.');
    }
    if (!res.ok || !data.token) {
      throw new Error(data.error || 'Incorrect clinic passcode.');
    }
    setRequiresSetup(false);
    setAuthToken(data.token);
  }, []);

  const logoutStaff = useCallback(() => {
    setAuthToken(null);
  }, []);

  const submitPublicBooking = useCallback(
    async (payload: {
      patientName: string;
      phone: string;
      diagnosis: string;
      visitDate: string;
      notes: string;
    }): Promise<void> => {
      await fetch('/api/public/book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    },
    []
  );

  const createVisit = useCallback(
    async (
      payload: Partial<PatientVisit> & { patientName: string; phone: string }
    ): Promise<PatientVisit> => {
      const res = await fetch('/api/visits', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setAuthToken(null);
        throw new Error('Session expired. Please re-enter clinic passcode.');
      }
      const data = (await res.json()) as {
        visit?: PatientVisit;
        error?: string;
      };
      if (!res.ok || !data.visit) {
        throw new Error(data.error || 'Could not create patient visit.');
      }
      const created = data.visit;
      setVisits((prev) =>
        prev.some((v) => v.id === created.id) ? prev : [created, ...prev]
      );
      return created;
    },
    [authHeaders]
  );

  const updateVisit = useCallback(
    async (
      id: string,
      payload: Partial<PatientVisit> & { triggerWebhook?: boolean }
    ): Promise<{ visit: PatientVisit; webhookMessage?: string }> => {
      const res = await fetch(`/api/visits/${encodeURIComponent(id)}`, {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setAuthToken(null);
        throw new Error('Session expired. Please re-enter clinic passcode.');
      }
      const data = (await res.json()) as {
        visit?: PatientVisit;
        webhookMessage?: string;
        error?: string;
      };
      if (!res.ok || !data.visit) {
        throw new Error(data.error || 'Could not update patient visit.');
      }
      const updated = data.visit;
      setVisits((prev) =>
        prev.some((v) => v.id === updated.id)
          ? prev.map((v) => (v.id === updated.id ? updated : v))
          : [updated, ...prev]
      );
      return { visit: updated, webhookMessage: data.webhookMessage };
    },
    [authHeaders]
  );

  const deleteVisit = useCallback(
    async (id: string) => {
      setVisits((prev) => prev.filter((v) => v.id !== id));
      const res = await fetch(`/api/visits/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: authHeaders(),
      });
      if (res.status === 401) setAuthToken(null);
    },
    [authHeaders]
  );

  const resetDemoVisits = useCallback(async () => {
    const res = await fetch('/api/visits/reset', {
      method: 'POST',
      headers: authHeaders(),
    });
    if (res.status === 401) {
      setAuthToken(null);
      return;
    }
    if (res.ok) {
      const data = (await res.json()) as { visits?: PatientVisit[] };
      if (Array.isArray(data.visits)) setVisits(data.visits);
    }
  }, [authHeaders]);

  const saveSettings = useCallback(
    async (next: AutomationConfig) => {
      const res = await fetch('/api/settings', {
        method: 'PUT',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(next),
      });
      if (res.status === 401) {
        setAuthToken(null);
        return;
      }
      if (res.ok) {
        const data = (await res.json()) as { settings?: AutomationConfig };
        if (data.settings) setSettings(data.settings);
      }
    },
    [authHeaders]
  );

  const parseVoiceRx = useCallback(
    async (payload: {
      audioBase64?: string;
      mimeType?: string;
      transcript?: string;
    }): Promise<VoiceRxResult> => {
      const res = await fetch('/api/rx/voice-parse', {
        method: 'POST',
        headers: authHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      if (res.status === 401) {
        setAuthToken(null);
        throw new Error('Session expired. Please re-enter clinic passcode.');
      }
      const text = await res.text();
      let data: Partial<VoiceRxResult> & { error?: string } = {};
      try {
        data = JSON.parse(text) as Partial<VoiceRxResult> & { error?: string };
      } catch {
        throw new Error('Could not reach Voice AI right now. Please try again.');
      }
      if (!res.ok || !data.rx) {
        throw new Error(data.error || 'Could not process voice dictation.');
      }
      return {
        transcript: data.transcript || '',
        rx: data.rx,
      };
    },
    [authHeaders]
  );

  return {
    visits,
    settings,
    presence,
    isAuthenticated: Boolean(authToken),
    requiresSetup,
    authChecked,
    setupPasscode,
    loginPasscode,
    logoutStaff,
    submitPublicBooking,
    createVisit,
    updateVisit,
    deleteVisit,
    resetDemoVisits,
    saveSettings,
    parseVoiceRx,
  };
}
