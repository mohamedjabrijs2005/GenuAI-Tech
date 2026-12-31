'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';

interface Group {
  name: string;
  confidence: 'high' | 'name_only';
  accounts: { id: string; email: string; phoneOnFile: boolean }[];
}

export default function DuplicateCandidatesPage() {
  const [groups, setGroups] = useState<Group[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/admin/duplicate-candidates')
      .then(r => setGroups(r.data.groups || []))
      .catch(() => setError('Could not load the duplicate review.'))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div>
      <h1 className="page-title">Possible duplicate accounts</h1>
      <p style={{ fontSize: 13, color: '#64748b', marginBottom: 20 }}>
        Accounts that may belong to the same person. This list is for review only. Nothing is merged or changed here.
      </p>
      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}
      {loading ? <p>Loading…</p> : groups.length === 0 ? (
        <section className="card" style={{ padding: 20 }}>No possible duplicates found.</section>
      ) : groups.map(g => (
        <section key={g.name} className="card" style={{ padding: 20, marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <strong style={{ textTransform: 'capitalize' }}>{g.name}</strong>
            <span style={{ fontSize: 12, fontWeight: 600, color: g.confidence === 'high' ? '#b8860b' : '#64748b' }}>
              {g.confidence === 'high' ? 'Same phone number' : 'Same name only'}
            </span>
          </div>
          <table>
            <thead><tr><th>Account email</th><th>Phone on file</th><th>Account ID</th></tr></thead>
            <tbody>
              {g.accounts.map(a => (
                <tr key={a.id}>
                  <td>{a.email}</td>
                  <td>{a.phoneOnFile ? 'Yes' : 'No'}</td>
                  <td style={{ fontFamily: 'monospace', fontSize: 11 }}>{a.id}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
