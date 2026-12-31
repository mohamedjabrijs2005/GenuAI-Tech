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
  const [downloading, setDownloading] = useState(false);

  const [minLocal] = useState(() => new Date(Date.now() + 60 * 60 * 1000).toISOString().slice(0, 16));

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

  async function downloadIcs() {
    setDownloading(true);
    try {
      const res = await api.get(`/interviews/${interviewId}/ics`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(new Blob([res.data], { type: 'text/calendar;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `genuai-interview-${interviewId}.ics`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
      toast.success('Calendar invite downloaded');
    } catch (err: any) {
      toast.error(err?.response?.data?.error || 'Could not download calendar invite');
    } finally {
      setDownloading(false);
    }
  }

  return (
    <div style={{ marginTop: 10, padding: 12, border: '1px solid #e9e0c9', borderRadius: 10, background: '#fffdf7' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <div style={{ fontSize: 12, color: '#44403c' }}>
          Current time: {currentIso ? new Date(currentIso).toLocaleString() : 'not set'}
        </div>
        <button
          type="button"
          onClick={downloadIcs}
          disabled={downloading}
          style={{
            padding: '5px 10px',
            borderRadius: 6,
            fontSize: 11.5,
            fontWeight: 700,
            border: '1px solid #fde68a',
            background: '#fffbeb',
            color: '#854d0e',
            cursor: downloading ? 'not-allowed' : 'pointer',
          }}
        >
          {downloading ? 'Preparing…' : 'Download .ics Invite'}
        </button>
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          type="datetime-local"
          min={minLocal}
          value={value}
          onChange={e => setValue(e.target.value)}
          style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, border: '1px solid #e9e0c9', background: '#ffffff' }}
        />
        <select
          value={duration}
          onChange={e => setDuration(Number(e.target.value))}
          style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, border: '1px solid #e9e0c9', background: '#ffffff' }}
        >
          {[30, 45, 60, 90].map(m => <option key={m} value={m}>{m} min</option>)}
        </select>
        <button
          type="button"
          onClick={save}
          disabled={!value || saving}
          style={{
            padding: '6px 14px', borderRadius: 6, fontSize: 12, fontWeight: 600, border: 'none',
            background: value ? '#b8860b' : '#e9e0c9', color: value ? '#fff' : '#78716c', cursor: value ? 'pointer' : 'not-allowed',
          }}
        >
          {saving ? 'Saving…' : 'Reschedule'}
        </button>
      </div>
      <div style={{ fontSize: 11, color: '#78716c', marginTop: 6 }}>
        Must be a future time, within 90 days. Only scheduled interviews can move.
      </div>
    </div>
  );
}
