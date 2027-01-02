import os, sys

def patch(path, pairs):
    if not os.path.exists(path):
        print(f"MISSING FILE: {path}")
        return
    s = open(path, encoding="utf-8").read()
    for old, new in pairs:
        n = s.count(old)
        if n == 0:
            print(f"  not found in {path}: {old[:60]!r}")
        else:
            s = s.replace(old, new)
            print(f"  ok ({n}x): {old[:50]!r}")
    open(path, "w", encoding="utf-8").write(s)

# Order matters: longer taglines first, then the generic brand name.
page_pairs = [
    ("Requirement-Centered Recruitment Intelligence · Live", "Requirement-Centered Recruitment · Live"),
    ("Requirement-Centered Recruitment Intelligence", "Requirement-Centered Recruitment"),
    ("Recruitment Intelligence", "AI-Assisted Recruitment"),
    ("Prepare for the role.<br />", "AI-assisted recruitment<br />"),
    ("Show relevant evidence.", "with role-specific evidence."),
    ("Zero automated AI rejections", "No automatic AI rejections"),
    ("Zero Automated AI Disqualification", "No Automated AI Disqualification"),
    ("name: 'Alex M.'", "name: 'Candidate A'"),
    ("name: 'Jordan L.'", "name: 'Candidate B'"),
    ("Evidence Review Queue\n                </div>",
     "Evidence Review Queue\n                </div>\n"
     "                <div style={{ fontSize: 10, color: '#94a3b8', marginBottom: 10, fontStyle: 'italic' }}>\n"
     "                  Illustrative example. Names and IDs are placeholders.\n"
     "                </div>"),
]

layout_pairs = [
    ("GenuAI Technologies — Structured Recruitment Platform",
     "GenuAI Technologies — AI-Assisted Recruitment and Candidate Assessment"),
    ("GenuAI Technologies — Requirement-centered recruitment platform for companies and candidates",
     "GenuAI is a recruitment platform where candidates submit role-specific evidence and companies make "
     "human-led hiring decisions, with verified vacancies and strict company-by-company privacy."),
]

print("layout.tsx")
patch(os.path.join("frontend", "src", "app", "layout.tsx"), layout_pairs)
print("page.tsx")
patch(os.path.join("frontend", "src", "app", "page.tsx"), page_pairs)
print("\nDone. Review with: git diff")
