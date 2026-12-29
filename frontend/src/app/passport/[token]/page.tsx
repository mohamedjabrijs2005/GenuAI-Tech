'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import api from '@/lib/api';

interface Passport {
  displayName: string;
  verifiedCount: number;
  assessedCount: number;
  skills: { skill: string; level: 'verified' | 'assessed' }[];
}

export default function PublicPassportPage() {
  const params = useParams() as { token: string };
  const [data, setData] = useState<Passport | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get(`/candidate-portal/public-passport/${params.token}`)
      .then(r => setData(r.data))
      .catch(e => setError(e?.response?.data?.error || 'This passport could not be loaded.'));
  }, [params.token]);

  if (error) return <main style={{ padding: 40, textAlign: 'center' }}><p>{error}</p></main>;
  if (!data) return <main style={{ padding: 40, textAlign: 'center' }}><p>Loading…</p></main>;

  return (
    <main style={{ maxWidth: 620, margin: '40px auto', padding: 24 }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: 0 }}>{data.displayName}</h1>
      <p style={{ fontSize: 13, color: '#64748b', marginTop: 6 }}>
        {data.verifiedCount} verified · {data.assessedCount} assessed skills. Only proven skills are shown.
      </p>
      {data.skills.length === 0 ? (
        <p style={{ fontSize: 14, color: '#64748b' }}>No proven skills to show yet.</p>
      ) : (
        <ul style={{ listStyle: 'none', padding: 0, marginTop: 20 }}>
          {data.skills.map(s => (
            <li key={s.skill} style={{ display: 'flex', justifyContent: 'space-between', padding: '10px 0', borderTop: '1px solid #e2e8f0', fontSize: 14 }}>
              <span>{s.skill}</span>
              <span style={{ fontWeight: 700, color: s.level === 'verified' ? '#0f766e' : '#1d4ed8' }}>
                {s.level === 'verified' ? 'Verified' : 'Assessed'}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
