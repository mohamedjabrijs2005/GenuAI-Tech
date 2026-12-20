# GenuAI Technologies

**Prepare for the role. Prove the skills. See the evidence.**

GenuAI is a proof-first recruitment platform. A company locks the skills a job requires. A candidate proves those skills with evidence. The platform shows the recruiter what is proven, what is missing, and why. The recruiter makes the final decision.

---

## The problem

- **Resumes are claims.** Recruiters spend time checking whether they are true.
- **Candidates repeat tests.** They prepare for generic assessments and retake near-identical tests for every company.
- **Scores are opaque.** AI scores and proctoring flags rarely explain why a person was rated or flagged.

Two gaps follow from this: a **trust gap** (no one can see why a result is what it is) and an **adaptability gap** (every role is different, but platforms use one universal test or one isolated test per company).

---

## The core principle

```
Assessment Score ≠ Evidence ≠ Hiring Decision
```

A test result is one piece of evidence for one requirement. It is not a verdict. There is no AI hire score anywhere in the product, and AI never makes the hiring call.

---

## The architecture

The shared object is **Role Requirements**. Every other part of the platform reads from it.

```
            VERIFIED COMPANY
                   ↓
              ACTIVE ROLE
                   ↓
           ROLE REQUIREMENTS
                   ↓
        ┌──────────┴──────────┐
        ↓                     ↓
     LEARNING             ASSESSMENT
        ↓                     ↓
     PRACTICE              EVIDENCE
        └──────────┬──────────┘
                   ↓
          EVIDENCE COVERAGE
                   ↓
            EVIDENCE GAPS
                   ↓
       RECRUITER INTELLIGENCE
                   ↓
          HUMAN HIRING DECISION
```

**Candidate:** `TARGET → LEARN → PRACTICE → PROVE`

**Company:** `DEFINE → ASSESS → EVIDENCE → REVIEW → HIRE`

---

## How it works

### 1. The company defines the role
- Company → Department → Role → Requirements (4–6 skills, weighted).
- An admin verifies the company and the role.
- The requirement checklist is **locked and versioned**. A change creates a new version. Candidates stay on the version they were evaluated under.

### 2. The candidate targets roles
- A candidate can hold several company + role targets at once.
- A target is **career interest**, not an application. It shapes learning and practice, and it restricts nothing.

### 3. The candidate proves skills
- The candidate claims skills and confirms the list suggested from their resume. Only confirmed skills count as claimed.
- A skill is proven by an assessment (score at or above the requirement's pass mark) or by an artifact (for example a GitHub repository, checked against the GitHub API).
- Each proven skill writes an **evidence row**: skill, source, module version, score or artifact, checklist version, timestamp.
- A skill already proven inside its validity window is reused, not retested.

### 4. The evidence is organised for the recruiter
- **Coverage** = proven required skills ÷ required skills. It is a count, not a score.
- **Gaps** are listed by skill name, never summed into one number.
- Each candidate's ranking uses plain rules: minimum proof met first, then more proven skills, then fewer gaps. The reasoning is shown.

### 5. The recruiter decides
- The recruiter accepts or rejects each evidence item with a reason code.
- The recruiter records the decision with a reason. The decision and the reason go to the audit log.
- The candidate sees per-skill outcomes and a "what to learn next" path.

---

## The proof model

| Level | Meaning |
|---|---|
| **Missing** | No evidence for this skill |
| **Claimed** | The candidate said so; no proof yet |
| **Assessed** | An assessment was passed at the requirement's pass mark |
| **Verified** | An artifact passed machine checks and was accepted by the recruiter |

A skill shows its highest level. All evidence rows stay visible.

**Trainable** is a recruiter flag on a gap, meaning the candidate can close it with learning and practice.

---

## Where AI is used, and where it is not

**AI suggests:**
- Skills from a job description (the company confirms them).
- Summaries of repository facts, with file citations (the recruiter decides).
- Draft assessment questions and interview focus (a human reviews them before use).

**Plain code decides:**
- Locking and versioning
- Proof levels and coverage
- Pass marks
- Permissions
- Accept and reject
- Integrity flags
- The audit log

**Rules for every AI output:** it is schema-validated, labelled "AI-suggested," never stored as verified evidence without a machine check or a human accept, and logged.

The current AI provider is Groq (Llama 3.3-70b). There are no autonomous agents in the MVP.

---

## Trust

- **Verified accounts:** one verified account per email address (case-insensitive). One active resume per account. The same resume file cannot be linked to two accounts (SHA-256 check, flagged for review).
- **Locked checklists:** every candidate for a role is judged against the same locked requirements.
- **Integrity signals are flags, not verdicts.** A signal (for example, face absent, tab switching) is logged, reviewed by a person, and can be appealed. Nothing is auto-rejected on a signal alone.
- **Audit trail:** every human action is logged with who, what, when, and the reason.
- **Consent and retention:** candidates consent at sign-up, and personal data can be deleted on request.

---

## Revenue

Employers pay for:
- Active role subscriptions
- Assessment credits
- Integrity monitoring tiers (for high-stakes rounds)
- Recruiter intelligence and interview workflow
- Enterprise integrations (future)

Candidate core features stay free. The product sells to employers; candidate supply makes that valuable.

---

## Scope

**MVP:** company verification, skill library, minimum proof per skill, evidence submission, machine checks, accept/reject with reasons, coverage and gaps, rule-based ranking, audit log.

**Next:** evidence reuse across roles, assessment question bank, interview scorecard, readiness view, candidate appeals, blind review mode.

**Deferred:** code similarity detection, analytics dashboards, ATS and billing integrations, team permissions beyond two roles, agents.

**Out of scope, permanently:** AI hire score, "best candidate" ranking, automatic rejection, social network, generic learning platform, fake analytics.

---

## Differentiation

Resume analysis, online assessment, proctoring, and skills intelligence all exist in the market, and this project does not claim otherwise.

The **proposed differentiation** is the end-to-end connection: one role-requirement object drives learning, assessment, evidence, coverage and gaps, and recruiter review, with the human keeping the final decision. This is a hypothesis to be validated in a pilot, not an established claim.

---

## Pilot plan

Run one college placement cell and two or three companies. Measure:

1. Recruiter time to shortlist, with and without GenuAI.
2. How closely GenuAI's coverage view matches a recruiter's own judgment.

These two results are the evidence for the proposed differentiation.

---

## Status

Working prototype with a verified database schema, the proof and coverage engines, verified accounts, one-resume-per-account with duplicate blocking, skill confirmation, and vacancy ranking on canonical skill keys. Unit and isolated integration tests are in place (see `backend/README.md`).

Open items: most requirement names are not yet mapped to skill keys, so most vacancies show "not yet mapped"; test rows must be cleaned from the main database before real companies use it; and the logged-in candidate flow needs one end-to-end pass on production before the pilot.

---

**One line:** GenuAI lets a company lock what a role requires, lets a candidate prove it with evidence, and gives the recruiter a clear, explainable view, while the human makes the decision.
