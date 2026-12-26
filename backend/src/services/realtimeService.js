/**
 * Real-Time Event Bus (Server-Sent Events)
 *
 * Server-authoritative, tenant-isolated pub/sub broker.
 * Broadcasts minimal, idempotent event envelopes (no private evidence payloads)
 * so connected browsers immediately refresh authorized views & notifications.
 *
 * Rooms:
 *   - user:<userId>
 *   - company:<companyId>
 *   - candidate:<candidateId>
 *   - admin
 */

const ADMIN_ROLES = new Set([
  'SUPER_ADMIN',
  'VERIFICATION_ADMIN',
  'SUPPORT_ADMIN',
  'GENUAI_ADMIN',
]);

const MAX_CONNECTIONS_PER_USER = 5;
const MAX_TOTAL_CONNECTIONS = 1000;
const HEARTBEAT_INTERVAL_MS = 25000;

let nextEventId = 1;
let nextClientId = 1;

// Map<clientId, ClientRecord>
const clients = new Map();
// Map<roomKey, Set<clientId>>
const rooms = new Map();

let heartbeatTimer = null;

function isAdminRole(role) {
  return ADMIN_ROLES.has(String(role || '').toUpperCase());
}

function addToRoom(roomKey, clientId) {
  if (!roomKey) return;
  let set = rooms.get(roomKey);
  if (!set) {
    set = new Set();
    rooms.set(roomKey, set);
  }
  set.add(clientId);
}

function removeFromRoom(roomKey, clientId) {
  if (!roomKey) return;
  const set = rooms.get(roomKey);
  if (!set) return;
  set.delete(clientId);
  if (set.size === 0) rooms.delete(roomKey);
}

function ensureHeartbeat() {
  if (heartbeatTimer || clients.size === 0) return;
  heartbeatTimer = setInterval(() => {
    const now = Date.now();
    for (const [id, client] of clients.entries()) {
      try {
        client.write(`: ping ${now}\n\n`);
      } catch (_) {
        removeClient(id);
      }
    }
    if (clients.size === 0 && heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
  }, HEARTBEAT_INTERVAL_MS);
  if (typeof heartbeatTimer.unref === 'function') {
    heartbeatTimer.unref();
  }
}

function formatSseFrame(eventName, payload, id) {
  const safeEvent = String(eventName || 'message').replace(/[^\w:.-]/g, '_');
  const envelope = {
    id,
    type: safeEvent,
    timestamp: new Date().toISOString(),
    ...(payload && typeof payload === 'object' ? payload : { data: payload }),
  };
  return `id: ${id}\nevent: ${safeEvent}\ndata: ${JSON.stringify(envelope)}\n\n`;
}

function removeClient(clientId) {
  const client = clients.get(clientId);
  if (!client) return false;
  for (const roomKey of client.rooms) {
    removeFromRoom(roomKey, clientId);
  }
  clients.delete(clientId);
  if (clients.size === 0 && heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
  return true;
}

/**
 * Subscribe a writer function (or Express `res`) to authorized rooms.
 * Returns { clientId, rooms, unsubscribe }.
 */
function registerClient({ write, end, userId, role, companyId = null, candidateId = null }) {
  if (typeof write !== 'function' || !userId) {
    throw new Error('registerClient requires a write function and userId');
  }

  // Enforce global connection cap by refusing overflow safely
  if (clients.size >= MAX_TOTAL_CONNECTIONS) {
    const oldestKey = clients.keys().next().value;
    if (oldestKey !== undefined) {
      const oldest = clients.get(oldestKey);
      removeClient(oldestKey);
      if (oldest && typeof oldest.end === 'function') {
        try { oldest.end(); } catch (_) {}
      }
    }
  }

  // Enforce per-user cap (evict oldest session for this user)
  const userRoom = `user:${userId}`;
  const existingForUser = rooms.get(userRoom);
  if (existingForUser && existingForUser.size >= MAX_CONNECTIONS_PER_USER) {
    const oldestId = existingForUser.values().next().value;
    if (oldestId !== undefined) {
      const oldest = clients.get(oldestId);
      removeClient(oldestId);
      if (oldest && typeof oldest.end === 'function') {
        try { oldest.end(); } catch (_) {}
      }
    }
  }

  const clientId = nextClientId++;
  const clientRooms = new Set([userRoom]);
  if (companyId) clientRooms.add(`company:${companyId}`);
  if (candidateId) clientRooms.add(`candidate:${candidateId}`);
  if (isAdminRole(role)) clientRooms.add('admin');

  const record = {
    id: clientId,
    userId: String(userId),
    role: String(role || ''),
    companyId: companyId ? String(companyId) : null,
    candidateId: candidateId ? String(candidateId) : null,
    rooms: clientRooms,
    write,
    end: typeof end === 'function' ? end : null,
    connectedAt: new Date().toISOString(),
  };

  clients.set(clientId, record);
  for (const roomKey of clientRooms) {
    addToRoom(roomKey, clientId);
  }

  ensureHeartbeat();

  // Send immediate connected handshake with authorized channel names (no secrets)
  const helloId = nextEventId++;
  try {
    write(formatSseFrame('connected', {
      clientId,
      channels: Array.from(clientRooms).map((r) => r.split(':')[0]),
    }, helloId));
  } catch (_) {
    removeClient(clientId);
  }

  return {
    clientId,
    rooms: Array.from(clientRooms),
    unsubscribe: () => removeClient(clientId),
  };
}

function emitToRoom(roomKey, eventName, payload = {}) {
  if (!roomKey) return 0;
  const set = rooms.get(roomKey);
  if (!set || set.size === 0) return 0;

  const eventId = nextEventId++;
  const frame = formatSseFrame(eventName, payload, eventId);
  let delivered = 0;

  for (const clientId of Array.from(set)) {
    const client = clients.get(clientId);
    if (!client) {
      set.delete(clientId);
      continue;
    }
    try {
      client.write(frame);
      delivered += 1;
    } catch (_) {
      removeClient(clientId);
    }
  }
  return delivered;
}

function emitToUser(userId, eventName, payload = {}) {
  if (!userId) return 0;
  return emitToRoom(`user:${userId}`, eventName, payload);
}

function emitToCompany(companyId, eventName, payload = {}) {
  if (!companyId) return 0;
  return emitToRoom(`company:${companyId}`, eventName, payload);
}

function emitToCandidate(candidateId, eventName, payload = {}) {
  if (!candidateId) return 0;
  return emitToRoom(`candidate:${candidateId}`, eventName, payload);
}

function emitToAdmins(eventName, payload = {}) {
  return emitToRoom('admin', eventName, payload);
}

/**
 * Broadcast an event across multiple rooms without duplicating delivery
 * to clients subscribed to more than one target room.
 */
function emitToRooms(roomKeys, eventName, payload = {}) {
  const targetClientIds = new Set();
  for (const key of roomKeys || []) {
    if (!key) continue;
    const set = rooms.get(key);
    if (!set) continue;
    for (const cid of set) targetClientIds.add(cid);
  }
  if (targetClientIds.size === 0) return 0;

  const eventId = nextEventId++;
  const frame = formatSseFrame(eventName, payload, eventId);
  let delivered = 0;
  for (const cid of targetClientIds) {
    const client = clients.get(cid);
    if (!client) continue;
    try {
      client.write(frame);
      delivered += 1;
    } catch (_) {
      removeClient(cid);
    }
  }
  return delivered;
}

function getStats() {
  return {
    totalConnections: clients.size,
    roomCount: rooms.size,
    adminConnections: rooms.get('admin')?.size || 0,
  };
}

function resetForTests() {
  for (const id of Array.from(clients.keys())) {
    removeClient(id);
  }
  rooms.clear();
  if (heartbeatTimer) {
    clearInterval(heartbeatTimer);
    heartbeatTimer = null;
  }
}

module.exports = {
  registerClient,
  removeClient,
  emitToRoom,
  emitToRooms,
  emitToUser,
  emitToCompany,
  emitToCandidate,
  emitToAdmins,
  getStats,
  isAdminRole,
  resetForTests,
  MAX_CONNECTIONS_PER_USER,
};
