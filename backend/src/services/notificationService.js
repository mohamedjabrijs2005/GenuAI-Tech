const realtime = require('./realtimeService');

/**
 * Shared notification helpers.
 * Persists in-app notifications into PostgreSQL and emits live SSE events
 * so connected candidate and company dashboards update immediately.
 */
async function createCandidateNotification(db, { candidateId, title, message, type = 'INFO', link = null }) {
  if (!candidateId || !title || !message) return null;
  const res = await db.query(
    `INSERT INTO candidate_notifications (candidate_id, title, message, type, link)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING *`,
    [candidateId, title, message, type, link]
  );
  const notification = res.rows[0] || null;
  if (notification) {
    try {
      realtime.emitToCandidate(candidateId, 'notification', {
        scope: 'candidate',
        notification,
      });
    } catch (_) {}
  }
  return notification;
}

async function createCompanyNotification(db, {
  companyId,
  userId = null,
  type = 'info',
  title,
  message,
  entityType = null,
  entityId = null,
}) {
  if (!companyId && !userId) return null;
  if (!title) return null;
  const res = await db.query(
    `INSERT INTO notifications (company_id, user_id, type, title, message, entity_type, entity_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [companyId || null, userId || null, type, title, message || null, entityType, entityId ? String(entityId) : null]
  );
  const notification = res.rows[0] || null;
  if (notification) {
    try {
      const targetRooms = [];
      if (companyId) targetRooms.push(`company:${companyId}`);
      if (userId) targetRooms.push(`user:${userId}`);
      realtime.emitToRooms(targetRooms, 'notification', {
        scope: 'company',
        notification,
      });
    } catch (_) {}
  }
  return notification;
}

module.exports = {
  createCandidateNotification,
  createCompanyNotification,
};
