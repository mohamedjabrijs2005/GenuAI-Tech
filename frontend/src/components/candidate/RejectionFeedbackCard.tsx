'use client';

import { useEffect, useState } from 'react';
import api from '@/lib/api';

interface Rejection {
  targetId: string;
  roleTitle: string;
  rejectedAt: string;
  reasons: { code: string; text: string }[];
}

export default function RejectionFeedbackCard() {
  const [items, setItems] = useState<Rejection[]>([]);

  useEffect(() => {
    api.get('/candidate-portal/rejections').then(r => setItems(r.data.rejections || [])).catch(() => {});
  }, []);

  if (items.length === 0) return null;

  return (
    <section className="card" style={{ padding: 20, marginTop: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>Feedback on your applications</h2>
      <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px' }}>
        These reasons relate to evidence and the role's requirements. Address them, then you can be considered again.
      </p>
      {items.map(item => (
        <div key={item.targetId} style={{ borderTop: '1px solid #e2e8f0', padding: '12px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{item.roleTitle}</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#334155' }}>
            {item.reasons.map(r => <li key={r.code} style={{ marginBottom: 4 }}>{r.text}</li>)}
          </ul>
        </div>
      ))}
    </section>
  );
}
