const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const realtime = require('../src/services/realtimeService');

function makeMockClient() {
  const frames = [];
  let ended = false;
  return {
    frames,
    get ended() { return ended; },
    write(chunk) {
      if (ended) throw new Error('closed');
      frames.push(String(chunk));
    },
    end() { ended = true; },
    parseEvents() {
      return frames
        .filter((f) => f.includes('\nevent: '))
        .map((f) => {
          const eventMatch = f.match(/event:\s*(.+)/);
          const dataMatch = f.match(/data:\s*(.+)/);
          return {
            event: eventMatch ? eventMatch[1].trim() : null,
            data: dataMatch ? JSON.parse(dataMatch[1]) : null,
          };
        });
    },
  };
}

describe('Real-time SSE Event Bus (tenant isolation & lifecycle)', () => {
  beforeEach(() => realtime.resetForTests());
  afterEach(() => realtime.resetForTests());

  it('isolates company, candidate, and admin rooms strictly', () => {
    const compA = makeMockClient();
    const compB = makeMockClient();
    const candA = makeMockClient();
    const admin = makeMockClient();

    realtime.registerClient({ ...compA, userId: 'u1', role: 'COMPANY_OWNER', companyId: 'cA' });
    realtime.registerClient({ ...compB, userId: 'u2', role: 'COMPANY_OWNER', companyId: 'cB' });
    realtime.registerClient({ ...candA, userId: 'u3', role: 'CANDIDATE', candidateId: 'candA' });
    realtime.registerClient({ ...admin, userId: 'u4', role: 'SUPER_ADMIN' });

    // Emit to company A only
    const sentA = realtime.emitToCompany('cA', 'evidence:updated', { evidenceId: 'ev1' });
    assert.equal(sentA, 1);

    // Emit to candidate A only
    const sentCand = realtime.emitToCandidate('candA', 'notification', { title: 'Verified' });
    assert.equal(sentCand, 1);

    // Emit to admins only
    const sentAdmin = realtime.emitToAdmins('vacancy:status_updated', { vacancyId: 'v1' });
    assert.equal(sentAdmin, 1);

    assert.equal(compA.parseEvents().filter((e) => e.event === 'evidence:updated').length, 1);
    assert.equal(compB.parseEvents().filter((e) => e.event === 'evidence:updated').length, 0);
    assert.equal(candA.parseEvents().filter((e) => e.event === 'evidence:updated').length, 0);
    assert.equal(candA.parseEvents().filter((e) => e.event === 'notification').length, 1);
    assert.equal(compA.parseEvents().filter((e) => e.event === 'vacancy:status_updated').length, 0);
    assert.equal(admin.parseEvents().filter((e) => e.event === 'vacancy:status_updated').length, 1);
  });

  it('deduplicates multi-room delivery when a client belongs to multiple target rooms', () => {
    const dual = makeMockClient();
    realtime.registerClient({ ...dual, userId: 'u1', role: 'SUPER_ADMIN', companyId: 'cA' });

    const delivered = realtime.emitToRooms(['company:cA', 'admin', 'user:u1'], 'company:status_updated', { companyId: 'cA' });
    assert.equal(delivered, 1);
    assert.equal(dual.parseEvents().filter((e) => e.event === 'company:status_updated').length, 1);
  });

  it('enforces per-user connection cap by evicting the oldest stream', () => {
    const clients = [];
    for (let i = 0; i < realtime.MAX_CONNECTIONS_PER_USER + 1; i++) {
      const c = makeMockClient();
      realtime.registerClient({ ...c, userId: 'u-cap', role: 'CANDIDATE', candidateId: 'cand-cap' });
      clients.push(c);
    }
    assert.equal(clients[0].ended, true);
    assert.equal(realtime.getStats().totalConnections, realtime.MAX_CONNECTIONS_PER_USER);
  });

  it('cleans up clients on unsubscribe and broken write errors', () => {
    const c1 = makeMockClient();
    const sub1 = realtime.registerClient({ ...c1, userId: 'u1', role: 'CANDIDATE', candidateId: 'c1' });
    assert.equal(realtime.getStats().totalConnections, 1);

    sub1.unsubscribe();
    assert.equal(realtime.getStats().totalConnections, 0);

    const broken = {
      write() { throw new Error('socket reset'); },
      end() {},
    };
    realtime.registerClient({ ...broken, userId: 'u2', role: 'COMPANY_OWNER', companyId: 'co1' });
    // Handshake write failed so broken client is immediately evicted
    assert.equal(realtime.getStats().totalConnections, 0);
  });

  it('only grants admin channel to canonical admin roles', () => {
    assert.equal(realtime.isAdminRole('SUPER_ADMIN'), true);
    assert.equal(realtime.isAdminRole('VERIFICATION_ADMIN'), true);
    assert.equal(realtime.isAdminRole('SUPPORT_ADMIN'), true);
    assert.equal(realtime.isAdminRole('GENUAI_ADMIN'), true);
    assert.equal(realtime.isAdminRole('COMPANY_OWNER'), false);
    assert.equal(realtime.isAdminRole('CANDIDATE'), false);
  });
});

describe('API route contracts & tenant isolation', () => {
  const pool = require('../src/database/pool');

  function makeExpressApp(router, mountPath, { user, companyMembership = null }) {
    const express = require('express');
    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.user = user;
      req.companyMembership = companyMembership;
      next();
    });
    app.use(mountPath, router);
    return app;
  }

  async function request(app, method, url, body) {
    const http = require('node:http');
    const server = http.createServer(app);
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      return { status: res.status, json };
    } finally {
      await new Promise((r) => server.close(r));
    }
  }

  it('scopes company notification read/dismiss queries to user & company tenant', async () => {
    const queries = [];
    const origQuery = pool.query;
    pool.query = async (sql, params) => {
      queries.push({ sql: String(sql), params });
      if (String(sql).includes('UPDATE notifications') && String(sql).includes('WHERE id = $1')) {
        return { rowCount: 0, rows: [] };
      }
      if (String(sql).includes('DELETE FROM notifications')) {
        return { rowCount: 1, rows: [{ id: params[0] }] };
      }
      if (String(sql).includes('WHERE read = FALSE')) {
        return { rowCount: 3, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    };

    try {
      const reportsRouter = require('../src/routes/reports');
      // Extract handlers after router-level auth middleware
      const stack = reportsRouter.stack.filter((layer) => layer.route);
      const express = require('express');
      const testRouter = express.Router();
      for (const layer of stack) {
        const methods = Object.keys(layer.route.methods);
        for (const m of methods) {
          testRouter[m](layer.route.path, ...layer.route.stack.map((s) => s.handle));
        }
      }
      const app = makeExpressApp(testRouter, '/api/reports', {
        user: { id: 'user-A', role: 'COMPANY_OWNER' },
        companyMembership: { company_id: 'comp-A', member_role: 'COMPANY_OWNER', is_active: true },
      });

      const readRes = await request(app, 'PATCH', '/api/reports/notifications/notif-other-company/read');
      assert.equal(readRes.status, 404);
      assert.match(queries[0].sql, /user_id = \$2 OR company_id = \$3/i);
      assert.deepEqual(queries[0].params, ['notif-other-company', 'user-A', 'comp-A']);

      const allRes = await request(app, 'POST', '/api/reports/notifications/mark-all-read');
      assert.equal(allRes.status, 200);
      assert.equal(allRes.json.updatedCount, 3);

      const delRes = await request(app, 'DELETE', '/api/reports/notifications/notif-mine');
      assert.equal(delRes.status, 200);
      assert.equal(delRes.json.id, 'notif-mine');
    } finally {
      pool.query = origQuery;
    }
  });

  it('supports department deactivate/activate and blocks deactivation when active vacancies exist', async () => {
    const origQuery = pool.query;
    let activeVacancies = 2;
    pool.query = async (sql, params) => {
      const q = String(sql);
      if (q.includes('SELECT COUNT(*)::int AS count FROM company_roles')) {
        return { rowCount: 1, rows: [{ count: activeVacancies }] };
      }
      if (q.includes('UPDATE departments SET is_active = FALSE')) {
        return { rowCount: 1, rows: [{ id: params[0], name: 'Engineering', is_active: false }] };
      }
      if (q.includes('UPDATE departments SET is_active = TRUE')) {
        return { rowCount: 1, rows: [{ id: params[0], name: 'Engineering', is_active: true }] };
      }
      return { rowCount: 0, rows: [] };
    };

    try {
      const deptRouter = require('../src/routes/departments');
      const express = require('express');
      const testRouter = express.Router();
      for (const layer of deptRouter.stack.filter((l) => l.route)) {
        for (const m of Object.keys(layer.route.methods)) {
          testRouter[m](layer.route.path, ...layer.route.stack.map((s) => s.handle));
        }
      }
      const app = makeExpressApp(testRouter, '/api/departments', {
        user: { id: 'user-A', role: 'COMPANY_OWNER' },
        companyMembership: { company_id: 'comp-A', member_role: 'COMPANY_OWNER', is_active: true },
      });

      const blocked = await request(app, 'PATCH', '/api/departments/d1/deactivate');
      assert.equal(blocked.status, 400);

      activeVacancies = 0;
      const okDeact = await request(app, 'PATCH', '/api/departments/d1/deactivate');
      assert.equal(okDeact.status, 200);
      assert.equal(okDeact.json.department.is_active, false);

      const okAct = await request(app, 'PATCH', '/api/departments/d1/activate');
      assert.equal(okAct.status, 200);
      assert.equal(okAct.json.department.is_active, true);
    } finally {
      pool.query = origQuery;
    }
  });
});
