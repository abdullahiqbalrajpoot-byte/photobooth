import { BoothSession, ParticipantSide } from '../types';

const HOST_SESSIONS_KEY = 'otherhalf:hostSessions';

function getOrCreateClientId(): string {
  const key = 'otherhalf:clientId';
  let id = sessionStorage.getItem(key);
  if (!id) {
    id = Math.random().toString(36).slice(2, 12);
    sessionStorage.setItem(key, id);
  }
  return id;
}

export function rememberHostSession(sessionId: string, hostToken: string) {
  sessionStorage.setItem(`otherhalf:role:${sessionId}`, 'left');
  try {
    const raw = localStorage.getItem(HOST_SESSIONS_KEY);
    const map: Record<string, string> = raw ? JSON.parse(raw) : {};
    map[sessionId] = hostToken;
    localStorage.setItem(HOST_SESSIONS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota
  }
}

export function getSavedTabRole(sessionId: string): ParticipantSide | null {
  const val = sessionStorage.getItem(`otherhalf:role:${sessionId}`);
  return val === 'left' || val === 'right' ? val : null;
}

export function setSavedTabRole(sessionId: string, side: ParticipantSide) {
  sessionStorage.setItem(`otherhalf:role:${sessionId}`, side);
}

export function hasLocalHostToken(sessionId: string): boolean {
  try {
    const raw = localStorage.getItem(HOST_SESSIONS_KEY);
    if (!raw) return false;
    const map: Record<string, string> = JSON.parse(raw);
    return Boolean(map[sessionId]);
  } catch {
    return false;
  }
}

export async function createSession(leftCity = ''): Promise<{ session: BoothSession; hostToken: string }> {
  const res = await fetch('/api/sessions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ leftCity }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Could not create photobooth session.');
  }
  return res.json();
}

export async function fetchSession(sessionId: string): Promise<BoothSession> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Session not found.');
  }
  const data = await res.json();
  return data.session;
}

export async function joinSession(
  sessionId: string,
  side: ParticipantSide,
  city = ''
): Promise<BoothSession> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/join`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ side, city }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Could not join session.');
  }
  const data = await res.json();
  return data.session;
}

export async function uploadSlotPhoto(
  sessionId: string,
  side: ParticipantSide,
  index: number,
  dataUrl: string | null
): Promise<BoothSession> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/photos`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ side, index, dataUrl }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to upload photo.');
  }
  const data = await res.json();
  return data.session;
}

export async function resetHalfPhotos(
  sessionId: string,
  side: ParticipantSide
): Promise<BoothSession> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/half/${side}`, {
    method: 'DELETE',
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to reset photos.');
  }
  const data = await res.json();
  return data.session;
}

export interface SessionSocketCallbacks {
  onSession: (session: BoothSession, event?: string) => void;
  onStatusChange?: (connected: boolean) => void;
}

export function connectSessionSocket(
  sessionId: string,
  side: ParticipantSide,
  callbacks: SessionSocketCallbacks
): () => void {
  let closedByCaller = false;
  let ws: WebSocket | null = null;
  let reconnectTimer: number | null = null;
  let attempt = 0;

  const clientId = getOrCreateClientId();

  const connect = () => {
    if (closedByCaller) return;
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws?sessionId=${encodeURIComponent(
      sessionId
    )}&side=${encodeURIComponent(side)}&clientId=${encodeURIComponent(clientId)}`;

    ws = new WebSocket(wsUrl);

    ws.onopen = () => {
      attempt = 0;
      callbacks.onStatusChange?.(true);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.session) {
          callbacks.onSession(msg.session, msg.event || msg.type);
        }
      } catch {
        // ignore malformed packets
      }
    };

    ws.onclose = () => {
      callbacks.onStatusChange?.(false);
      if (closedByCaller) return;
      const delay = Math.min(5000, 600 * Math.pow(1.5, attempt));
      attempt++;
      reconnectTimer = window.setTimeout(connect, delay);
    };
  };

  connect();

  return () => {
    closedByCaller = true;
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    if (ws && ws.readyState < 2) ws.close();
  };
}
