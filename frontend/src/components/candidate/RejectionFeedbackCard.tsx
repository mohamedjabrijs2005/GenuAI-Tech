'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

interface Rejection {
  targetId: string;
  roleTitle: string;
  rejectedAt: string;
  reasons: { code: string; text: string }[];
}

export default function RejectionFeedbackCard() {
  const [items, setItems] = useState<Rejection[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  async function requestReconsideration(targetId: string) {
    setBusy(targetId);
    try {
      const r = await api.post(`/candidate-portal/rejections/${targetId}/reconsider`);
      toast.success(r.data.message);
      setItems(prev => prev.filter(i => i.targetId !== targetId));
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not request reconsideration');
    } finally {
      setBusy(null);
    }
  }

  useEffect(() => {
    api.get('/candidate-portal/rejections').then(r => setItems(r.data.rejections || [])).catch(() => {});
  }, []);

  if (items.length === 0) return null;

  return (
    <section className="card" style={{ padding: 20, marginTop: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>Feedback on your applications</h2>
      <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px' }}>
        These reasons relate to evidence and the role&apos;s requirements. Address them, then you can be considered again.
      </p>
      {items.map(item => (
        <div key={item.targetId} style={{ borderTop: '1px solid #e2e8f0', padding: '12px 0' }}>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>{item.roleTitle}</div>
          <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: '#334155' }}>
            {item.reasons.map(r => <li key={r.code} style={{ marginBottom: 4 }}>{r.text}</li>)}
          </ul>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy === item.targetId}
            onClick={() => requestReconsideration(item.targetId)}
            style={{ marginTop: 10 }}
          >
            {busy === item.targetId ? 'Requesting…' : 'Request reconsideration'}
          </button>
        </div>
      ))}
    </section>
  );
}
