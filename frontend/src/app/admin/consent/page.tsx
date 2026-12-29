'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';

interface Count { consent_type: string; total: number; active: number; }
interface Recent { consent_type: string; granted: boolean; policy_version: string; granted_at: string; revoked_at: string | null; email: string; }

export default function AdminConsentPage() {
  const [counts, setCounts] = useState<Count[]>([]);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/admin/consent-summary')
      .then(res => { setCounts(res.data.counts || []); setRecent(res.data.recent || []); })
      .catch(() => setError('Could not load consent records.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h1 className="page-title">Consent records</h1>
      <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
        Evidence of accepted terms and privacy policy. IP addresses are not shown here.
      </p>
      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}
      {loading ? <p>Loading…</p> : (
        <>
          <section className="card" style={{ padding: 20, marginBottom: 20 }}>
            <table style={{ width: '100%', fontSize: 13, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#64748b' }}>
                  <th style={{ padding: '6px 0' }}>Consent type</th><th>Total</th><th>Active</th>
                </tr>
              </thead>
              <tbody>
                {counts.map(c => (
                  <tr key={c.consent_type} style={{ borderTop: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '8px 0' }}>{c.consent_type}</td><td>{c.total}</td><td>{c.active}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
          <section className="card" style={{ padding: 20 }}>
            <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 10px' }}>Latest 50</h2>
            <table style={{ width: '100%', fontSize: 12, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: '#64748b' }}>
                  <th style={{ padding: '6px 0' }}>Account</th><th>Type</th><th>Policy</th><th>Granted</th><th>Status</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((r, i) => (
                  <tr key={i} style={{ borderTop: '1px solid #e2e8f0' }}>
                    <td style={{ padding: '6px 0' }}>{r.email}</td>
                    <td>{r.consent_type}</td>
                    <td>{r.policy_version}</td>
                    <td>{new Date(r.granted_at).toLocaleString()}</td>
                    <td>{r.revoked_at ? 'Withdrawn' : r.granted ? 'Active' : 'Declined'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </>
      )}
    </div>
  );
}
