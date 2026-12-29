'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

export default function PassportCard() {
  const [active, setActive] = useState(false);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.get('/candidate-portal/passport').then(r => setActive(Boolean(r.data.active))).catch(() => {});
  }, []);

  async function createLink() {
    setBusy(true);
    try {
      const r = await api.post('/candidate-portal/passport');
      const url = `${window.location.origin}${r.data.path}`;
      setLink(url);
      setActive(true);
      try { await navigator.clipboard.writeText(url); toast.success('Link copied. Anyone with it can see your proven skills.'); }
      catch { toast.success('Link created. Copy it now; it is shown only once.'); }
    } catch {
      toast.error('Could not create the link');
    } finally { setBusy(false); }
  }

  async function revoke() {
    setBusy(true);
    try {
      await api.delete('/candidate-portal/passport');
      setActive(false);
      setLink('');
      toast.success('Link revoked. Old links stop working now.');
    } catch {
      toast.error('Could not revoke the link');
    } finally { setBusy(false); }
  }

  return (
    <section className="card" style={{ padding: 20, marginTop: 24 }}>
      <h2 style={{ fontSize: 15, fontWeight: 700, margin: '0 0 4px' }}>Skill passport</h2>
      <p style={{ fontSize: 12, color: '#64748b', margin: '0 0 12px' }}>
        A shareable page of your verified and assessed skills. It shows your first name and last initial only, never your email or phone.
      </p>
      {link && (
        <div style={{ fontSize: 12, background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: 10, marginBottom: 12, wordBreak: 'break-all' }}>
          {link}
        </div>
      )}
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={createLink} disabled={busy} style={{ padding: '8px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, border: 'none', background: '#0f766e', color: '#fff', cursor: 'pointer' }}>
          {active ? 'Create a new link' : 'Create passport link'}
        </button>
        {active && (
          <button type="button" onClick={revoke} disabled={busy} style={{ padding: '8px 14px', borderRadius: 8, fontSize: 12, fontWeight: 600, border: '1px solid #cbd5e1', background: '#fff', color: '#334155', cursor: 'pointer' }}>
            Revoke link
          </button>
        )}
      </div>
      <p style={{ fontSize: 11, color: '#64748b', margin: '10px 0 0' }}>
        {active ? 'A link is active. Creating a new one makes the old link stop working.' : 'No link is active.'}
      </p>
    </section>
  );
}
