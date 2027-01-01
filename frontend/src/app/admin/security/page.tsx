'use client';

import React, { useEffect, useState, useCallback } from 'react';
import Link from 'next/link';
import { Shield, Lock, KeyRound, RefreshCw, Users, CheckCircle2, AlertCircle, LogOut, ArrowUpRight } from 'lucide-react';
import toast from 'react-hot-toast';
import { PageHeader } from '@/components/PageHeader';
import api from '@/lib/api';

interface SecurityOverview {
  posture: {
    httpOnlyCookieAuth: boolean;
    csrfProtection: boolean;
    blindScreeningEnabled: boolean;
    jwtSecretConfigured: boolean;
    nodeEnv: string;
    migrationCount: number;
    latestMigrationVersion: number;
  };
  users: {
    total_users: number;
    active_users: number;
    disabled_users: number;
    verified_users: number;
  };
  recentEvents: Array<{
    id: string;
    actor_role: string;
    action: string;
    entity_type: string;
    entity_id: string | null;
    reason: string | null;
    created_at: string;
  }>;
}

export default function AdminSecurityPage() {
  const [data, setData] = useState<SecurityOverview | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [targetUserId, setTargetUserId] = useState('');
  const [revokeReason, setRevokeReason] = useState('');
  const [revoking, setRevoking] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await api.get('/admin/security/overview');
      setData(res.data);
    } catch (err: any) {
      setError(err?.response?.data?.error || 'Could not load security overview.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function handleRevoke(e: React.FormEvent) {
    e.preventDefault();
    const id = targetUserId.trim();
    if (!id) return;
    setRevoking(true);
    try {
      const res = await api.post(`/admin/users/${encodeURIComponent(id)}/revoke-sessions`, {
        reason: revokeReason.trim() || 'Administrative session revocation',
      });
      toast.success(res.data?.message || 'Active sessions revoked.');
      setTargetUserId('');
      setRevokeReason('');
      load();
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not revoke sessions.');
    } finally {
      setRevoking(false);
    }
  }

  const controls = data
    ? [
        { label: 'HttpOnly Session Cookies', active: data.posture.httpOnlyCookieAuth, icon: Lock },
        { label: 'CSRF Origin & Token Guard', active: data.posture.csrfProtection, icon: Shield },
        { label: 'Server-Side Blind Screening', active: data.posture.blindScreeningEnabled, icon: CheckCircle2 },
        { label: 'Strong JWT Secret (32+ chars)', active: data.posture.jwtSecretConfigured, icon: KeyRound },
      ]
    : [];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <PageHeader
        title="Security & Session Controls"
        subtitle="Inspect active security posture, review recent governance events, and revoke user sessions instantly."
        action={
          <button
            type="button"
            onClick={load}
            disabled={loading}
            className="btn btn-secondary"
            style={{ borderColor: '#e9e0c9', background: '#ffffff', color: '#854d0e', display: 'inline-flex', alignItems: 'center', gap: 6 }}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        }
      />

      {error && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '12px 16px',
            borderRadius: 10,
            background: '#fef2f2',
            border: '1px solid #fecaca',
            color: '#991b1b',
            fontSize: 13,
          }}
        >
          <AlertCircle size={15} /> {error}
        </div>
      )}

      {loading && !data && (
        <div className="card" style={{ textAlign: 'center', color: '#854d0e', padding: 44 }}>
          <div className="spinner" style={{ margin: '0 auto 10px' }} />
          Loading security overview…
        </div>
      )}

      {data && (
        <>
          <div className="grid-4">
            <div className="card" style={{ borderTop: '3px solid #b8860b', padding: '18px 20px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Total Accounts</div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{data.users.total_users}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>{data.users.verified_users} verified email</div>
            </div>
            <div className="card" style={{ borderTop: '3px solid #d4af37', padding: '18px 20px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Active Users</div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>{data.users.active_users}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>{data.users.disabled_users} disabled</div>
            </div>
            <div className="card" style={{ borderTop: '3px solid #b8860b', padding: '18px 20px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Schema Ledger</div>
              <div style={{ fontSize: 28, fontWeight: 800, color: '#1c1917', marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>v{data.posture.latestMigrationVersion}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 4 }}>{data.posture.migrationCount} recorded migrations</div>
            </div>
            <div className="card" style={{ borderTop: '3px solid #d4af37', padding: '18px 20px' }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: '#854d0e', textTransform: 'uppercase', letterSpacing: '0.06em' }}>Environment</div>
              <div style={{ fontSize: 22, fontWeight: 800, color: '#854d0e', marginTop: 8, textTransform: 'capitalize' }}>{data.posture.nodeEnv}</div>
              <div style={{ fontSize: 12, color: '#78716c', marginTop: 6 }}>RBAC &amp; tenant isolation active</div>
            </div>
          </div>

          <div className="grid-2">
            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Active Security Controls</h2>
                  <p className="card-subtitle">Verified server-side protections enforced on every request</p>
                </div>
                <Shield size={18} color="#b8860b" />
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {controls.map((c) => {
                  const Icon = c.icon;
                  return (
                    <div
                      key={c.label}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '11px 14px',
                        borderRadius: 10,
                        border: '1px solid #e9e0c9',
                        background: c.active ? '#fffbeb' : '#fef2f2',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 13, fontWeight: 600, color: '#1c1917' }}>
                        <Icon size={15} color={c.active ? '#b8860b' : '#b91c1c'} />
                        {c.label}
                      </span>
                      <span
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          padding: '3px 9px',
                          borderRadius: 99,
                          letterSpacing: '0.04em',
                          background: c.active ? '#fef3c7' : '#fee2e2',
                          color: c.active ? '#854d0e' : '#991b1b',
                          border: `1px solid ${c.active ? '#fde68a' : '#fecaca'}`,
                        }}
                      >
                        {c.active ? 'ACTIVE' : 'ATTENTION'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div className="card-header" style={{ marginBottom: 0 }}>
                <div>
                  <h2 className="card-title">Force-Revoke User Sessions</h2>
                  <p className="card-subtitle">Increments the user&apos;s token version to immediately sign them out everywhere</p>
                </div>
                <LogOut size={18} color="#b8860b" />
              </div>
              <form onSubmit={handleRevoke} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label className="form-label" style={{ marginBottom: 0 }}>User UUID</label>
                    <Link href="/admin/users" style={{ display: 'inline-flex', alignItems: 'center', gap: 3, fontSize: 11.5, fontWeight: 600, color: '#854d0e', textDecoration: 'none' }}>
                      Browse users <ArrowUpRight size={12} />
                    </Link>
                  </div>
                  <input
                    type="text"
                    placeholder="e.g. 11111111-1111-4111-8111-111111111111"
                    value={targetUserId}
                    onChange={(e) => setTargetUserId(e.target.value)}
                    className="form-input"
                    required
                  />
                </div>
                <div>
                  <label className="form-label">Audit Reason</label>
                  <input
                    type="text"
                    placeholder="e.g. Compromised device reported"
                    value={revokeReason}
                    onChange={(e) => setRevokeReason(e.target.value)}
                    className="form-input"
                    maxLength={300}
                  />
                </div>
                <button
                  type="submit"
                  disabled={revoking || !targetUserId.trim()}
                  className="btn btn-gold"
                  style={{ width: '100%', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8, marginTop: 2 }}
                >
                  <Users size={15} /> {revoking ? 'Revoking Sessions…' : 'Revoke All Active Sessions'}
                </button>
              </form>
            </div>
          </div>

          <div className="card" style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div className="card-header" style={{ marginBottom: 0 }}>
              <div>
                <h2 className="card-title">Recent Security &amp; Governance Events</h2>
                <p className="card-subtitle">Latest 40 recorded logins, revocations, approvals, and broadcasts</p>
              </div>
            </div>
            {data.recentEvents.length === 0 ? (
              <div className="empty-state" style={{ padding: '32px 20px' }}>
                <div className="empty-title">No security events recorded yet</div>
                <div className="empty-desc">Actions like sign-ins, session revocations, and company reviews appear here automatically.</div>
              </div>
            ) : (
              <div className="table-wrapper" style={{ boxShadow: 'none' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Time</th>
                      <th>Action</th>
                      <th>Actor Role</th>
                      <th>Entity</th>
                      <th>Reason</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.recentEvents.map((ev) => (
                      <tr key={ev.id}>
                        <td className="td-muted">{new Date(ev.created_at).toLocaleString()}</td>
                        <td>
                          <span className="badge badge-gold">{ev.action}</span>
                        </td>
                        <td>{ev.actor_role || '—'}</td>
                        <td className="td-muted">{ev.entity_type || '—'}</td>
                        <td style={{ whiteSpace: 'normal', maxWidth: 320 }}>{ev.reason || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
