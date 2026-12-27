'use client';

import React, { useState, useEffect, useCallback } from 'react';
import { Upload, FileText, Download, Briefcase } from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';
import SkillConfirmChecklist from '@/components/features/SkillConfirmChecklist';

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
  const [workHistory, setWorkHistory] = useState<WorkHistoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);

  const loadLatest = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get('/candidate/resumes/latest');
      setResume(res.data?.resume || null);
      const exp = res.data?.parsedResume?.extracted_experience;
      setWorkHistory(Array.isArray(exp) ? exp : []);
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
      const exp = res.data?.parsedResume?.extracted_experience;
      setWorkHistory(Array.isArray(exp) ? exp : []);
      toast.success('Resume parsed! Review and confirm your skills below.');
      window.dispatchEvent(new Event('genuai:profile-changed'));
    } catch (err: any) {
      toast.error(err.response?.data?.error || 'Failed to upload and parse resume');
    } finally {
      setUploading(false);
      e.target.value = '';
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
          {resume?.id && <SkillConfirmChecklist resumeId={resume.id} />}
        </div>
      ) : (
        <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
          No resume uploaded yet. Upload a PDF or DOCX above to extract and confirm your claimed skills.
        </div>
      )}
    </div>
  );
}
