'use strict';

/**
 * Pure builder for GenuAI's Evidence-Driven Structured Interview Brief.
 *
 * Integrity invariants:
 * - Keeps Assessment Score, Evidence Coverage, and Hiring Decisions strictly distinct.
 * - Never emits an automated hire or reject recommendation.
 * - Respects blind screening (caller supplies candidateDisplayName after redactRow).
 */

const SPREAD_THRESHOLD = 25;

function clampMinutes(n) {
  const num = Number(n);
  if (!Number.isFinite(num) || num < 15 || num > 240) return 60;
  return Math.round(num);
}

function classifyEvidenceForRequirement(req, evidenceList) {
  const matches = evidenceList.filter((e) => e.requirement_id === req.id);
  const approved = matches.find((e) => ['APPROVED', 'ACCEPTED'].includes(String(e.review_status || '').toUpperCase()));
  if (approved) return { bucket: 'verified', evidence: approved };

  const supporting = matches.find((e) => String(e.status || '') === 'Supporting');
  if (supporting) return { bucket: 'verified', evidence: supporting };

  const pending = matches.find((e) => !['REJECTED', 'WITHDRAWN'].includes(String(e.review_status || '').toUpperCase()) && e.external_url);
  if (pending) return { bucket: 'probe', evidence: pending };

  const limited = matches.find((e) => ['Limited', 'Pending'].includes(String(e.status || '')));
  if (limited) return { bucket: 'probe', evidence: limited };

  return { bucket: 'gap', evidence: null };
}

function buildTimebox(totalMinutes, { verifiedCount, probeCount, gapCount }) {
  const safeTotal = clampMinutes(totalMinutes);
  const intro = Math.max(5, Math.round(safeTotal * 0.1));
  const qa = Math.max(5, Math.round(safeTotal * 0.12));
  const core = Math.max(10, safeTotal - intro - qa);

  const vWeight = verifiedCount > 0 ? 1 : 0;
  const pWeight = probeCount > 0 ? 2 : 0;
  const gWeight = gapCount > 0 ? 1.5 : 0;
  const totalWeight = vWeight + pWeight + gWeight || 1;

  let verifiedMins = Math.round((core * vWeight) / totalWeight);
  let probeMins = Math.round((core * pWeight) / totalWeight);
  let gapMins = core - verifiedMins - probeMins;
  if (gapMins < 0) {
    gapMins = 0;
    probeMins = core - verifiedMins;
  }

  return [
    { segment: 'Opening & role context', minutes: intro },
    ...(verifiedMins > 0 ? [{ segment: 'Depth check on verified skills', minutes: verifiedMins }] : []),
    ...(probeMins > 0 ? [{ segment: 'Verify unconfirmed claims & work samples', minutes: probeMins }] : []),
    ...(gapMins > 0 ? [{ segment: 'Ramp-up & gap exploration', minutes: gapMins }] : []),
    { segment: 'Candidate questions & next steps', minutes: qa },
  ];
}

function analyzeScorecardCalibration(scorecards = []) {
  const valid = scorecards
    .filter((s) => Number.isFinite(Number(s.overall)))
    .map((s) => ({
      overall: Number(s.overall),
      recommendation: s.recommendation || 'UNSURE',
      submittedAt: s.submitted_at || null,
    }));

  if (valid.length === 0) {
    return { submittedCount: 0, averageScore: null, spread: null, needsCalibration: false, summary: 'No scorecards submitted yet.' };
  }

  const values = valid.map((v) => v.overall);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const avg = Math.round(values.reduce((acc, v) => acc + v, 0) / values.length);
  const spread = max - min;
  const needsCalibration = valid.length >= 2 && spread >= SPREAD_THRESHOLD;

  return {
    submittedCount: valid.length,
    averageScore: avg,
    spread,
    needsCalibration,
    summary: needsCalibration
      ? `Interviewer scores differ by ${spread} points (${min}–${max}). Hold a short calibration debrief before making a final decision.`
      : valid.length === 1
        ? 'One scorecard recorded so far. Add another independent reviewer score if this is a panel interview.'
        : `Scores are closely aligned (spread: ${spread} points across ${valid.length} reviewers).`,
  };
}

function buildInterviewPrepPacket({
  interview = {},
  candidateDisplayName = 'Candidate',
  identityRevealed = false,
  vacancyTitle = 'Role',
  requirements = [],
  evidence = [],
  assessmentScore = null,
  scorecards = [],
}) {
  // Never process PRIVATE or WITHDRAWN evidence
  const safeEvidence = evidence.filter(
    (e) =>
      String(e.visibility || 'SHARED').toUpperCase() !== 'PRIVATE' &&
      String(e.review_status || '').toUpperCase() !== 'WITHDRAWN'
  );

  const verifiedStrengths = [];
  const claimsToProbe = [];
  const skillGaps = [];
  const verificationPrompts = [];

  for (const req of requirements) {
    const { bucket, evidence: matched } = classifyEvidenceForRequirement(req, safeEvidence);
    const baseItem = {
      requirementId: req.id,
      name: req.name,
      category: req.category || 'Technical',
      reqType: req.req_type || 'Required',
      priority: req.priority || 'Medium',
    };

    if (bucket === 'verified') {
      verifiedStrengths.push({
        ...baseItem,
        evidenceTitle: matched?.title || null,
        prompt: `Ask the candidate to walk through one hard trade-off they made demonstrating ${req.name}.`,
      });
    } else if (bucket === 'probe') {
      const evType = String(matched?.evidence_type || '').toUpperCase();
      claimsToProbe.push({
        ...baseItem,
        evidenceTitle: matched?.title || null,
        evidenceStatus: matched?.review_status || matched?.status || 'PENDING',
        prompt: `Ask the candidate to explain their direct contribution and debugging process for ${req.name}.`,
      });
      if (evType === 'SELF_CLAIM' || evType === 'RESUME_MENTION') {
        verificationPrompts.push({
          code: 'SELF_CLAIM_DEPTH_CHECK',
          skill: req.name,
          note: 'Currently supported only by a self-claim or resume mention. Ask for a concrete example or walkthrough.',
        });
      }
    } else {
      skillGaps.push({
        ...baseItem,
        prompt: `No shared evidence yet for ${req.name}. Ask about adjacent experience and how they would ramp up in the first 30 days.`,
      });
    }
  }

  const timebox = buildTimebox(interview.duration_mins || 60, {
    verifiedCount: verifiedStrengths.length,
    probeCount: claimsToProbe.length,
    gapCount: skillGaps.length,
  });

  const calibration = analyzeScorecardCalibration(scorecards);

  return {
    interviewId: interview.id || null,
    vacancyTitle,
    candidateDisplayName,
    identityRevealed: Boolean(identityRevealed),
    scheduledAt: interview.scheduled_at || null,
    durationMins: clampMinutes(interview.duration_mins || 60),
    status: interview.status || 'Scheduled',
    separationNotice: 'Assessment score, shared evidence, and interview scorecards are shown separately and do not trigger an automatic hiring decision.',
    assessmentSnapshot: assessmentScore !== null && assessmentScore !== undefined
      ? { overallScore: Number(assessmentScore), label: 'Official Assessment Score (separate from evidence ownership)' }
      : null,
    verifiedStrengths,
    claimsToProbe,
    skillGaps,
    verificationPrompts,
    timebox,
    calibration,
  };
}

module.exports = {
  SPREAD_THRESHOLD,
  buildInterviewPrepPacket,
  analyzeScorecardCalibration,
  buildTimebox,
};
