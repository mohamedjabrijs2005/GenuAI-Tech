'use client';

import { useState, useEffect, useCallback, Suspense } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowLeft, ArrowRight, Check, Plus, Trash2, Shield, AlertCircle,
  FileText, Target, Users as UsersIcon, CheckCircle2, Loader2,
  ChevronDown, ChevronUp, Eye, EyeOff, Briefcase, Info, Edit3, X,
} from 'lucide-react';
import api from '@/lib/api';
import toast from 'react-hot-toast';

// â”€â”€â”€ Types â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
interface Requirement {
  id: string;
  persisted?: boolean;
  name: string;
  type: 'Required' | 'Preferred';
  proficiency: 'Basic' | 'Intermediate' | 'Advanced' | 'Expert';
  method: 'Assessment' | 'Interview' | 'Project' | 'Credential' | 'Submission';
  description: string;
}

interface Blueprint {
  id: string;
  role_title: string;
  suggested_skills: Array<{ name: string; category?: string; importance?: string; description?: string }>;
  created_at?: string;
}

interface RoleMasterItem {
  id: string;
  title: string;
  job_description?: string;
  department_id?: string;
  department_name?: string;
  approved_role_blueprint_id?: string | null;
  status?: string;
}

interface Department { id: string; name: string; is_active: boolean; }

// â”€â”€â”€ Constants â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
const STEPS = [
  { id: 1, title: 'Job Details',           short: 'Job',      icon: FileText },
  { id: 2, title: 'Skills & Requirements', short: 'Skills',   icon: Target },
  { id: 3, title: 'Application Settings',  short: 'Settings', icon: UsersIcon },
  { id: 4, title: 'Review & Submit',       short: 'Review',   icon: Shield },
  { id: 5, title: 'Done',                  short: 'Done',     icon: CheckCircle2 },
];

const EXP_OPTIONS = [
  { value: 'entry', label: 'Entry Level' },
  { value: 'mid',   label: 'Mid Level' },
  { value: 'senior', label: 'Senior' },
  { value: 'lead',  label: 'Lead' },
  { value: 'executive', label: 'Executive' },
];

const EMP_OPTIONS = [
  { value: 'full_time',  label: 'Full Time' },
  { value: 'part_time',  label: 'Part Time' },
  { value: 'contract',   label: 'Contract' },
  { value: 'internship', label: 'Internship' },
  { value: 'freelance',  label: 'Freelance' },
];

const METHOD_OPTIONS: Array<{ value: Requirement['method']; label: string; apiValue: string }> = [
  { value: 'Assessment', label: 'Timed Assessment',         apiValue: 'Official Technical Assessment' },
  { value: 'Interview',  label: 'Structured Interview',     apiValue: 'Structured Interview' },
  { value: 'Project',    label: 'Project / Work Sample',    apiValue: 'Project Evaluation' },
  { value: 'Credential', label: 'Certificate / Credential', apiValue: 'Credential' },
  { value: 'Submission', label: 'Candidate Submission',     apiValue: 'Candidate Submission' },
];

function mapApiMethodToUi(apiMethod?: string): Requirement['method'] {
  const m = String(apiMethod || '').toLowerCase();
  if (m.includes('interview')) return 'Interview';
  if (m.includes('project')) return 'Project';
  if (m.includes('credential')) return 'Credential';
  if (m.includes('submission')) return 'Submission';
  return 'Assessment';
}

function mapUiMethodToApi(uiMethod: Requirement['method']): string {
  return METHOD_OPTIONS.find((m) => m.value === uiMethod)?.apiValue || 'Official Technical Assessment';
}

const localDateStr = (offsetDays = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return (
    <div className="flex items-center gap-1 mt-1 text-xs text-red-600 font-semibold">
      <AlertCircle size={12} className="shrink-0" /> <span>{msg}</span>
    </div>
  );
}

function Stepper({ current, onGoTo }: { current: number; onGoTo: (s: number) => void }) {
  return (
    <div className="card" style={{ padding: '20px 24px', marginBottom: 24 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 10 }}>
        <span style={{ fontSize: 11.5, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#b45309' }}>
          Step {current} of 5 â€” {STEPS[current - 1].title}
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#64748b' }}>
          {Math.round((current / 5) * 100)}%
        </span>
      </div>
      <div style={{ height: 6, background: '#e2e8f0', borderRadius: 99, marginBottom: 16, overflow: 'hidden' }}>
        <div
          style={{
            height: '100%',
            background: '#d97706',
            borderRadius: 99,
            width: `${(current / 5) * 100}%`,
            transition: 'width 0.3s ease',
          }}
        />
      </div>
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
        {STEPS.map((step) => {
          const done = current > step.id;
          const active = current === step.id;
          return (
            <button
              key={step.id}
              type="button"
              onClick={() => done && onGoTo(step.id)}
              disabled={!done && !active}
              style={{
                minHeight: 38,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 14px',
                borderRadius: 99,
                fontSize: 12.5,
                fontWeight: 700,
                border: active ? '2px solid #d97706' : '1px solid #e2e8f0',
                background: active ? '#fffbeb' : done ? '#f1f5f9' : '#ffffff',
                color: active ? '#92400e' : done ? '#334155' : '#94a3b8',
                cursor: done ? 'pointer' : 'default',
              }}
            >
              <span
                style={{
                  width: 20,
                  height: 20,
                  borderRadius: '50%',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 10.5,
                  fontWeight: 800,
                  flexShrink: 0,
                  background: active ? '#d97706' : done ? '#059669' : '#e2e8f0',
                  color: active || done ? '#ffffff' : '#64748b',
                }}
              >
                {done ? <Check size={11} /> : step.id}
              </span>
              <span className="hidden sm:inline">{step.title}</span>
              <span className="sm:hidden">{step.short}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function VacancyBuilderContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialVacancyId = searchParams?.get('vacancyId') || null;

  const [step, setStep] = useState(1);
  const [loadingDraft, setLoadingDraft] = useState(Boolean(initialVacancyId));
  const [saving, setSaving] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const [vacancyId, setVacancyId] = useState<string | null>(initialVacancyId);
  const [submitted, setSubmitted] = useState(false);

  // Step 1 state
  const [departments, setDepartments] = useState<Department[]>([]);
  const [roleMasters, setRoleMasters] = useState<RoleMasterItem[]>([]);
  const [showAdvancedRoleMaster, setShowAdvancedRoleMaster] = useState(false);
  const [selectedRoleMasterId, setSelectedRoleMasterId] = useState('');
  const [job, setJob] = useState({
    title: '',
    departmentId: '',
    departmentName: '',
    workMode: 'Hybrid',
    location: '',
    openings: 1,
    experienceLevel: 'mid',
    employmentType: 'full_time',
    salaryRange: '',
    deadline: localDateStr(30),
    description: '',
  });

  // Step 2 state
  const [requirements, setRequirements] = useState<Requirement[]>([]);
  const [reqSaveStatus, setReqSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'unsaved' | 'error'>('idle');
  const [reqSaveError, setReqSaveError] = useState('');
  const [editingReqId, setEditingReqId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState<Omit<Requirement, 'id' | 'persisted'> | null>(null);

  const [blueprints, setBlueprints] = useState<Blueprint[]>([]);
  const [selectedBpId, setSelectedBpId] = useState('');
  const [previewBp, setPreviewBp] = useState<Blueprint | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [importedTemplateIds, setImportedTemplateIds] = useState<string[]>([]);
  const [importConfirm, setImportConfirm] = useState<null | 'ask'>(null);

  const [newReq, setNewReq] = useState<Omit<Requirement, 'id' | 'persisted'>>({
    name: '',
    type: 'Required',
    proficiency: 'Intermediate',
    method: 'Assessment',
    description: '',
  });

  // Step 3 state
  const [appSettings, setAppSettings] = useState({
    candidateType: 'All',
    allowedDegrees: '',
    allowedDepartments: '',
    graduationYear: '',
    minCgpa: '',
    maxApplications: 1,
    allowMessaging: true,
    minCoverage: '',
  });

  // Load reference data + existing draft if vacancyId in URL
  useEffect(() => {
    api.get('/departments')
      .then((r) => setDepartments((r.data?.departments || []).filter((d: Department) => d.is_active)))
      .catch(() => {});

    api.get('/company/role-blueprints/approved')
      .then((r) => setBlueprints(r.data?.blueprints || []))
      .catch(() => {});

    api.get('/roles')
      .then((r) => {
        // Deduplicate by stable role ID
        const raw: RoleMasterItem[] = r.data?.roles || [];
        const uniqueById = Array.from(new Map(raw.map((item) => [item.id, item])).values());
        setRoleMasters(uniqueById);
      })
      .catch(() => {});
  }, []);

  const loadPersistedDraft = useCallback(async (id: string) => {
    setLoadingDraft(true);
    try {
      const res = await api.get(`/vacancies/${id}`);
      const v = res.data?.vacancy;
      const reqs = res.data?.requirements || [];
      if (v) {
        setVacancyId(v.id);
        setJob({
          title: v.title || '',
          departmentId: v.department_id || '',
          departmentName: v.department_name || '',
          workMode: v.work_mode || 'Hybrid',
          location: v.location || '',
          openings: Number(v.vacancy_count) || 1,
          experienceLevel: v.experience_level || 'mid',
          employmentType: v.employment_type || 'full_time',
          salaryRange: v.salary_range || '',
          deadline: v.closing_date ? String(v.closing_date).slice(0, 10) : '',
          description: v.job_description || '',
        });
        if (v.eligibility) {
          try {
            const parsed = typeof v.eligibility === 'string' ? JSON.parse(v.eligibility) : v.eligibility;
            if (parsed && typeof parsed === 'object') {
              setAppSettings((prev) => ({ ...prev, ...parsed }));
            }
          } catch (_) {}
        }
        setRequirements(
          reqs.map((r: any) => ({
            id: r.id,
            persisted: true,
            name: r.name,
            type: String(r.req_type || r.importance || 'Required').toLowerCase().startsWith('pref') ? 'Preferred' : 'Required',
            proficiency: (r.proficiency || 'Intermediate') as Requirement['proficiency'],
            method: mapApiMethodToUi(r.eval_method),
            description: r.description || '',
          }))
        );
        if (reqs.length > 0) setReqSaveStatus('saved');
      }
    } catch {
      toast.error('Could not load saved draft.');
    } finally {
      setLoadingDraft(false);
    }
  }, []);

  useEffect(() => {
    if (initialVacancyId) {
      loadPersistedDraft(initialVacancyId);
    }
  }, [initialVacancyId, loadPersistedDraft]);

  // Warn user on browser close/refresh when unsaved requirement edits exist
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (reqSaveStatus === 'unsaved') {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [reqSaveStatus]);

  const handleSelectRoleMaster = (rmId: string) => {
    setSelectedRoleMasterId(rmId);
    if (!rmId) return;
    const rm = roleMasters.find((r) => r.id === rmId);
    if (rm) {
      setJob((prev) => ({
        ...prev,
        title: prev.title.trim() ? prev.title : rm.title,
        description: prev.description.trim() ? prev.description : (rm.job_description || ''),
        departmentId: rm.department_id || prev.departmentId,
      }));
    }
  };

  // Validation
  const validateStep1 = () => {
    const e: Record<string, string> = {};
    if (!job.title.trim()) e.title = 'Job title is required.';
    if (!job.location.trim()) e.location = 'Work location is required.';
    if (Number(job.openings) < 1) e.openings = 'At least 1 opening is required.';
    if (job.deadline) {
      const d = new Date(job.deadline + 'T00:00:00');
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      if (isNaN(d.getTime()) || d < today) e.deadline = 'Deadline must be today or a future date.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const validateStep2 = () => {
    if (requirements.length === 0) {
      setErrors({ requirements: 'Add at least one skill or requirement before continuing.' });
      return false;
    }
    setErrors({});
    return true;
  };

  const validateStep3 = () => {
    const e: Record<string, string> = {};
    if (appSettings.minCgpa) {
      const v = parseFloat(appSettings.minCgpa);
      if (isNaN(v) || v < 0 || v > 10) e.minCgpa = 'CGPA must be between 0 and 10.';
    }
    if (appSettings.minCoverage) {
      const v = parseInt(appSettings.minCoverage, 10);
      if (isNaN(v) || v < 0 || v > 100) e.minCoverage = 'Coverage must be between 0% and 100%.';
    }
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  // Step 1 Save (POST first time, PUT when editing existing draft)
  const handleSaveStep1 = async () => {
    if (!validateStep1()) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        title: job.title.trim(),
        workMode: job.workMode,
        location: job.location.trim() || 'Remote',
        employmentType: job.employmentType,
        experienceLevel: job.experienceLevel,
        vacancyCount: Number(job.openings),
        jobDescription: job.description.trim() || undefined,
        salaryRange: job.salaryRange.trim() || undefined,
        closingDate: job.deadline || undefined,
      };
      if (job.departmentId) payload.departmentId = job.departmentId;
      else if (job.departmentName.trim()) payload.departmentName = job.departmentName.trim();
      if (selectedRoleMasterId) payload.roleMasterId = selectedRoleMasterId;

      if (vacancyId) {
        await api.put(`/vacancies/${vacancyId}`, payload);
        toast.success('Draft job details updated.');
        setStep(2);
      } else {
        const res = await api.post('/vacancies', payload);
        const id = res.data?.vacancy?.id;
        if (!id) throw new Error('No vacancy id returned');
        setVacancyId(id);
        if (typeof window !== 'undefined') {
          window.history.replaceState(null, '', `/company/vacancies/builder?vacancyId=${id}`);
        }
        toast.success('Vacancy created as draft.');
        setStep(2);
      }
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Failed to save job details.';
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  };

  // Step 2: Persist a single requirement immediately when vacancyId exists
  const persistNewRequirement = async (reqItem: Omit<Requirement, 'id' | 'persisted'>): Promise<Requirement | null> => {
    if (!vacancyId) {
      return { ...reqItem, id: `local-${Date.now()}-${Math.random().toString(36).slice(2)}`, persisted: false };
    }
    setReqSaveStatus('saving');
    setReqSaveError('');
    try {
      const res = await api.post(`/vacancies/${vacancyId}/requirements`, {
        name: reqItem.name.trim(),
        reqType: reqItem.type,
        importance: reqItem.type === 'Required' ? 'REQUIRED' : 'PREFERRED',
        proficiency: reqItem.proficiency,
        evalMethod: mapUiMethodToApi(reqItem.method),
        description: reqItem.description.trim() || undefined,
        category: 'Technical',
        priority: reqItem.type === 'Required' ? 'High' : 'Medium',
      });
      const saved = res.data?.requirement;
      setReqSaveStatus('saved');
      return {
        id: saved?.id || `local-${Date.now()}`,
        persisted: Boolean(saved?.id),
        name: saved?.name || reqItem.name.trim(),
        type: reqItem.type,
        proficiency: reqItem.proficiency,
        method: reqItem.method,
        description: reqItem.description.trim(),
      };
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Could not save requirement.';
      setReqSaveStatus('error');
      setReqSaveError(msg);
      toast.error(msg);
      return null;
    }
  };

  const handleAddRequirement = async () => {
    if (!newReq.name.trim()) {
      setErrors({ reqName: 'Requirement name is required.' });
      return;
    }
    if (requirements.some((r) => r.name.trim().toLowerCase() === newReq.name.trim().toLowerCase())) {
      setErrors({ reqName: 'This requirement is already in the list.' });
      return;
    }
    const created = await persistNewRequirement(newReq);
    if (!created) return; // failed save does not mutate or report success
    setRequirements((prev) => [...prev, created]);
    setNewReq({ name: '', type: 'Required', proficiency: 'Intermediate', method: 'Assessment', description: '' });
    setErrors((prev) => ({ ...prev, reqName: '', requirements: '' }));
  };

  const handleStartEditReq = (r: Requirement) => {
    setEditingReqId(r.id);
    setEditDraft({
      name: r.name,
      type: r.type,
      proficiency: r.proficiency,
      method: r.method,
      description: r.description,
    });
  };

  const handleSaveEditReq = async (reqId: string) => {
    if (!editDraft || !editDraft.name.trim()) {
      toast.error('Requirement name is required.');
      return;
    }
    const target = requirements.find((r) => r.id === reqId);
    if (!target) return;

    if (vacancyId && target.persisted) {
      setReqSaveStatus('saving');
      setReqSaveError('');
      try {
        await api.put(`/vacancies/${vacancyId}/requirements/${reqId}`, {
          name: editDraft.name.trim(),
          reqType: editDraft.type,
          importance: editDraft.type === 'Required' ? 'REQUIRED' : 'PREFERRED',
          proficiency: editDraft.proficiency,
          evalMethod: mapUiMethodToApi(editDraft.method),
          description: editDraft.description.trim(),
        });
        setReqSaveStatus('saved');
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Failed to update requirement.';
        setReqSaveStatus('error');
        setReqSaveError(msg);
        toast.error(msg);
        return;
      }
    }
    setRequirements((prev) => prev.map((r) => (r.id === reqId ? { ...r, ...editDraft, name: editDraft.name.trim() } : r)));
    setEditingReqId(null);
    setEditDraft(null);
  };

  const handleRemoveRequirement = async (reqId: string) => {
    const target = requirements.find((r) => r.id === reqId);
    if (!target) return;
    if (vacancyId && target.persisted) {
      setReqSaveStatus('saving');
      setReqSaveError('');
      try {
        await api.delete(`/vacancies/${vacancyId}/requirements/${reqId}`);
        setReqSaveStatus('saved');
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Failed to delete requirement.';
        setReqSaveStatus('error');
        setReqSaveError(msg);
        toast.error(msg);
        return;
      }
    }
    setRequirements((prev) => prev.filter((r) => r.id !== reqId));
  };

  // Template import
  const handleSelectBlueprint = (bpId: string) => {
    setSelectedBpId(bpId);
    const bp = blueprints.find((b) => b.id === bpId) || null;
    setPreviewBp(bp);
    setShowPreview(Boolean(bp));
    setImportConfirm(null);
  };

  const handleImportBlueprint = () => {
    if (!previewBp) return;
    if (importedTemplateIds.includes(previewBp.id)) {
      toast.error('This template was already imported.');
      return;
    }
    if (requirements.length > 0) {
      setImportConfirm('ask');
      return;
    }
    doImport('replace');
  };

  const doImport = async (mode: 'merge' | 'replace') => {
    if (!previewBp) return;
    const incomingRaw: Array<Omit<Requirement, 'id' | 'persisted'>> = (previewBp.suggested_skills || []).map((s) => ({
      name: s.name,
      type: s.importance === 'Must-have' ? 'Required' : 'Preferred',
      proficiency: 'Intermediate',
      method: 'Assessment',
      description: s.description || '',
    }));

    if (incomingRaw.length === 0) {
      toast.error('Selected template has no requirements to import.');
      return;
    }

    setReqSaveStatus('saving');
    setReqSaveError('');

    if (mode === 'replace') {
      // Remove existing persisted requirements first
      if (vacancyId) {
        for (const existing of requirements) {
          if (existing.persisted) {
            try {
              await api.delete(`/vacancies/${vacancyId}/requirements/${existing.id}`);
            } catch (err: unknown) {
              const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Failed to replace existing requirements.';
              setReqSaveStatus('error');
              setReqSaveError(msg);
              toast.error(msg);
              return;
            }
          }
        }
      }
      const createdList: Requirement[] = [];
      for (const item of incomingRaw) {
        const saved = await persistNewRequirement(item);
        if (!saved) return;
        createdList.push(saved);
      }
      setRequirements(createdList);
      setImportedTemplateIds((prev) => Array.from(new Set([...prev, previewBp.id])));
      setReqSaveStatus('saved');
      toast.success(`Imported ${createdList.length} requirements from template.`);
    } else {
      const existingNames = new Set(requirements.map((r) => r.name.trim().toLowerCase()));
      const toAdd = incomingRaw.filter((r) => !existingNames.has(r.name.trim().toLowerCase()));
      if (toAdd.length === 0) {
        setReqSaveStatus('saved');
        setImportConfirm(null);
        setShowPreview(false);
        toast('All requirements from this template are already in your list.');
        return;
      }
      const addedList: Requirement[] = [];
      for (const item of toAdd) {
        const saved = await persistNewRequirement(item);
        if (!saved) return;
        addedList.push(saved);
      }
      setRequirements((prev) => [...prev, ...addedList]);
      setImportedTemplateIds((prev) => Array.from(new Set([...prev, previewBp.id])));
      setReqSaveStatus('saved');
      toast.success(`Merged ${addedList.length} new requirement(s) (${incomingRaw.length - toAdd.length} duplicates skipped).`);
    }

    setImportConfirm(null);
    setShowPreview(false);
    setSelectedBpId('');
    setErrors((prev) => ({ ...prev, requirements: '' }));
  };

  // Step 2 next
  const handleStep2Next = async () => {
    if (!validateStep2()) return;
    // Save any unpersisted items if needed
    const unpersisted = requirements.filter((r) => !r.persisted);
    if (vacancyId && unpersisted.length > 0) {
      setReqSaveStatus('saving');
      const nextList = [...requirements];
      for (let i = 0; i < nextList.length; i++) {
        if (!nextList[i].persisted) {
          const saved = await persistNewRequirement(nextList[i]);
          if (!saved) return;
          nextList[i] = saved;
        }
      }
      setRequirements(nextList);
    }
    setReqSaveStatus('saved');
    setStep(3);
  };

  // Step 3 next â€” persist eligibility settings to vacancy draft
  const handleStep3Next = async () => {
    if (!validateStep3()) return;
    if (vacancyId) {
      setSaving(true);
      try {
        await api.put(`/vacancies/${vacancyId}`, { eligibility: appSettings });
      } catch (err: unknown) {
        const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Failed to save application settings.';
        toast.error(msg);
        setSaving(false);
        return;
      }
      setSaving(false);
    }
    setStep(4);
  };

  // Final Submit
  const handleSubmitForApproval = async () => {
    if (!vacancyId || submitting || submitted) return;
    setSubmitting(true);
    try {
      await api.post(`/vacancies/${vacancyId}/submit`);
      setSubmitted(true);
      setStep(5);
      toast.success('Vacancy submitted for admin review!');
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error || 'Submission failed. Please check requirements and try again.';
      toast.error(msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSaveDraftOnly = () => {
    if (!vacancyId) return;
    toast.success('Vacancy saved as Draft.');
    router.push(`/company/vacancies/${vacancyId}`);
  };

  const handleBack = () => {
    if (step > 1 && step < 5) setStep(step - 1);
  };

  if (loadingDraft) {
    return (
      <div className="flex items-center justify-center min-h-[300px]">
        <div className="text-center">
          <Loader2 size={24} className="animate-spin mx-auto mb-2 text-amber-600" />
          <div className="text-xs text-slate-500">Loading saved draft...</div>
        </div>
      </div>
    );
  }

  return (
    <div>
      {/* Page Header */}
      <div className="page-header" style={{ marginBottom: 24 }}>
        <div className="breadcrumbs">
          <Link href="/company/vacancies">Vacancies</Link>
          <span className="breadcrumb-sep">/</span>
          <span className="breadcrumb-current">Create Vacancy</span>
        </div>
        <div className="page-header-row">
          <div>
            <h1 className="page-title">Create a Vacancy</h1>
            <p className="page-subtitle">Post a role in minutes and start reviewing qualified candidates.</p>
          </div>
          <Link href="/company/vacancies" className="btn btn-secondary" style={{ minHeight: 44, display: 'inline-flex', alignItems: 'center' }}>
            Cancel
          </Link>
        </div>
      </div>

      {/* Stepper */}
      <Stepper current={step} onGoTo={(s) => { if (s < step) setStep(s); }} />

      {/* â”€â”€â”€ STEP 1: Job Details â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {step === 1 && (
        <div className="card p-4 sm:p-6">
          <div className="card-header mb-4">
            <div>
              <h2 className="card-title flex items-center gap-2">
                <FileText size={18} className="text-amber-600" />
                Job Details
              </h2>
              <p className="card-subtitle">Describe the role so candidates understand what to expect.</p>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4">
            <div className="form-group mb-0">
              <label className="form-label">Job / Role Title <span className="required">*</span></label>
              <input
                className={`form-input min-h-[44px] w-full${errors.title ? ' error' : ''}`}
                value={job.title}
                onChange={(e) => { setJob((j) => ({ ...j, title: e.target.value })); setErrors((p) => ({ ...p, title: '' })); }}
                placeholder="e.g. Senior Backend Engineer"
              />
              <FieldError msg={errors.title} />
            </div>

            <div className="form-group mb-0">
              <label className="form-label">Department</label>
              {departments.length > 0 ? (
                <select
                  className="form-select min-h-[44px] w-full"
                  value={job.departmentId}
                  onChange={(e) => setJob((j) => ({ ...j, departmentId: e.target.value, departmentName: '' }))}
                >
                  <option value="">â€” Select or leave blank to auto-create â€”</option>
                  {departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
              ) : (
                <input
                  className="form-input min-h-[44px] w-full"
                  value={job.departmentName}
                  onChange={(e) => setJob((j) => ({ ...j, departmentName: e.target.value }))}
                  placeholder="e.g. Engineering (created automatically)"
                />
              )}
              <div className="form-hint">Leave blank to auto-create based on the job title.</div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="form-group mb-0">
                <label className="form-label">Work Mode</label>
                <select className="form-select min-h-[44px] w-full" value={job.workMode} onChange={(e) => setJob((j) => ({ ...j, workMode: e.target.value }))}>
                  <option>Hybrid</option>
                  <option>Remote</option>
                  <option>On-site</option>
                </select>
              </div>
              <div className="form-group mb-0">
                <label className="form-label">Work Location <span className="required">*</span></label>
                <input
                  className={`form-input min-h-[44px] w-full${errors.location ? ' error' : ''}`}
                  value={job.location}
                  onChange={(e) => { setJob((j) => ({ ...j, location: e.target.value })); setErrors((p) => ({ ...p, location: '' })); }}
                  placeholder="e.g. Bengaluru / Remote"
                />
                <FieldError msg={errors.location} />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="form-group mb-0">
                <label className="form-label">Number of Openings</label>
                <input
                  className={`form-input min-h-[44px] w-full${errors.openings ? ' error' : ''}`}
                  type="number"
                  min={1}
                  max={999}
                  value={job.openings}
                  onChange={(e) => { setJob((j) => ({ ...j, openings: Number(e.target.value) })); setErrors((p) => ({ ...p, openings: '' })); }}
                />
                <FieldError msg={errors.openings} />
              </div>
              <div className="form-group mb-0">
                <label className="form-label">Experience Level</label>
                <select className="form-select min-h-[44px] w-full" value={job.experienceLevel} onChange={(e) => setJob((j) => ({ ...j, experienceLevel: e.target.value }))}>
                  {EXP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="form-group mb-0">
                <label className="form-label">Employment Type</label>
                <select className="form-select min-h-[44px] w-full" value={job.employmentType} onChange={(e) => setJob((j) => ({ ...j, employmentType: e.target.value }))}>
                  {EMP_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </div>
              <div className="form-group mb-0">
                <label className="form-label">Salary / Stipend <span className="font-normal text-slate-500">(optional)</span></label>
                <input
                  className="form-input min-h-[44px] w-full"
                  value={job.salaryRange}
                  onChange={(e) => setJob((j) => ({ ...j, salaryRange: e.target.value }))}
                  placeholder="e.g. â‚¹8â€“12 LPA or Competitive"
                />
              </div>
            </div>

            <div className="form-group mb-0">
              <label className="form-label">Application Deadline <span className="font-normal text-slate-500">(optional)</span></label>
              <input
                type="date"
                className={`form-input min-h-[44px] w-full sm:max-w-[260px]${errors.deadline ? ' error' : ''}`}
                value={job.deadline}
                min={localDateStr(0)}
                max={localDateStr(365)}
                onChange={(e) => { setJob((j) => ({ ...j, deadline: e.target.value })); setErrors((p) => ({ ...p, deadline: '' })); }}
              />
              <FieldError msg={errors.deadline} />
            </div>

            <div className="form-group mb-0">
              <label className="form-label">Job Description <span className="font-normal text-slate-500">(optional)</span></label>
              <textarea
                className="form-input w-full min-h-[110px]"
                rows={4}
                value={job.description}
                onChange={(e) => setJob((j) => ({ ...j, description: e.target.value }))}
                placeholder="Describe responsibilities, day-to-day work, and team context..."
              />
            </div>

            {/* Advanced: Optional Role Master link */}
            {roleMasters.length > 0 && (
              <div className="border border-slate-200 rounded-xl p-3 bg-slate-50">
                <button
                  type="button"
                  onClick={() => setShowAdvancedRoleMaster((v) => !v)}
                  className="w-full flex items-center justify-between text-xs font-bold text-slate-700 min-h-[36px]"
                >
                  <span>Advanced: Link to existing company role record (optional)</span>
                  {showAdvancedRoleMaster ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                </button>
                {showAdvancedRoleMaster && (
                  <div className="mt-2.5 space-y-2">
                    <p className="text-[11px] text-slate-500">
                      Create a brand-new custom vacancy above, or optionally prefill from a prior role record.
                    </p>
                    <select
                      className="form-select min-h-[44px] w-full text-xs"
                      value={selectedRoleMasterId}
                      onChange={(e) => handleSelectRoleMaster(e.target.value)}
                    >
                      <option value="">â€” Custom vacancy (default) â€”</option>
                      {roleMasters.map((rm) => (
                        <option key={rm.id} value={rm.id}>
                          {rm.title}
                          {rm.department_name ? ` Â· ${rm.department_name}` : ''}
                          {rm.approved_role_blueprint_id ? ' [Has Approved Template]' : ''}
                          {` (${rm.id.slice(0, 6)})`}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            )}
          </div>

          <div className="flex justify-end mt-6 pt-5 border-t border-slate-200">
            <button
              type="button"
              className="btn btn-gold min-h-[44px] w-full sm:w-auto sm:min-w-[170px] inline-flex items-center justify-center gap-2"
              onClick={handleSaveStep1}
              disabled={saving}
            >
              {saving ? <><Loader2 size={15} className="animate-spin" /> Saving...</> : <>Save Draft &amp; Continue <ArrowRight size={15} /></>}
            </button>
          </div>
        </div>
      )}

      {/* â”€â”€â”€ STEP 2: Skills & Requirements â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {step === 2 && (
        <div className="flex flex-col gap-4">
          <div className="card p-4 sm:p-6">
            <div className="card-header mb-4 flex-wrap gap-2">
              <div>
                <h2 className="card-title flex items-center gap-2">
                  <Target size={18} className="text-amber-600" />
                  Skills &amp; Requirements ({requirements.length})
                </h2>
                <p className="card-subtitle">Single editable list of requirements for this vacancy.</p>
              </div>
              <div>
                {reqSaveStatus === 'saving' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                    <Loader2 size={11} className="animate-spin" /> Saving...
                  </span>
                )}
                {reqSaveStatus === 'saved' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                    <CheckCircle2 size={11} /> Saved
                  </span>
                )}
                {reqSaveStatus === 'unsaved' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                    Unsaved changes
                  </span>
                )}
                {reqSaveStatus === 'error' && (
                  <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold bg-red-50 text-red-700 border border-red-200">
                    <AlertCircle size={11} /> Save failed
                  </span>
                )}
              </div>
            </div>

            {reqSaveError && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg mb-4 text-xs font-semibold text-red-700 flex items-center gap-2">
                <AlertCircle size={14} className="shrink-0" /> {reqSaveError}
              </div>
            )}

            {/* Template selector */}
            {blueprints.length > 0 && (
              <div className="mb-5 p-3.5 sm:p-4 bg-slate-50 rounded-xl border border-slate-200">
                <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-2">
                  Import from a saved role template (optional)
                </div>
                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    className="form-select min-h-[44px] flex-1"
                    value={selectedBpId}
                    onChange={(e) => handleSelectBlueprint(e.target.value)}
                  >
                    <option value="">â€” Select a role template â€”</option>
                    {blueprints.map((bp) => (
                      <option key={bp.id} value={bp.id}>
                        {bp.role_title} ({(bp.suggested_skills || []).length} skills)
                        {importedTemplateIds.includes(bp.id) ? ' â€” Imported' : ''}
                      </option>
                    ))}
                  </select>
                  {previewBp && (
                    <button
                      type="button"
                      className="btn btn-secondary min-h-[44px] inline-flex items-center justify-center gap-1.5"
                      onClick={() => setShowPreview((v) => !v)}
                    >
                      {showPreview ? <EyeOff size={14} /> : <Eye size={14} />}
                      {showPreview ? 'Hide preview' : 'Preview'}
                    </button>
                  )}
                </div>

                {showPreview && previewBp && (
                  <div className="mt-3 p-3.5 bg-white border border-slate-200 rounded-lg">
                    <div className="text-xs font-bold text-slate-900 mb-2">
                      Template preview: {previewBp.role_title} ({(previewBp.suggested_skills || []).length} requirements)
                    </div>
                    <div className="flex flex-col gap-1.5 max-h-48 overflow-y-auto mb-3">
                      {(previewBp.suggested_skills || []).map((s, i) => (
                        <div key={i} className="flex items-center gap-2 text-xs">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            s.importance === 'Must-have' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                          }`}>
                            {s.importance === 'Must-have' ? 'Required' : 'Preferred'}
                          </span>
                          <span className="font-semibold text-slate-900">{s.name}</span>
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      className="btn btn-gold min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5"
                      onClick={handleImportBlueprint}
                    >
                      <Plus size={14} /> Import requirements
                    </button>
                  </div>
                )}

                {importConfirm === 'ask' && (
                  <div className="mt-3 p-3.5 bg-amber-50 border border-amber-300 rounded-lg">
                    <div className="text-xs font-bold text-slate-900 mb-2.5">
                      You already have {requirements.length} requirement{requirements.length !== 1 ? 's' : ''}. Merge new ones or replace existing list?
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <button type="button" className="btn btn-secondary min-h-[44px]" onClick={() => doImport('merge')}>
                        Merge (add new, skip duplicates)
                      </button>
                      <button type="button" className="btn min-h-[44px] bg-red-600 text-white border-0" onClick={() => doImport('replace')}>
                        Replace existing list
                      </button>
                      <button type="button" className="btn btn-ghost min-h-[44px]" onClick={() => setImportConfirm(null)}>
                        Cancel
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {errors.requirements && (
              <div className="p-3 bg-red-50 border border-red-200 rounded-lg mb-4 text-xs font-bold text-red-700 flex items-center gap-2">
                <AlertCircle size={13} /> {errors.requirements}
              </div>
            )}

            {/* Add Requirement Form */}
            <div className="p-3.5 sm:p-4 bg-slate-50 rounded-xl border border-slate-200 mb-5">
              <div className="text-xs font-bold text-slate-600 uppercase tracking-wider mb-3">
                Add Requirement
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="form-group mb-0 sm:col-span-2">
                  <label className="form-label">Skill / Requirement Name <span className="required">*</span></label>
                  <input
                    className={`form-input min-h-[44px] w-full${errors.reqName ? ' error' : ''}`}
                    value={newReq.name}
                    onChange={(e) => { setNewReq((r) => ({ ...r, name: e.target.value })); setErrors((p) => ({ ...p, reqName: '' })); }}
                    placeholder="e.g. Node.js APIs, SQL Optimization, Stakeholder Communication"
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleAddRequirement(); } }}
                  />
                  <FieldError msg={errors.reqName} />
                </div>

                <div className="form-group mb-0">
                  <label className="form-label">Required or Preferred</label>
                  <select className="form-select min-h-[44px] w-full" value={newReq.type} onChange={(e) => setNewReq((r) => ({ ...r, type: e.target.value as Requirement['type'] }))}>
                    <option value="Required">Required (must have)</option>
                    <option value="Preferred">Preferred (nice to have)</option>
                  </select>
                </div>

                <div className="form-group mb-0">
                  <label className="form-label">Expected Proficiency</label>
                  <select className="form-select min-h-[44px] w-full" value={newReq.proficiency} onChange={(e) => setNewReq((r) => ({ ...r, proficiency: e.target.value as Requirement['proficiency'] }))}>
                    <option>Basic</option>
                    <option>Intermediate</option>
                    <option>Advanced</option>
                    <option>Expert</option>
                  </select>
                </div>

                <div className="form-group mb-0 sm:col-span-2">
                  <label className="form-label">Evaluation Method</label>
                  <select className="form-select min-h-[44px] w-full" value={newReq.method} onChange={(e) => setNewReq((r) => ({ ...r, method: e.target.value as Requirement['method'] }))}>
                    {METHOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </select>
                </div>

                <div className="form-group mb-0 sm:col-span-2">
                  <label className="form-label">Short Description <span className="font-normal text-slate-500">(optional)</span></label>
                  <input
                    className="form-input min-h-[44px] w-full"
                    value={newReq.description}
                    onChange={(e) => setNewReq((r) => ({ ...r, description: e.target.value }))}
                    placeholder="e.g. REST design, error handling, and production debugging"
                  />
                </div>
              </div>

              <button
                type="button"
                className="btn btn-secondary min-h-[44px] w-full sm:w-auto mt-3 inline-flex items-center justify-center gap-1.5"
                onClick={handleAddRequirement}
                disabled={reqSaveStatus === 'saving'}
              >
                <Plus size={14} /> Add Requirement
              </button>
            </div>

            {/* Editable Requirement Cards */}
            <div>
              <div className="flex items-center justify-between mb-2.5 flex-wrap gap-1">
                <span className="text-sm font-bold text-slate-900">
                  Vacancy Requirements ({requirements.length})
                </span>
                {requirements.length > 0 && (
                  <span className="text-xs text-slate-500">
                    {requirements.filter((r) => r.type === 'Required').length} required Â· {requirements.filter((r) => r.type === 'Preferred').length} preferred
                  </span>
                )}
              </div>

              {requirements.length === 0 ? (
                <div className="p-6 text-center text-slate-500 text-xs border-2 border-dashed border-slate-200 rounded-xl">
                  <Target size={22} className="mx-auto mb-2 text-slate-300" />
                  No requirements added yet. Add one above or import from a saved template.
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {requirements.map((r) => (
                    <div
                      key={r.id}
                      className={`p-3.5 rounded-xl border ${
                        r.type === 'Required' ? 'border-amber-200 bg-amber-50/40' : 'border-slate-200 bg-white'
                      }`}
                    >
                      {editingReqId === r.id && editDraft ? (
                        <div className="space-y-2.5">
                          <input
                            className="form-input min-h-[44px] w-full"
                            value={editDraft.name}
                            onChange={(e) => setEditDraft((d) => d ? { ...d, name: e.target.value } : d)}
                          />
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            <select className="form-select min-h-[44px] w-full" value={editDraft.type} onChange={(e) => setEditDraft((d) => d ? { ...d, type: e.target.value as Requirement['type'] } : d)}>
                              <option value="Required">Required</option>
                              <option value="Preferred">Preferred</option>
                            </select>
                            <select className="form-select min-h-[44px] w-full" value={editDraft.proficiency} onChange={(e) => setEditDraft((d) => d ? { ...d, proficiency: e.target.value as Requirement['proficiency'] } : d)}>
                              <option>Basic</option>
                              <option>Intermediate</option>
                              <option>Advanced</option>
                              <option>Expert</option>
                            </select>
                            <select className="form-select min-h-[44px] w-full" value={editDraft.method} onChange={(e) => setEditDraft((d) => d ? { ...d, method: e.target.value as Requirement['method'] } : d)}>
                              {METHOD_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                            </select>
                          </div>
                          <input
                            className="form-input min-h-[44px] w-full"
                            value={editDraft.description}
                            onChange={(e) => setEditDraft((d) => d ? { ...d, description: e.target.value } : d)}
                            placeholder="Short description (optional)"
                          />
                          <div className="flex gap-2">
                            <button type="button" className="btn btn-gold btn-sm min-h-[40px]" onClick={() => handleSaveEditReq(r.id)}>
                              Save
                            </button>
                            <button type="button" className="btn btn-secondary btn-sm min-h-[40px]" onClick={() => { setEditingReqId(null); setEditDraft(null); }}>
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                r.type === 'Required' ? 'bg-amber-100 text-amber-800' : 'bg-slate-100 text-slate-600'
                              }`}>
                                {r.type}
                              </span>
                              <span className="font-bold text-sm text-slate-900 break-words">{r.name}</span>
                            </div>
                            <div className="text-xs text-slate-500 mt-1">
                              {r.proficiency} Â· {METHOD_OPTIONS.find((m) => m.value === r.method)?.label || r.method}
                            </div>
                            {r.description && <div className="text-xs text-slate-600 mt-1">{r.description}</div>}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => handleStartEditReq(r)}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-500 hover:text-slate-900 rounded-lg"
                              title="Edit requirement"
                            >
                              <Edit3 size={15} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleRemoveRequirement(r.id)}
                              className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center text-slate-400 hover:text-red-600 rounded-lg"
                              title="Remove requirement"
                            >
                              <Trash2 size={15} />
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-between gap-2.5">
            <button type="button" className="btn btn-secondary min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5" onClick={handleBack}>
              <ArrowLeft size={15} /> Back
            </button>
            <button
              type="button"
              className="btn btn-gold min-h-[44px] w-full sm:w-auto sm:min-w-[170px] inline-flex items-center justify-center gap-1.5"
              onClick={handleStep2Next}
              disabled={reqSaveStatus === 'saving'}
            >
              {reqSaveStatus === 'saving' ? <><Loader2 size={15} className="animate-spin" /> Saving...</> : <>Save &amp; Continue <ArrowRight size={15} /></>}
            </button>
          </div>
        </div>
      )}

      {/* â”€â”€â”€ STEP 3: Application Settings â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {step === 3 && (
        <div className="flex flex-col gap-4">
          <div className="card p-4 sm:p-6">
            <div className="card-header mb-4">
              <div>
                <h2 className="card-title flex items-center gap-2">
                  <UsersIcon size={18} className="text-amber-600" />
                  Application Settings
                </h2>
                <p className="card-subtitle">Set applicant preferences. Candidates are never blocked by training or pre-application tasks.</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="form-group mb-0">
                <label className="form-label">Candidate Type</label>
                <select className="form-select min-h-[44px] w-full" value={appSettings.candidateType} onChange={(e) => setAppSettings((s) => ({ ...s, candidateType: e.target.value }))}>
                  <option value="All">All candidates</option>
                  <option value="Student">Students / Freshers</option>
                  <option value="Experienced">Experienced professionals</option>
                </select>
              </div>

              <div className="form-group mb-0">
                <label className="form-label">Max Applications per Candidate</label>
                <select className="form-select min-h-[44px] w-full" value={appSettings.maxApplications} onChange={(e) => setAppSettings((s) => ({ ...s, maxApplications: Number(e.target.value) }))}>
                  {[1, 2, 3].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>

              <div className="form-group mb-0 sm:col-span-2">
                <label className="form-label">Allowed Degrees / Disciplines <span className="font-normal text-slate-500">(optional)</span></label>
                <input
                  className="form-input min-h-[44px] w-full"
                  value={appSettings.allowedDegrees}
                  onChange={(e) => setAppSettings((s) => ({ ...s, allowedDegrees: e.target.value }))}
                  placeholder="e.g. B.E. / B.Tech / MCA / Any relevant equivalent"
                />
              </div>

              <div className="form-group mb-0">
                <label className="form-label">Allowed Departments <span className="font-normal text-slate-500">(optional)</span></label>
                <input
                  className="form-input min-h-[44px] w-full"
                  value={appSettings.allowedDepartments}
                  onChange={(e) => setAppSettings((s) => ({ ...s, allowedDepartments: e.target.value }))}
                  placeholder="e.g. CSE, IT, ECE"
                />
              </div>

              <div className="form-group mb-0">
                <label className="form-label">Graduation Years <span className="font-normal text-slate-500">(optional)</span></label>
                <input
                  className="form-input min-h-[44px] w-full"
                  value={appSettings.graduationYear}
                  onChange={(e) => setAppSettings((s) => ({ ...s, graduationYear: e.target.value }))}
                  placeholder="e.g. 2024, 2025 or leave blank"
                />
              </div>

              <div className="form-group mb-0">
                <label className="form-label">Minimum CGPA <span className="font-normal text-slate-500">(optional)</span></label>
                <input
                  className={`form-input min-h-[44px] w-full${errors.minCgpa ? ' error' : ''}`}
                  value={appSettings.minCgpa}
                  onChange={(e) => { setAppSettings((s) => ({ ...s, minCgpa: e.target.value })); setErrors((p) => ({ ...p, minCgpa: '' })); }}
                  placeholder="e.g. 7.0 (leave blank for none)"
                />
                <FieldError msg={errors.minCgpa} />
              </div>

              <div className="form-group mb-0 sm:col-span-2">
                <label className="flex items-center gap-3 cursor-pointer text-sm font-semibold text-slate-800 min-h-[44px]">
                  <input
                    type="checkbox"
                    checked={appSettings.allowMessaging}
                    onChange={(e) => setAppSettings((s) => ({ ...s, allowMessaging: e.target.checked }))}
                    className="w-5 h-5 accent-amber-600"
                  />
                  Allow candidates to message your recruiting team
                </label>
              </div>

              <div className="form-group mb-0 sm:col-span-2">
                <label className="form-label">
                  Minimum Proof Coverage % <span className="font-normal text-slate-500">(optional â€” unset by default)</span>
                </label>
                <input
                  className={`form-input min-h-[44px] w-full sm:max-w-[300px]${errors.minCoverage ? ' error' : ''}`}
                  value={appSettings.minCoverage}
                  onChange={(e) => { setAppSettings((s) => ({ ...s, minCoverage: e.target.value })); setErrors((p) => ({ ...p, minCoverage: '' })); }}
                  placeholder="Leave blank (recommended)"
                />
                <FieldError msg={errors.minCoverage} />
                <div className="form-hint flex items-start gap-1.5 mt-1.5">
                  <Info size={13} className="shrink-0 mt-0.5 text-slate-500" />
                  <span>
                    Optional readiness guideline for shortlist visibility only. It does <strong>not</strong> block candidates from applying.
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-between gap-2.5">
            <button type="button" className="btn btn-secondary min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5" onClick={handleBack}>
              <ArrowLeft size={15} /> Back
            </button>
            <button type="button" className="btn btn-gold min-h-[44px] w-full sm:w-auto sm:min-w-[170px] inline-flex items-center justify-center gap-1.5" onClick={handleStep3Next} disabled={saving}>
              {saving ? <><Loader2 size={15} className="animate-spin" /> Saving...</> : <>Review &amp; Submit <ArrowRight size={15} /></>}
            </button>
          </div>
        </div>
      )}

      {/* â”€â”€â”€ STEP 4: Review & Submit â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {step === 4 && (
        <div className="flex flex-col gap-4">
          <div className="card p-4 sm:p-6">
            <div className="card-header mb-4">
              <div>
                <h2 className="card-title flex items-center gap-2">
                  <Shield size={18} className="text-amber-600" />
                  Review &amp; Submit
                </h2>
                <p className="card-subtitle">Verify details and preview how candidates will see this vacancy.</p>
              </div>
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 mb-3.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-1.5">Job Summary</div>
              <div className="text-base font-extrabold text-slate-900 mb-2">{job.title}</div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {[
                  job.workMode,
                  job.location,
                  EMP_OPTIONS.find((o) => o.value === job.employmentType)?.label,
                  EXP_OPTIONS.find((o) => o.value === job.experienceLevel)?.label,
                  `${job.openings} opening${Number(job.openings) !== 1 ? 's' : ''}`,
                  job.salaryRange,
                ].filter(Boolean).map((item, i) => (
                  <span key={i} className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700">
                    {item}
                  </span>
                ))}
              </div>
              {job.deadline && <div className="text-xs text-slate-500">Application deadline: {job.deadline}</div>}
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 mb-3.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">
                Requirements Summary ({requirements.length})
              </div>
              {requirements.length === 0 ? (
                <div className="text-red-600 text-xs font-bold">No requirements added. Return to Step 2.</div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  {requirements.map((r) => (
                    <div key={r.id} className="flex items-center gap-2 text-xs flex-wrap">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        r.type === 'Required' ? 'bg-amber-100 text-amber-800' : 'bg-slate-200 text-slate-700'
                      }`}>{r.type}</span>
                      <span className="font-semibold text-slate-900">{r.name}</span>
                      <span className="text-slate-500">Â· {r.proficiency}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 bg-slate-50 rounded-xl border border-slate-200 mb-3.5">
              <div className="text-[11px] font-bold text-slate-500 uppercase tracking-wider mb-2">Application Settings</div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  `Candidates: ${appSettings.candidateType}`,
                  appSettings.allowedDegrees && `Degrees: ${appSettings.allowedDegrees}`,
                  appSettings.allowedDepartments && `Departments: ${appSettings.allowedDepartments}`,
                  appSettings.graduationYear && `Graduation: ${appSettings.graduationYear}`,
                  appSettings.minCgpa && `Min CGPA: ${appSettings.minCgpa}`,
                  `Max applications: ${appSettings.maxApplications}`,
                  appSettings.allowMessaging ? 'Messaging: allowed' : 'Messaging: off',
                  appSettings.minCoverage ? `Readiness guideline: ${appSettings.minCoverage}%` : null,
                ].filter(Boolean).map((item, i) => (
                  <span key={i} className="px-2.5 py-0.5 rounded-full bg-white border border-slate-200 text-xs font-semibold text-slate-700">
                    {item}
                  </span>
                ))}
              </div>
            </div>

            {/* Candidate-facing preview */}
            <div className="p-4 bg-amber-50/40 rounded-xl border border-amber-200 mb-4">
              <div className="text-[11px] font-bold text-amber-800 uppercase tracking-wider mb-2">Candidate-Facing Preview</div>
              <div className="bg-white rounded-lg border border-slate-200 p-3.5 space-y-2">
                <div className="font-extrabold text-sm text-slate-900">{job.title}</div>
                <div className="text-xs text-slate-600">{job.workMode} Â· {job.location} {job.salaryRange ? `Â· ${job.salaryRange}` : ''}</div>
                {job.description && <p className="text-xs text-slate-700 line-clamp-3">{job.description}</p>}
                <div className="text-xs text-slate-600">
                  <strong>{requirements.length} skill requirement{requirements.length !== 1 ? 's' : ''}:</strong>{' '}
                  {requirements.slice(0, 5).map((r) => r.name).join(', ')}
                  {requirements.length > 5 ? ` +${requirements.length - 5} more` : ''}
                </div>
                <div className="pt-1">
                  <span className="inline-flex items-center px-3 py-1 rounded-lg bg-amber-600 text-white text-xs font-bold">
                    Apply to Vacancy
                  </span>
                </div>
              </div>
            </div>

            <div className="p-3 bg-blue-50 border border-blue-200 rounded-lg text-xs text-blue-900">
              <strong>Next step:</strong> After you submit, a GenuAI admin reviews and publishes the vacancy so candidates can apply.
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row justify-between gap-2.5">
            <button type="button" className="btn btn-secondary min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5" onClick={handleBack}>
              <ArrowLeft size={15} /> Back
            </button>
            <div className="flex flex-col sm:flex-row gap-2.5 w-full sm:w-auto">
              <button type="button" className="btn btn-secondary min-h-[44px] w-full sm:w-auto" onClick={handleSaveDraftOnly}>
                Save as Draft
              </button>
              <button
                type="button"
                className="btn btn-gold min-h-[44px] w-full sm:w-auto sm:min-w-[180px] inline-flex items-center justify-center gap-1.5"
                onClick={handleSubmitForApproval}
                disabled={submitting || requirements.length === 0}
              >
                {submitting ? <><Loader2 size={15} className="animate-spin" /> Submitting...</> : <>Submit for Approval <ArrowRight size={15} /></>}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* â”€â”€â”€ STEP 5: Confirmation â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ */}
      {step === 5 && (
        <div className="card text-center py-10 px-5 sm:px-8">
          <div className="w-14 h-14 rounded-full bg-emerald-50 flex items-center justify-center mx-auto mb-4">
            <CheckCircle2 size={30} className="text-emerald-600" />
          </div>
          <h2 className="text-xl font-extrabold text-slate-900 mb-2">Vacancy Submitted!</h2>
          <div className="mb-3 flex justify-center">
            <span className="px-3.5 py-1 rounded-full bg-blue-50 text-blue-700 border border-blue-200 text-xs font-bold">
              Pending Admin Review
            </span>
          </div>
          <p className="text-sm text-slate-600 max-w-md mx-auto mb-7 leading-relaxed">
            Your vacancy <strong>{job.title}</strong> with {requirements.length} requirement{requirements.length !== 1 ? 's' : ''} has been submitted.
            Once an admin approves it, you can publish it and share the application link with candidates.
          </p>
          <div className="flex flex-col sm:flex-row gap-2.5 justify-center">
            {vacancyId && (
              <Link href={`/company/vacancies/${vacancyId}`} className="btn btn-gold min-h-[44px] inline-flex items-center justify-center gap-1.5">
                <Briefcase size={15} /> View Vacancy
              </Link>
            )}
            <button
              type="button"
              onClick={() => { window.location.href = '/company/vacancies/builder'; }}
              className="btn btn-secondary min-h-[44px] inline-flex items-center justify-center gap-1.5"
            >
              <Plus size={15} /> Create Another
            </button>
            <Link href="/company/vacancies" className="btn btn-secondary min-h-[44px] inline-flex items-center justify-center">
              All Vacancies
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}

export default function VacancyBuilderPage() {
  return (
    <Suspense fallback={<div className="text-center py-12 text-xs text-slate-500">Loading vacancy wizard...</div>}>
      <VacancyBuilderContent />
    </Suspense>
  );
}
