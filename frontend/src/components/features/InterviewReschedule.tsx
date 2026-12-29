'use client';

import { useState } from 'react';
import toast from 'react-hot-toast';
import api from '@/lib/api';

export default function InterviewReschedule({
  interviewId,
  currentIso,
  onMoved,
}: {
  interviewId: string;
  currentIso?: string;
  onMoved: (iso: string) => void;
}) {
  const [value, setValue] = useState('');
  const [duration, setDuration] = useState(60);
  const [saving, setSaving] = useState(false);

  const minLocal = new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16);

  async function save() {
    if (!value) return;
    setSaving(true);
    try {
      const iso = new Date(value).toISOString();
      const res = await api.patch(`/interviews/${interviewId}/reschedule`, { scheduledAt: iso, durationMins: duration });
      onMoved(res.data.interview.scheduled_at);
      toast.success('Interview rescheduled');
      setValue('');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not reschedule the interview');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div style={{ marginTop: 10, padding: 12, border: '1px solid #e2e8f0', borderRadius: 10, background: '#fff' }}>
      <div style={{ fontSize: 12, color: '#475569', marginBottom: 8 }}>
        Current time: {currentIso ? new Date(currentIso).toLocaleString() : 'not set'}
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="datetime-local"
          min={minLocal}
          value={value}
          onChange={e => setValue(e.target.value)}
          style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}
        />
        <select
          value={duration}
          onChange={e => setDuration(Number(e.target.value))}
          style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, border: '1px solid #cbd5e1' }}
        >
          {[30, 45, 60, 90].map(m => <option key={m} value={m}>{m} min</option>)}
        </select>
        <button
          type="button"
          onClick={save}
          disabled={!value || saving}
          style={{
            padding: '6px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600, border: 'none',
            background: value ? '#0f766e' : '#cbd5e1', color: '#fff', cursor: value ? 'pointer' : 'not-allowed',
          }}
        >
          {saving ? 'Saving…' : 'Reschedule'}
        </button>
      </div>
      <div style={{ fontSize: 11, color: '#64748b', marginTop: 6 }}>
        Must be a future time, within 90 days. Only scheduled interviews can move.
      </div>
    </div>
  );
}
