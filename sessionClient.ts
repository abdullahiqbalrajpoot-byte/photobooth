import { createClient, SupabaseClient } from '@supabase/supabase-js';
import { BoothSession, ParticipantSide } from '../types';

const HOST_SESSIONS_KEY = 'otherhalf:hostSessions';

const DEFAULT_SUPABASE_URL = 'https://vogazraccmupyfzapltv.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_wqIiDO_wMc2RmbuM-gYwZA_Dgz1Hb4D';

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined) ||
  (import.meta.env.PROD ? DEFAULT_SUPABASE_URL : undefined);
const SUPABASE_ANON_KEY =
  (import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined) ||
  (import.meta.env.PROD ? DEFAULT_SUPABASE_ANON_KEY : undefined);
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

let supabaseClient: SupabaseClient | null = null;
function getSupabase(): SupabaseClient {
  if (!supabaseClient) {
    supabaseClient = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!);
  }
  return supabaseClient;
}

function generateSessionId(length = 13): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

interface SupabaseRow {
  id: string;
  created_at: string;
  updated_at: string;
  left_photos: (string | null)[];
  right_photos: (string | null)[];
  left_completed: boolean;
  right_completed: boolean;
  friend_joined: boolean;
  friend_joined_at: string | null;
  completed_at: string | null;
  left_city: string;
  right_city: string;
}

function rowToSession(
  row: SupabaseRow,
  presence = { leftOnline: 0, rightOnline: 0 }
): BoothSession {
  return {
    id: row.id,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    leftPhotos: Array.isArray(row.left_photos) ? row.left_photos : [null, null, null, null],
    rightPhotos: Array.isArray(row.right_photos) ? row.right_photos : [null, null, null, null],
    leftCompleted: Boolean(row.left_completed),
    rightCompleted: Boolean(row.right_completed),
    friendJoined: Boolean(row.friend_joined),
    friendJoinedAt: row.friend_joined_at,
    completedAt: row.completed_at,
    leftCity: row.left_city || '',
    rightCity: row.right_city || '',
    presence,
  };
}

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

export async function createSession(
  leftCity = ''
): Promise<{ session: BoothSession; hostToken: string }> {
  if (USE_SUPABASE) {
    const sb = getSupabase();
    const id = generateSessionId(13);
    const hostToken = generateSessionId(20);
    const { data, error } = await sb
      .from('booth_sessions')
      .insert({
        id,
        left_city: leftCity.slice(0, 32),
      })
      .select()
      .single();
    if (error || !data) {
      throw new Error(error?.message || 'Could not create photobooth session.');
    }
    return { session: rowToSession(data as SupabaseRow), hostToken };
  }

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
  if (USE_SUPABASE) {
    const sb = getSupabase();
    const { data, error } = await sb
      .from('booth_sessions')
      .select('*')
      .eq('id', sessionId)
      .single();
    if (error || !data) {
      throw new Error('Session not found.');
    }
    return rowToSession(data as SupabaseRow);
  }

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
  if (USE_SUPABASE) {
    const sb = getSupabase();
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
    };
    if (side === 'right') {
      patch.friend_joined = true;
      patch.friend_joined_at = new Date().toISOString();
    }
    if (city.trim()) {
      patch[side === 'left' ? 'left_city' : 'right_city'] = city.trim().slice(0, 32);
    }
    const { data, error } = await sb
      .from('booth_sessions')
      .update(patch)
      .eq('id', sessionId)
      .select()
      .single();
    if (error || !data) {
      throw new Error(error?.message || 'Could not join session.');
    }
    return rowToSession(data as SupabaseRow);
  }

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
  if (USE_SUPABASE) {
    const sb = getSupabase();
    const current = await fetchSession(sessionId);
    const nextLeft = [...current.leftPhotos];
    const nextRight = [...current.rightPhotos];
    if (side === 'left') nextLeft[index] = dataUrl;
    else nextRight[index] = dataUrl;

    const leftCompleted = nextLeft.every(Boolean);
    const rightCompleted = nextRight.every(Boolean);
    const bothCompleted = leftCompleted && rightCompleted;

    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
      left_photos: nextLeft,
      right_photos: nextRight,
      left_completed: leftCompleted,
      right_completed: rightCompleted,
      completed_at: bothCompleted ? current.completedAt || new Date().toISOString() : null,
    };
    if (side === 'right' && !current.friendJoined) {
      patch.friend_joined = true;
      patch.friend_joined_at = new Date().toISOString();
    }

    const { data, error } = await sb
      .from('booth_sessions')
      .update(patch)
      .eq('id', sessionId)
      .select()
      .single();
    if (error || !data) {
      throw new Error(error?.message || 'Failed to upload photo.');
    }
    return rowToSession(data as SupabaseRow, current.presence);
  }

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
  if (USE_SUPABASE) {
    const sb = getSupabase();
    const patch: Record<string, unknown> = {
      updated_at: new Date().toISOString(),
      completed_at: null,
    };
    if (side === 'left') {
      patch.left_photos = [null, null, null, null];
      patch.left_completed = false;
    } else {
      patch.right_photos = [null, null, null, null];
      patch.right_completed = false;
    }
    const { data, error } = await sb
      .from('booth_sessions')
      .update(patch)
      .eq('id', sessionId)
      .select()
      .single();
    if (error || !data) {
      throw new Error(error?.message || 'Failed to reset photos.');
    }
    return rowToSession(data as SupabaseRow);
  }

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
  if (USE_SUPABASE) {
    const sb = getSupabase();
    const clientId = getOrCreateClientId();
    let latestRow: SupabaseRow | null = null;
    let latestPresence = { leftOnline: 0, rightOnline: 0 };

    const channel = sb.channel(`booth:${sessionId}`, {
      config: { presence: { key: clientId } },
    });

    const emit = (eventName: string) => {
      if (latestRow) {
        callbacks.onSession(rowToSession(latestRow, latestPresence), eventName);
      }
    };

    channel
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'booth_sessions',
          filter: `id=eq.${sessionId}`,
        },
        (payload) => {
          if (payload.new) {
            latestRow = payload.new as SupabaseRow;
            emit('session_updated');
          }
        }
      )
      .on('presence', { event: 'sync' }, () => {
        const state = channel.presenceState<{ side: ParticipantSide }>();
        let leftOnline = 0;
        let rightOnline = 0;
        for (const entries of Object.values(state)) {
          for (const entry of entries) {
            if (entry.side === 'left') leftOnline++;
            if (entry.side === 'right') rightOnline++;
          }
        }
        latestPresence = { leftOnline, rightOnline };
        emit('presence_updated');
      })
      .subscribe(async (status) => {
        if (status === 'SUBSCRIBED') {
          callbacks.onStatusChange?.(true);
          await channel.track({ side });
          const { data } = await sb
            .from('booth_sessions')
            .select('*')
            .eq('id', sessionId)
            .single();
          if (data) {
            latestRow = data as SupabaseRow;
            emit('session_state');
          }
        } else if (status === 'CLOSED' || status === 'CHANNEL_ERROR') {
          callbacks.onStatusChange?.(false);
        }
      });

    return () => {
      void sb.removeChannel(channel);
    };
  }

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
