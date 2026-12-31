'use client';

import { useState, useEffect } from 'react';
import { Calendar, Mic, CheckCircle2, Clock, User, AlertCircle, RefreshCw, Video, MapPin, FileText } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import InterviewScorecard from '@/components/features/InterviewScorecard';
import InterviewReschedule from '@/components/features/InterviewReschedule';
import InterviewPrepPacket from '@/components/features/InterviewPrepPacket';

interface Interview {
  id: string;
  candidate_name?: string;
  candidate_first?: string;
  candidate_last?: string;
  candidate_label?: string;
  identity_revealed?: boolean;
  vacancy_title?: string;
  interviewer_name?: string;
  interview_date?: string;
  scheduled_at?: string;
  status?: string;
  type?: string;
  notes?: string;
  feedback?: string;
}

const STATUS_STYLE: Record<string, { bg: string; color: string; border: string }> = {
  scheduled: { bg: '#fffbeb', color: '#854d0e', border: '#fde68a' },
  completed: { bg: '#fef9c3', color: '#78350f', border: '#d4af37' },
  cancelled: { bg: '#fef2f2', color: '#991b1b', border: '#fecaca' },
  'no show': { bg: '#fffdf7', color: '#78716c', border: '#e9e0c9' },
};

export default function InterviewsPage() {
  const [interviews, setInterviews] = useState<Interview[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<'all' | 'scheduled' | 'completed'>('all');
  const [openScorecardId, setOpenScorecardId] = useState<string | null>(null);
  const [openRescheduleId, setOpenRescheduleId] = useState<string | null>(null);
  const [openPrepId, setOpenPrepId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const load = async () => {
    setLoading(true); setError('');
    try {
      const res = await api.get('/interviews');
      setInterviews(res.data?.interviews || res.data || []);
    } catch (e: any) {
      setError(e.response?.data?.error || 'Failed to load interviews');
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const handleCancel = async (id: string) => {
    setCancellingId(id);
    try {
      await api.patch(`/interviews/${id}/cancel`);
      setInterviews(prev => prev.map(x => x.id === id ? { ...x, status: 'Cancelled' } : x));
      toast.success('Interview cancelled');
    } catch (e: any) {
      toast.error(e.response?.data?.error || 'Could not cancel interview');
    } finally {
      setCancellingId(null);
    }
  };

  const filtered = interviews.filter(i => filter === 'all' || String(i.status || '').toLowerCase() === filter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* Header */}
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div className="breadcrumbs">
          <span>Company</span>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Interviews</span>
        </div>
        <div className="page-header-row">
          <div>
            <h1 className="page-title">Interviews</h1>
            <p className="page-subtitle">Track scheduled and completed interviews from your vacancy shortlists.</p>
          </div>
          <button className="btn btn-secondary btn-mobile-full" onClick={load} style={{ display: 'flex', alignItems: 'center', gap: 6, minHeight: 44 }}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="filter-bar flex-mobile-col" style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {(['all', 'scheduled', 'completed'] as const).map(f => (
          <button key={f} onClick={() => setFilter(f)}
            className={`btn btn-mobile-full ${filter === f ? 'btn-primary' : 'btn-secondary'}`}
            style={{ minHeight: 44, textTransform: 'capitalize' }}>
            {f === 'all' ? 'All Interviews' : f.charAt(0).toUpperCase() + f.slice(1)}
          </button>
        ))}
      </div>

      {/* Content */}
      {loading && <div style={{ textAlign: 'center', padding: 40 }}><div className="spinner" style={{ margin: '0 auto' }} /></div>}
      {error && <div className="card" style={{ padding: 24, textAlign: 'center', color: '#dc2626' }}><AlertCircle size={24} style={{ margin: '0 auto 8px', display: 'block' }} /><p>{error}</p></div>}

      {!loading && !error && filtered.length === 0 && (
        <div className="card" style={{ padding: 48, textAlign: 'center' }}>
          <Calendar size={36} style={{ color: 'var(--text-muted)', margin: '0 auto 12px', display: 'block' }} />
          <p style={{ fontSize: 14, color: 'var(--text-secondary)' }}>
            No {filter !== 'all' ? filter : ''} interviews yet. Invite candidates to assessment from the shortlist to schedule interviews.
          </p>
        </div>
      )}

      {!loading && filtered.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filtered.map(i => {
            const normStatus = String(i.status || 'Scheduled').toLowerCase();
            const badge = STATUS_STYLE[normStatus] || STATUS_STYLE.scheduled;
            const displayCandidate = i.identity_revealed
              ? (`${i.candidate_first || ''} ${i.candidate_last || ''}`.trim() || i.candidate_name || i.candidate_label || 'Candidate')
              : (i.candidate_label || i.candidate_name || 'Candidate');
            const timeValue = i.scheduled_at || i.interview_date;
            return (
              <div key={i.id} className="card" style={{ padding: '16px 20px', borderColor: '#e9e0c9' }}>
                <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, background: '#fffbeb', border: '1px solid #fde68a', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                    {i.type === 'Video' ? <Video size={18} style={{ color: '#b8860b' }} /> : <Mic size={18} style={{ color: '#854d0e' }} />}
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
                      {displayCandidate} — {i.vacancy_title || 'Role'}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, fontSize: 12, color: 'var(--text-secondary)' }}>
                      {i.interviewer_name && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><User size={12} />{i.interviewer_name}</span>}
                      {timeValue && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><Clock size={12} />{new Date(timeValue).toLocaleString()}</span>}
                      {i.type && <span style={{ display: 'flex', alignItems: 'center', gap: 4 }}><MapPin size={12} />{i.type}</span>}
                    </div>
                    {i.notes && <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 6, marginBottom: 0 }}>{i.notes}</p>}
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, marginTop: 10 }}>
                      <button
                        type="button"
                        onClick={() => setOpenPrepId(openPrepId === i.id ? null : i.id)}
                        style={{ fontSize: 12, fontWeight: 700, color: '#854d0e', background: 'none', border: 'none', padding: 0, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}
                      >
                        <FileText size={12} /> {openPrepId === i.id ? 'Hide brief' : 'Interview Brief'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setOpenScorecardId(openScorecardId === i.id ? null : i.id)}
                        style={{ fontSize: 12, fontWeight: 600, color: '#b8860b', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                      >
                        {openScorecardId === i.id ? 'Hide scorecard' : 'Scorecard'}
                      </button>
                      {normStatus !== 'cancelled' && normStatus !== 'completed' && (
                        <>
                          <button
                            type="button"
                            onClick={() => setOpenRescheduleId(openRescheduleId === i.id ? null : i.id)}
                            style={{ fontSize: 12, fontWeight: 600, color: '#44403c', background: 'none', border: 'none', padding: 0, cursor: 'pointer' }}
                          >
                            {openRescheduleId === i.id ? 'Close reschedule' : 'Reschedule / .ics'}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCancel(i.id)}
                            disabled={cancellingId === i.id}
                            style={{ fontSize: 12, fontWeight: 600, color: '#991b1b', background: 'none', border: 'none', padding: 0, cursor: cancellingId === i.id ? 'not-allowed' : 'pointer' }}
                          >
                            {cancellingId === i.id ? 'Cancelling…' : 'Cancel'}
                          </button>
                        </>
                      )}
                    </div>
                    {openPrepId === i.id && <InterviewPrepPacket interviewId={i.id} />}
                    {openRescheduleId === i.id && (
                      <InterviewReschedule
                        interviewId={i.id}
                        currentIso={timeValue}
                        onMoved={iso => {
                          setInterviews(prev => prev.map(x => x.id === i.id ? { ...x, scheduled_at: iso, interview_date: iso } : x));
                          setOpenRescheduleId(null);
                        }}
                      />
                    )}
                    {openScorecardId === i.id && <InterviewScorecard interviewId={i.id} />}
                  </div>
                  <span style={{
                    padding: '3px 10px', borderRadius: 20, fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap',
                    background: badge.bg,
                    color: badge.color,
                    border: `1px solid ${badge.border}`,
                  }}>
                    {(i.status || 'Scheduled').charAt(0).toUpperCase() + (i.status || 'Scheduled').slice(1)}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
