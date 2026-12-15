'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Upload, FileText, CheckCircle2, Trash2, Download, Briefcase, Clock } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';

interface ParsedSkillClaim {
  id: string;
  skill_name: string;
  source: string;
  confirmed_by_candidate: boolean;
}

interface WorkHistoryEntry {
  title: string;
  period?: string | null;
  raw?: string;
}

interface ResumeMetadata {
  id: string;
  file_name: string;
  mime_type?: string | null;
  file_size_bytes?: number | null;
  uploaded_at?: string;
  downloadUrl?: string;
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Failed to read selected file'));
    reader.readAsDataURL(file);
  });
}

export function CandidateResumePanel() {
  const [resume, setResume] = useState<ResumeMetadata | null>(null);
  const [parsedResumeId, setParsedResumeId] = useState<string | null>(null);
  const [workHistory, setWorkHistory] = useState<WorkHistoryEntry[]>([]);
  const [claims, setClaims] = useState<ParsedSkillClaim[]>([]);
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);

  const loadLatest = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/candidate/resumes/latest');
      setResume(res.data?.resume || null);
      setParsedResumeId(res.data?.parsedResume?.id || null);
      const exp = res.data?.parsedResume?.extracted_experience;
      setWorkHistory(Array.isArray(exp) ? exp : []);
      setClaims(Array.isArray(res.data?.skillClaims) ? res.data.skillClaims : []);
      setRemovedIds([]);
    } catch (_) {
      // Quiet fallback
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadLatest();
  }, [loadLatest]);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const isValidExt = /\.(pdf|docx)$/i.test(file.name);
    if (!isValidExt) {
      toast.error('Please upload a PDF or DOCX file.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      toast.error('Resume file must be under 5 MB.');
      return;
    }

    setUploading(true);
    try {
      const fileBase64 = await readFileAsBase64(file);
      const res = await api.post('/candidate/resumes/upload', {
        fileName: file.name,
        mimeType: file.type,
        fileBase64,
      });
      setResume(res.data?.resume || null);
      setParsedResumeId(res.data?.parsedResume?.id || null);
      const exp = res.data?.parsedResume?.extracted_experience;
      setWorkHistory(Array.isArray(exp) ? exp : []);
      setClaims(Array.isArray(res.data?.skillClaims) ? res.data.skillClaims : []);
      setRemovedIds([]);
      toast.success('Resume parsed! Review and confirm your claimed skills below.');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to upload and parse resume');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const toggleRemoveSkill = (id: string) => {
    setRemovedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleConfirmSkills = async () => {
    const acceptSkillIds = claims.filter((c) => !removedIds.includes(c.id)).map((c) => c.id);
    const removeSkillIds = removedIds;
    setSaving(true);
    try {
      const res = await api.post('/candidate/resumes/confirm-skills', {
        parsedResumeId,
        acceptSkillIds,
        removeSkillIds,
      });
      setClaims(Array.isArray(res.data?.skillClaims) ? res.data.skillClaims : []);
      setRemovedIds([]);
      toast.success('Parsed skills confirmed as Claimed (never auto-assessed or verified).');
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to save skill confirmations');
    } finally {
      setSaving(false);
    }
  };

  const handleDownload = async () => {
    if (!resume?.id) return;
    try {
      const res = await api.get(`/candidate/resumes/${resume.id}/download`, { responseType: 'blob' });
      const url = window.URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = resume.file_name || 'resume';
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch {
      toast.error('Failed to download resume');
    }
  };

  return (
    <div className="card" style={{ padding: '24px', display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="flex-mobile-col" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ fontSize: 16, fontWeight: 800, margin: 0, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
            <FileText size={18} style={{ color: 'var(--primary)' }} />
            <span>Resume Upload &amp; Skill Confirmation (PDF / DOCX)</span>
          </h2>
          <p style={{ fontSize: 12.5, color: 'var(--text-secondary)', margin: '4px 0 0' }}>
            Upload your PDF or DOCX resume to extract skills and work history. Extracted skills are stored only as{' '}
            <strong>Claimed</strong> after your confirmation — never auto-marked Assessed or Verified.
          </p>
        </div>

        <label
          className="btn btn-gold btn-sm"
          style={{ display: 'inline-flex', alignItems: 'center', gap: 6, cursor: uploading ? 'wait' : 'pointer' }}
        >
          <Upload size={14} />
          <span>{uploading ? 'Parsing Resume…' : resume ? 'Upload New Resume' : 'Upload PDF / DOCX'}</span>
          <input
            type="file"
            accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
            onChange={handleFileUpload}
            disabled={uploading}
            style={{ display: 'none' }}
          />
        </label>
      </div>

      {loading ? (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>Loading resume status…</div>
      ) : resume ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {/* Uploaded File Banner */}
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '10px 14px', borderRadius: 8, background: '#f8fafc', border: '1px solid var(--border)' }}>
            <div style={{ fontSize: 13 }}>
              <strong>{resume.file_name}</strong>
              {resume.file_size_bytes ? (
                <span style={{ color: 'var(--text-muted)', marginLeft: 8, fontSize: 12 }}>
                  ({Math.round(resume.file_size_bytes / 1024)} KB)
                </span>
              ) : null}
            </div>
            <button type="button" onClick={handleDownload} className="btn btn-secondary btn-xs" style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <Download size={12} /> Download Original
            </button>
          </div>

          {/* Parsed Work History */}
          {workHistory.length > 0 && (
            <div style={{ padding: '12px 14px', borderRadius: 8, background: '#fafaf9', border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
                <Briefcase size={14} style={{ color: 'var(--primary)' }} /> Parsed Work History ({workHistory.length})
              </div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5, color: 'var(--text-secondary)', display: 'flex', flexDirection: 'column', gap: 4 }}>
                {workHistory.slice(0, 6).map((item, i) => (
                  <li key={i}>
                    <strong>{item.title}</strong>
                    {item.period && <span style={{ color: 'var(--text-muted)' }}> ({item.period})</span>}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Parsed Skills Confirmation */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
              <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--text-primary)' }}>
                Extracted Skills ({claims.length}) — Accept or Remove
              </div>
              {claims.length > 0 && (
                <button
                  type="button"
                  onClick={handleConfirmSkills}
                  disabled={saving}
                  className="btn btn-primary btn-sm"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <CheckCircle2 size={14} />
                  <span>{saving ? 'Saving…' : 'Confirm Selected as Claimed'}</span>
                </button>
              )}
            </div>

            {claims.length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                No skills extracted or all parsed skills were removed.
              </div>
            ) : (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {claims.map((claim) => {
                  const markedRemove = removedIds.includes(claim.id);
                  return (
                    <div
                      key={claim.id}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        padding: '6px 10px',
                        borderRadius: 8,
                        fontSize: 12.5,
                        background: markedRemove ? '#fef2f2' : claim.confirmed_by_candidate ? '#fef3c7' : '#f8fafc',
                        border: `1px solid ${markedRemove ? '#fecaca' : claim.confirmed_by_candidate ? '#fde68a' : '#e2e8f0'}`,
                        textDecoration: markedRemove ? 'line-through' : 'none',
                      }}
                    >
                      <span style={{ fontWeight: 600 }}>{claim.skill_name}</span>
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: '#92400e', display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Clock size={10} /> {claim.confirmed_by_candidate ? 'Claimed' : 'Pending Claim'}
                      </span>
                      <button
                        type="button"
                        onClick={() => toggleRemoveSkill(claim.id)}
                        className="btn btn-xs"
                        title={markedRemove ? 'Keep skill' : 'Remove skill'}
                        style={{ padding: '2px 6px', color: markedRemove ? '#059669' : '#b91c1c' }}
                      >
                        {markedRemove ? 'Keep' : <Trash2 size={12} />}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          No resume uploaded yet. Upload a PDF or DOCX above to extract and confirm your claimed skills.
        </div>
      )}
    </div>
  );
}
