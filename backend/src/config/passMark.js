// Single source of truth for pass marks.
// Used by grading (candidatePortal) and proof levels (skillProofService).
// Change the value here only.

const DEFAULT_PASS_MARK = 70; // percent

// Returns the pass mark for a requirement.
// Uses the requirement's own pass_mark when set, otherwise the default.
function getPassMark(requirement) {
  const v = Number(requirement && requirement.pass_mark);
  return Number.isFinite(v) && v > 0 && v <= 100 ? v : DEFAULT_PASS_MARK;
}

// Ratio form (0–1) used by proof-level logic.
function getPassRatio(requirement) {
  return getPassMark(requirement) / 100;
}

module.exports = { DEFAULT_PASS_MARK, getPassMark, getPassRatio };
