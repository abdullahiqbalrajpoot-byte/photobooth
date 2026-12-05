import http from 'http';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DATA_DIR = path.join(__dirname, 'data');
const SESSIONS_DIR = path.join(DATA_DIR, 'sessions');
const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

fs.mkdirSync(SESSIONS_DIR, { recursive: true });
fs.mkdirSync(PHOTOS_DIR, { recursive: true });

const PORT = Number(process.env.PORT || 3001);
const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const SESSION_ID_RE = /^[a-z0-9]{6,24}$/;

/** @type {Map<string, Set<import('ws').WebSocket & { side?: string, clientId?: string }>>} */
const rooms = new Map();

function generateSessionId(length = 13) {
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += ID_ALPHABET[bytes[i] % ID_ALPHABET.length];
  }
  return out;
}

function sessionFilePath(id) {
  return path.join(SESSIONS_DIR, `${id}.json`);
}

function loadSession(id) {
  if (!SESSION_ID_RE.test(id)) return null;
  const filePath = sessionFilePath(id);
  if (!fs.existsSync(filePath)) return null;
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function saveSession(session) {
  session.updatedAt = new Date().toISOString();
  const filePath = sessionFilePath(session.id);
  const tmpPath = `${filePath}.${crypto.randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(session, null, 2), 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function getPresence(sessionId) {
  const room = rooms.get(sessionId);
  if (!room) return { leftOnline: 0, rightOnline: 0 };
  let leftOnline = 0;
  let rightOnline = 0;
  for (const client of room) {
    if (client.readyState !== 1) continue;
    if (client.side === 'left') leftOnline++;
    if (client.side === 'right') rightOnline++;
  }
  return { leftOnline, rightOnline };
}

function toPublicSession(session) {
  return {
    id: session.id,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    leftPhotos: session.leftPhotos,
    rightPhotos: session.rightPhotos,
    leftCompleted: session.leftCompleted,
    rightCompleted: session.rightCompleted,
    friendJoined: session.friendJoined,
    friendJoinedAt: session.friendJoinedAt,
    completedAt: session.completedAt,
    leftCity: session.leftCity || '',
    rightCity: session.rightCity || '',
    presence: getPresence(session.id),
  };
}

function broadcast(sessionId, payload) {
  const room = rooms.get(sessionId);
  if (!room) return;
  const message = JSON.stringify(payload);
  for (const client of room) {
    if (client.readyState === 1) {
      client.send(message);
    }
  }
}

function readJsonBody(req, maxBytes = 12 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

class ValidationError extends Error {}

function savePhotoDataUrl(sessionId, side, index, dataUrl) {
  const match = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) {
    throw new ValidationError('Invalid image format. Only JPEG, PNG, or WebP images are supported.');
  }
  const ext = match[1] === 'png' ? 'png' : match[1] === 'webp' ? 'webp' : 'jpg';
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length < 32 || buffer.length > 8 * 1024 * 1024) {
    throw new ValidationError('Image size must be between 32B and 8MB.');
  }

  const dir = path.join(PHOTOS_DIR, sessionId);
  fs.mkdirSync(dir, { recursive: true });

  // Clean up previous versions of this slot
  const prefix = `${side}_${index}_`;
  for (const entry of fs.readdirSync(dir)) {
    if (entry.startsWith(prefix)) {
      fs.unlinkSync(path.join(dir, entry));
    }
  }

  const rev = Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
  const filename = `${side}_${index}_${rev}.${ext}`;
  fs.writeFileSync(path.join(dir, filename), buffer);
  return `/api/photos/${sessionId}/${filename}`;
}

function deleteHalfPhotos(sessionId, side) {
  const dir = path.join(PHOTOS_DIR, sessionId);
  if (!fs.existsSync(dir)) return;
  const prefix = `${side}_`;
  for (const entry of fs.readdirSync(dir)) {
    if (entry.startsWith(prefix)) {
      fs.unlinkSync(path.join(dir, entry));
    }
  }
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname;

    // Health check
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { ok: true });
    }

    // Create new session
    if (req.method === 'POST' && pathname === '/api/sessions') {
      const body = await readJsonBody(req).catch(() => ({}));
      let id = generateSessionId(13);
      while (fs.existsSync(sessionFilePath(id))) {
        id = generateSessionId(13);
      }
      const hostToken = crypto.randomBytes(16).toString('hex');
      const now = new Date().toISOString();
      const session = {
        id,
        hostToken,
        createdAt: now,
        updatedAt: now,
        leftPhotos: [null, null, null, null],
        rightPhotos: [null, null, null, null],
        leftCompleted: false,
        rightCompleted: false,
        friendJoined: false,
        friendJoinedAt: null,
        completedAt: null,
        leftCity: typeof body.leftCity === 'string' ? body.leftCity.slice(0, 32) : '',
        rightCity: '',
      };
      saveSession(session);
      return sendJson(res, 201, {
        session: toPublicSession(session),
        hostToken,
      });
    }

    // Serve saved photo
    const photoMatch = /^\/api\/photos\/([a-z0-9]{6,24})\/([a-z]+_[0-3]_[a-z0-9]+\.(jpg|png|webp))$/.exec(pathname);
    if (req.method === 'GET' && photoMatch) {
      const [, sessionId, filename] = photoMatch;
      const filePath = path.join(PHOTOS_DIR, sessionId, filename);
      if (!fs.existsSync(filePath)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      const ext = path.extname(filename).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'public, max-age=31536000, immutable',
      });
      return fs.createReadStream(filePath).pipe(res);
    }

    // Session routes
    const sessionMatch = /^\/api\/sessions\/([a-z0-9]{6,24})(?:\/(.*))?$/.exec(pathname);
    if (sessionMatch) {
      const sessionId = sessionMatch[1];
      const sub = sessionMatch[2] || '';
      const session = loadSession(sessionId);
      if (!session) {
        return sendJson(res, 404, { error: 'Session not found' });
      }

      if (req.method === 'GET' && sub === '') {
        return sendJson(res, 200, { session: toPublicSession(session) });
      }

      if (req.method === 'POST' && sub === 'join') {
        const body = await readJsonBody(req).catch(() => ({}));
        const side = body.side === 'left' ? 'left' : 'right';
        let changed = false;
        if (side === 'right' && !session.friendJoined) {
          session.friendJoined = true;
          session.friendJoinedAt = new Date().toISOString();
          changed = true;
        }
        if (typeof body.city === 'string') {
          const clean = body.city.trim().slice(0, 32);
          if (side === 'left' && session.leftCity !== clean) {
            session.leftCity = clean;
            changed = true;
          } else if (side === 'right' && session.rightCity !== clean) {
            session.rightCity = clean;
            changed = true;
          }
        }
        if (changed) saveSession(session);
        const pub = toPublicSession(session);
        broadcast(sessionId, {
          type: 'session_updated',
          event: side === 'right' ? 'friend_joined' : 'session_updated',
          session: pub,
        });
        return sendJson(res, 200, { session: pub });
      }

      if (req.method === 'PUT' && sub === 'photos') {
        const body = await readJsonBody(req);
        const side = body.side;
        if (side !== 'left' && side !== 'right') {
          return sendJson(res, 400, { error: 'Invalid side' });
        }
        const target = side === 'left' ? session.leftPhotos : session.rightPhotos;

        if (Array.isArray(body.photos)) {
          if (body.photos.length !== 4) {
            return sendJson(res, 400, { error: 'Expected 4 photo slots' });
          }
          for (let i = 0; i < 4; i++) {
            const item = body.photos[i];
            if (item === null) {
              target[i] = null;
            } else if (typeof item === 'string' && item.startsWith('data:image/')) {
              target[i] = savePhotoDataUrl(sessionId, side, i, item);
            }
          }
        } else {
          const index = Number(body.index);
          if (!Number.isInteger(index) || index < 0 || index > 3) {
            return sendJson(res, 400, { error: 'Invalid photo index (0-3)' });
          }
          if (body.dataUrl === null) {
            target[index] = null;
          } else if (typeof body.dataUrl === 'string') {
            target[index] = savePhotoDataUrl(sessionId, side, index, body.dataUrl);
          } else {
            return sendJson(res, 400, { error: 'Missing image data' });
          }
        }

        if (side === 'right' && !session.friendJoined) {
          session.friendJoined = true;
          session.friendJoinedAt = new Date().toISOString();
        }

        session.leftCompleted = session.leftPhotos.every(Boolean);
        session.rightCompleted = session.rightPhotos.every(Boolean);
        if (session.leftCompleted && session.rightCompleted && !session.completedAt) {
          session.completedAt = new Date().toISOString();
        } else if (!(session.leftCompleted && session.rightCompleted)) {
          session.completedAt = null;
        }

        saveSession(session);
        const pub = toPublicSession(session);
        broadcast(sessionId, {
          type: 'session_updated',
          event:
            session.leftCompleted && session.rightCompleted
              ? 'booth_completed'
              : 'photo_updated',
          side,
          session: pub,
        });
        return sendJson(res, 200, { session: pub });
      }

      const clearMatch = /^half\/(left|right)$/.exec(sub);
      if (req.method === 'DELETE' && clearMatch) {
        const side = clearMatch[1];
        deleteHalfPhotos(sessionId, side);
        if (side === 'left') {
          session.leftPhotos = [null, null, null, null];
          session.leftCompleted = false;
        } else {
          session.rightPhotos = [null, null, null, null];
          session.rightCompleted = false;
        }
        session.completedAt = null;
        saveSession(session);
        const pub = toPublicSession(session);
        broadcast(sessionId, {
          type: 'session_updated',
          event: 'half_reset',
          side,
          session: pub,
        });
        return sendJson(res, 200, { session: pub });
      }

      return sendJson(res, 404, { error: 'Endpoint not found' });
    }

    // Serve production build if present
    if (fs.existsSync(DIST_DIR)) {
      let filePath = path.join(DIST_DIR, pathname === '/' ? 'index.html' : pathname);
      if (!filePath.startsWith(DIST_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
        filePath = path.join(DIST_DIR, 'index.html');
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
      return fs.createReadStream(filePath).pipe(res);
    }

    res.writeHead(404);
    res.end('Not found');
  } catch (err) {
    if (err instanceof ValidationError) {
      return sendJson(res, 400, { error: err.message });
    }
    console.error('Server error:', err);
    sendJson(res, 500, { error: err instanceof Error ? err.message : 'Internal server error' });
  }
});

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (req, socket, head) => {
  const url = new URL(req.url || '/', `http://${req.headers.host || '127.0.0.1'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }
  const sessionId = url.searchParams.get('sessionId') || '';
  const side = url.searchParams.get('side') || 'viewer';
  const clientId = url.searchParams.get('clientId') || '';
  const session = loadSession(sessionId);
  if (!session) {
    socket.destroy();
    return;
  }

  wss.handleUpgrade(req, socket, head, (ws) => {
    /** @type {any} */ (ws).side = side;
    /** @type {any} */ (ws).clientId = clientId;
    if (!rooms.has(sessionId)) {
      rooms.set(sessionId, new Set());
    }
    const room = rooms.get(sessionId);
    room.add(ws);

    let event = 'presence_updated';
    if (side === 'right' && !session.friendJoined) {
      session.friendJoined = true;
      session.friendJoinedAt = new Date().toISOString();
      saveSession(session);
      event = 'friend_joined';
    }

    const pub = toPublicSession(session);
    ws.send(JSON.stringify({ type: 'session_state', session: pub }));
    broadcast(sessionId, { type: 'session_updated', event, session: pub });

    ws.on('close', () => {
      room.delete(ws);
      if (room.size === 0) {
        rooms.delete(sessionId);
      } else {
        const latest = loadSession(sessionId);
        if (latest) {
          broadcast(sessionId, {
            type: 'session_updated',
            event: 'presence_updated',
            session: toPublicSession(latest),
          });
        }
      }
    });
  });
});

const HOST = process.env.HOST || '0.0.0.0';
server.listen(PORT, HOST, () => {
  console.log(`other half backend listening on http://${HOST}:${PORT}`);
});
