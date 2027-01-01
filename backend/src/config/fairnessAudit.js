'use strict';

/**
 * Pure hiring-process integrity analyzer for GenuAI.
 *
 * Measures human process consistency across a company's pipeline without scoring
 * candidates or auto-making hiring decisions.
 */

const HIGH_COVERAGE_PCT = 70;
const SCORECARD_SPREAD_THRESHOLD = 25;

function pct(part, total) {
  if (!total || total <= 0) return null;
  return Math.round((part / total) * 100);
}

function analyzeDecisionIntegrity({
  decisions = [],
  interviews = [],
  scorecardGroups = [],
}) {
  const alerts = [];

  // 1. High-evidence rejections recorded without explanation note
  const rejections = decisions.filter((d) => String(d.decision || '').toUpperCase() === 'REJECTED');
  const documentedRejections = rejections.filter((d) => {
    const hasNote = Boolean(String(d.notes || '').trim());
    const hasReasons = Array.isArray(d.rejectionReasons) && d.rejectionReasons.length > 0;
    return hasNote || hasReasons;
  });

  for (const d of rejections) {
    const hasExplanation = Boolean(String(d.notes || '').trim()) || (Array.isArray(d.rejectionReasons) && d.rejectionReasons.length > 0);
    const cov = Number(d.coveragePct);
    if (!hasExplanation && Number.isFinite(cov) && cov >= HIGH_COVERAGE_PCT) {
      alerts.push({
        type: 'HIGH_EVIDENCE_REJECTION_NO_NOTE',
        severity: 'review',
        candidateLabel: d.candidateLabel || 'Candidate',
        vacancyTitle: d.vacancyTitle || 'Role',
        message: `Rejected with ${Math.round(cov)}% requirement coverage and no recorded note or structured reason.`,
      });
    }
  }

  // 2. Decisions recorded while shared evidence remains unreviewed
  let decisionsWithPendingEvidence = 0;
  for (const d of decisions) {
    const status = String(d.decision || '').toUpperCase();
    if (!['REJECTED', 'OFFERED', 'HIRED', 'SHORTLISTED'].includes(status)) continue;
    const unreviewed = Number(d.unreviewedSharedEvidenceCount || 0);
    if (unreviewed > 0) {
      decisionsWithPendingEvidence += 1;
      alerts.push({
        type: 'DECISION_WITH_UNREVIEWED_EVIDENCE',
        severity: 'info',
        candidateLabel: d.candidateLabel || 'Candidate',
        vacancyTitle: d.vacancyTitle || 'Role',
        message: `${status.replace(/_/g, ' ')} recorded while ${unreviewed} shared evidence item(s) still await review.`,
      });
    }
  }

  // 3. Interview scorecard divergence across multiple reviewers
  let divergentInterviews = 0;
  for (const g of scorecardGroups) {
    const scores = Array.isArray(g.scores) ? g.scores.map(Number).filter(Number.isFinite) : [];
    if (scores.length < 2) continue;
    const min = Math.min(...scores);
    const max = Math.max(...scores);
    const spread = max - min;
    if (spread >= SCORECARD_SPREAD_THRESHOLD) {
      divergentInterviews += 1;
      alerts.push({
        type: 'INTERVIEWER_SCORECARD_DIVERGENCE',
        severity: 'review',
        candidateLabel: g.candidateLabel || 'Candidate',
        vacancyTitle: g.vacancyTitle || 'Role',
        message: `Interviewer scorecard spread is ${spread} points (${min}–${max}). Consider a quick calibration sync.`,
      });
    }
  }

  // 4. Completed interviews missing scorecards
  const completedInterviews = interviews.filter((i) => String(i.status || '') === 'Completed');
  const interviewsWithScorecards = completedInterviews.filter((i) => Number(i.scorecardCount || 0) > 0);

  return {
    summary: {
      totalDecisions: decisions.length,
      structuredFeedbackRatePct: pct(documentedRejections.length, rejections.length),
      scorecardCompletionRatePct: pct(interviewsWithScorecards.length, completedInterviews.length),
      decisionsWithUnreviewedEvidence: decisionsWithPendingEvidence,
      divergentInterviews,
      totalAlerts: alerts.length,
    },
    thresholds: {
      highCoveragePct: HIGH_COVERAGE_PCT,
      scorecardSpreadPoints: SCORECARD_SPREAD_THRESHOLD,
    },
    alerts: alerts.slice(0, 30),
    note: 'Process integrity signals highlight review gaps to help teams stay fair and consistent. They never score candidates or automate decisions.',
  };
}

module.exports = {
  HIGH_COVERAGE_PCT,
  SCORECARD_SPREAD_THRESHOLD,
  analyzeDecisionIntegrity,
};
