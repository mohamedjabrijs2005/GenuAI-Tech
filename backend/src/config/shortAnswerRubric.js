// Keyword rubric for short-answer questions.
// A question's rubric is { keywords: [...], minHits: n } stored in question.rubric (JSON).
// Scores full marks only when enough expected keywords appear; otherwise partial or review.

const MIN_CHARS = 10;

function normalize(text) {
  return String(text || '').toLowerCase();
}

// Returns { score: 0..1, needsReview: boolean, hits: n }
function gradeShortAnswer(answer, rubric) {
  const text = normalize(answer).trim();
  if (text.length < MIN_CHARS) return { score: 0, needsReview: false, hits: 0 };

  const keywords = Array.isArray(rubric?.keywords) ? rubric.keywords : [];
  const minHits = Number(rubric?.minHits) > 0 ? Number(rubric.minHits) : 1;

  // No rubric configured: never auto-award. Send to recruiter review.
  if (keywords.length === 0) return { score: 0, needsReview: true, hits: 0 };

  const hits = keywords.filter(k => text.includes(String(k).toLowerCase())).length;

  if (hits >= minHits) return { score: 1, needsReview: false, hits };
  if (hits > 0) return { score: 0.5, needsReview: true, hits };
  return { score: 0, needsReview: false, hits };
}

module.exports = { gradeShortAnswer, MIN_CHARS };
