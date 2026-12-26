export interface AssessmentPerformance {
  status: 'ASSESSED' | 'NOT_ASSESSED' | string;
  passed: boolean;
  score: number | null;
  rawScore?: number | null;
  maxScore: number | null;
  attemptId: string | null;
  date: string | null;
  gradingStatus?: string | null;
  details?: string | null;
}

export interface ProjectOwnership {
  status: 'VERIFIED' | 'REJECTED' | 'PENDING_REVIEW' | 'NOT_VERIFIED' | string;
  evidenceId?: string | null;
  evidenceType?: string | null;
  evidenceCount?: number;
  acceptedEvidence?: VerificationEvidenceItem | null;
  verificationMethod?: string | null;
  verifiedAt?: string | null;
  reviewer?: string | null;
}

export interface VerificationAppeal {
  id: string;
  evidenceId: string;
  reason: string;
  supportingUrl?: string | null;
  status: 'OPEN' | 'UNDER_REVIEW' | 'UPHELD' | 'REVERSED' | string;
  resolutionNote?: string | null;
  resolvedAt?: string | null;
  createdAt?: string | null;
}

export interface IntegritySignal {
  code: string;
  severity: 'INFO' | 'REVIEW' | string;
  message: string;
}

export interface VerificationEvidenceItem {
  id: string;
  title: string;
  evidenceType: string;
  proofDimension: 'ASSESSMENT_PERFORMANCE' | 'PROJECT_OWNERSHIP' | 'REVIEWER_VERIFICATION' | string;
  visibility: 'PRIVATE' | 'SHARED' | string;
  reviewStatus: string;
  externalUrl?: string | null;
  fileUrl?: string | null;
  description?: string | null;
  verificationMethod?: string | null;
  reviewerNote?: string | null;
  reviewerName?: string | null;
  reviewedBy?: string | null;
  reviewedAt?: string | null;
  submittedAt?: string | null;
  integritySignals?: IntegritySignal[];
  targetId?: string | null;
  requirementId?: string | null;
  appeals?: VerificationAppeal[];
}

export interface CandidateSkillProfileItem {
  skillKey: string;
  skillName: string;
  category: string;
  claimIds: string[];
  source: string;
  claimSources: string[];
  confirmedByCandidate: boolean;
  verificationStatus: 'VERIFIED' | 'ASSESSED' | 'CLAIMED' | 'REJECTED' | 'NOT_ASSESSED' | string;
  assessmentScore: number | null;
  assessmentPerformance: AssessmentPerformance;
  projectOwnership: ProjectOwnership;
  supportingEvidence: VerificationEvidenceItem[];
  verificationMethod?: string | null;
  verificationDate?: string | null;
  reviewer?: string | null;
  rejectionReason?: string | null;
  openAppeals: VerificationAppeal[];
  needsVerification: boolean;
  canResubmit: boolean;
  canAppeal: boolean;
  latestRejectedEvidenceId?: string | null;
  nextAction: string;
}

export interface CandidateSkillProfileSummary {
  total: number;
  claimed: number;
  assessed: number;
  verified: number;
  rejected: number;
  notAssessed: number;
}

export interface SkillProofItem {
  requirementId?: string;
  requirement_id?: string;
  skillName?: string;
  skill_name?: string;
  importance?: string;
  proofLevel?: 'verified' | 'assessed' | 'claimed' | 'rejected' | 'not_assessed' | 'not_a_skill' | 'needs_mapping' | string;
  proof_level?: string;
  status?: 'meets' | 'partial' | 'trainable' | 'rejected' | 'missing' | 'not_a_skill' | 'needs_mapping' | string;
  trainable?: boolean;
  reason?: string;
  score?: number | null;
  maxScore?: number | null;
  evidenceId?: string | null;
  assessmentResultId?: string | null;
  assessmentAttemptId?: string | null;
  assessmentPerformance?: AssessmentPerformance;
  projectOwnership?: ProjectOwnership;
  verificationMethod?: string | null;
  verifiedAt?: string | null;
  verifiedBy?: string | null;
  rejectionReason?: string | null;
}

export function findSkillProofForRequirement(
  proofs: SkillProofItem[],
  requirement: { id?: string; name?: string }
): SkillProofItem | undefined {
  const requirementId = String(requirement.id || '');
  const skillName = String(requirement.name || '').trim().toLowerCase();
  return proofs.find((proof) => {
    const proofRequirementId = String(proof.requirementId || proof.requirement_id || '');
    const proofSkillName = String(proof.skillName || proof.skill_name || '').trim().toLowerCase();
    return (requirementId && proofRequirementId === requirementId) || (skillName && proofSkillName === skillName);
  });
}

export function getProofNextAction(proof?: SkillProofItem) {
  const level = String(proof?.proofLevel || proof?.proof_level || 'not_assessed').toLowerCase();
  const status = String(proof?.status || '').toLowerCase();
  if (level === 'verified') return 'Proof verified';
  if (level === 'rejected' || status === 'rejected') return 'Review rejection reason, resubmit updated evidence, or appeal';
  if (level === 'assessed' && status === 'meets') return 'Assessment passed — submit project evidence to verify ownership separately';
  if (level === 'assessed') return 'Review assessment and add supporting evidence';
  if (level === 'claimed') return 'Submit evidence or complete a practical assessment';
  if (status === 'trainable' || proof?.trainable) return 'Build adjacent proof, then submit evidence';
  return 'Confirm your skill claim and submit evidence';
}

export function isSafeDisplayUrl(raw?: string | null): boolean {
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

export function formatLabel(value?: string | null): string {
  if (!value) return '—';
  return String(value)
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}
