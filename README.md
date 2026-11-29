# GenuAI — AI-Powered Career Development Platform

GenuAI helps students make better career decisions by turning their skills, interests, and evidence into a personalized career roadmap.

Instead of relying only on a resume or self-reported skills, GenuAI asks students to confirm the skills required for a target career role, submit evidence, and receive an explainable skill-gap analysis. The platform then recommends suitable career paths, identifies missing skills, and creates a structured learning roadmap.

## 🎥 Project Demo Video

A screen-recording demonstration of the working project is available here:

**[Watch the GenuAI demo video](ADD_YOUR_VIDEO_LINK_HERE)**

The video demonstrates:

- Student onboarding and profile setup
- Career-role discovery
- Personalized career recommendations
- Skill-gap analysis
- Claimed versus verified skill proof
- Evidence submission and verification
- Structured learning roadmap
- Progress tracking

> Note: Replace `ADD_YOUR_VIDEO_LINK_HERE` with a public Google Drive, YouTube, Loom, or other accessible video link. Ensure the video is publicly viewable before submission.

## 🚀 Live Demo

**Live Application:** https://genuai-technologies.vercel.app/

**GitHub Repository:** https://github.com/mohamedjabrijs2005/GenuAI-Tech

## 💡 The Problem

Students often struggle to answer three important questions:

1. Which career path suits my interests and current skills?
2. Which skills am I missing for my target role?
3. What exactly should I learn next?

Traditional career guidance is usually generic. Resume-based platforms focus on keywords, while many learning platforms provide courses without connecting them to a specific career goal.

GenuAI solves this by connecting:

- A student's interests and profile
- A target career role
- Required skills for that role
- Evidence of real skill ability
- A personalized learning roadmap

## ✨ Our Solution

GenuAI provides a structured career-development journey:

```text
Student profile and interests
→ Career-role recommendations
→ Target role selection
→ Required skill analysis
→ Skill-gap identification
→ Evidence submission
→ Verified skill progress
→ Personalized learning roadmap
→ Career readiness tracking
```

The platform does not simply say, "You are 60% ready." It explains which skills are strong, which are missing, which are trainable, and what the student should do next.

## 🧠 How AI Is Used

GenuAI uses AI in a meaningful and explainable way.

### 1. Personalized Career Recommendations

The platform analyzes the student's profile, interests, academic background, skills, and target preferences to recommend relevant career roles.

Example:

```text
Student interests:
- Web development
- Cloud computing
- Problem solving

Recommended roles:
1. Full-Stack Developer
2. Cloud Engineer
3. DevOps Engineer
```

### 2. Skill-Gap Analysis

For each recommended or selected career role, GenuAI compares the student's current skills with the skills required for that role.

The platform classifies each required skill as:

| Status | Meaning |
|---|---|
| Verified | The student submitted acceptable evidence for the skill |
| Assessed | The skill was evaluated through an assessment |
| Claimed | The student confirmed having the skill |
| Missing | The student has not demonstrated the skill |
| Trainable | The student has partial ability and can improve through learning |

### 3. Structured Learning Roadmap

Based on missing and trainable skills, GenuAI creates a prioritized learning roadmap.

Example:

```text
Target role: Cloud Engineer

Missing skills:
- Docker
- Linux fundamentals
- Cloud security basics

Recommended learning path:
1. Learn Linux fundamentals
2. Complete Docker basics
3. Build a containerized project
4. Learn cloud security fundamentals
5. Submit a project as evidence
```

### 4. Explainable Recommendations

GenuAI does not provide black-box results. Students can see:

- Why a career role was recommended
- Which skills they already have
- Which skills are missing
- Which skills are most important for the role
- What evidence is needed
- What they should learn next

## 🛠️ Core Features

### Student Features

- Student registration and secure login
- Profile creation
- Interest and career-goal selection
- Career-role discovery
- Personalized career recommendations
- Target-role selection
- Required-skills matrix
- Skill-gap analysis
- Skill-claim confirmation
- Evidence submission
- Proof-level tracking
- Learning-roadmap generation
- Progress tracking
- Notifications
- Data export and privacy requests

### Career Role Features

- Career-role library
- Role-specific skill requirements
- Skill importance levels
- Required versus preferred skills
- Learning resources
- Practice tasks
- Assessment configuration
- Evidence types

### Admin Features

- Career-role and skill management
- Role blueprint approval
- Student and company management
- Platform analytics
- Audit logs
- Privacy-request moderation
- System health monitoring

## 📊 Skill Proof Model

GenuAI uses a transparent proof model rather than relying only on self-reported skills.

```text
Claimed Skill
→ Student confirms they have the skill

Submitted Evidence
→ Student uploads a project, certificate, repository,
  assessment result, or other proof

Reviewed Evidence
→ Evidence is reviewed and accepted

Verified Skill
→ The student's skill is marked as verified

Skill Gap
→ Required skill is missing or only partially demonstrated

Trainable Skill
→ Student has partial ability and receives a learning path
```

This makes career recommendations more meaningful because they are based on evidence, not only resume keywords.

## 🧭 Example User Journey

### 1. Student Creates a Profile

A student named Aisha selects interests such as:

```text
Web development
Cloud computing
Artificial intelligence
```

### 2. GenuAI Recommends Career Roles

The platform recommends:

```text
1. Full-Stack Developer
2. Cloud Engineer
3. AI Application Developer
```

### 3. Student Selects a Target Role

Aisha selects:

```text
Cloud Engineer
```

### 4. GenuAI Shows Required Skills

```text
Required skills:
- Linux fundamentals
- Docker
- Cloud platforms
- Networking basics
- Cloud security
- Problem solving
```

### 5. Skill-Gap Analysis

```text
Verified skills:
- Problem solving

Claimed skills:
- Linux fundamentals

Missing skills:
- Docker
- Cloud platforms
- Networking basics
- Cloud security

Readiness coverage:
35%
```

### 6. Personalized Learning Roadmap

```text
Week 1–2: Linux fundamentals
Week 3–4: Docker basics
Week 5–6: Build and deploy a containerized project
Week 7–8: Cloud platform fundamentals
Week 9–10: Networking and cloud security
```

### 7. Evidence and Verification

Aisha submits a GitHub repository containing a Dockerized web application.

After review, GenuAI updates:

```text
Docker: Verified
Readiness coverage: 55%
```

## 🏗️ System Architecture

```text
Frontend
Next.js / React
Student dashboard, career discovery,
skill-gap analysis, learning roadmap

Backend
Node.js / Express
Authentication, role-based access,
career recommendations, skill proof,
learning roadmap, notifications

Database
PostgreSQL / Supabase
Users, career roles, skills, claims,
evidence, learning paths, progress

AI Layer
Career recommendation engine
Skill-gap analysis engine
Learning-roadmap generator

Security
JWT authentication
Role-based access control
Tenant isolation
Audit logging
```

## 🧱 Tech Stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript, Tailwind CSS |
| Backend | Node.js, Express |
| Database | PostgreSQL / Supabase |
| Authentication | JWT-based authentication |
| AI | Rule-based + AI-assisted recommendation and roadmap engine |
| Deployment | Vercel for frontend, Render for backend |
| Version Control | Git and GitHub |

## 🤖 AI Integration Details

GenuAI integrates AI in the following areas:

### Career Recommendation

The recommendation engine considers:

```text
Student interests
Academic background
Current skills
Preferred work mode
Career goals
Skill evidence
Learning progress
```

It generates ranked career-role recommendations with explanations.

### Skill-Gap Analysis

The skill-gap engine compares:

```text
Required skills for the selected career role
Current student skill status
Evidence quality
Assessment results
Learning completion
```

It produces:

```text
Verified skills
Claimed skills
Missing skills
Trainable skills
Overall readiness score
Priority skills to learn
```

### Learning Roadmap Generation

The roadmap engine creates a structured plan based on:

```text
Missing skills
Skill priority
Student availability
Current proficiency
Recommended resources
Practical projects
Assessment milestones
```

The output is not just a list of courses. It is an actionable roadmap with clear milestones.

## 🔐 Security and Privacy

GenuAI includes:

- Secure authentication
- Role-based access control
- Student data isolation
- Audit logging for important actions
- Candidate data export request
- Candidate data correction request
- Candidate data deletion request
- Admin privacy-request moderation

Students can request access to, correction of, or deletion of their personal data.

## 📁 Project Structure

```text
GenuAI/
├── frontend/
│   ├── src/
│   │   ├── app/
│   │   ├── components/
│   │   ├── lib/
│   │   └── styles/
├── backend/
│   ├── src/
│   │   ├── routes/
│   │   ├── controllers/
│   │   ├── services/
│   │   ├── middleware/
│   │   ├── config/
│   │   └── database/
│   └── tests/
├── docs/
└── README.md
```

## ⚙️ Local Setup

### Prerequisites

Install the following:

```text
Node.js 18 or later
npm
PostgreSQL or a Supabase account
Git
```

### Clone the Repository

```bash
git clone https://github.com/mohamedjabrijs2005/GenuAI-Tech.git
cd GenuAI-Tech
```

### Backend Setup

```bash
cd backend
npm install
```

Create a `.env` file:

```env
DATABASE_URL=your_database_url
JWT_SECRET=your_jwt_secret
JWT_EXPIRES_IN=7d
PORT=5000
FRONTEND_URL=http://localhost:3000
APP_URL=http://localhost:3000
```

Run migrations:

```bash
npm run migrate
```

Verify the database schema:

```bash
npm run verify
```

Start the backend:

```bash
npm run dev
```

### Frontend Setup

Open a new terminal:

```bash
cd frontend
npm install
```

Create a `.env.local` file:

```env
NEXT_PUBLIC_API_URL=http://localhost:5000/api
```

Start the frontend:

```bash
npm run dev
```

Open:

```text
http://localhost:3000
```

## 🧪 Testing

Run backend tests:

```bash
cd backend
npm test
```

Run schema verification:

```bash
cd backend
npm run verify
```

Build the frontend:

```bash
cd frontend
npm run build
```

## 📸 Screenshots

<!-- Add screenshots of the following screens after recording your demo:
1. Landing page
2. Student registration
3. Student dashboard
4. Career recommendations
5. Target-role selection
6. Skill-gap analysis
7. Evidence submission
8. Verified skill progress
9. Learning roadmap
10. Notifications
11. Admin dashboard
-->

## 🚀 Deployment

### Frontend Deployment

The frontend is deployed on Vercel.

```text
Live URL: https://genuai-technologies.vercel.app/
Framework: Next.js
Build command: npm run build
Output directory: .next
```

### Backend Deployment

The backend is deployed on Render.

```text
Live URL: https://genuai-backend.onrender.com/api
Service type: Web Service
Build command: npm install
Start command: npm start
```

### Environment Variables

Configure the following in the backend deployment environment:

```env
DATABASE_URL
JWT_SECRET
JWT_EXPIRES_IN
FRONTEND_URL
APP_URL
PORT
```

## 🏆 Innovation

GenuAI's innovation is its shift from resume-based career guidance to **evidence-based career development**.

Most platforms tell students what courses to take. GenuAI helps students understand:

```text
Which career fits them
Which skills they already have
Which skills they are missing
What evidence proves their ability
What they should learn next
How close they are to career readiness
```

The platform makes career guidance personalized, explainable, actionable, and measurable.

## 🔮 Future Scope

- Resume upload and AI-powered resume parsing
- AI-generated interview preparation
- Mentor matching
- Internship and job recommendations
- University and college dashboards
- Peer learning communities
- AI-powered project feedback
- Mobile application
- Multilingual support
- Integration with LinkedIn and GitHub

## 👥 Team

| Name | Role |
|---|---|
| Mohamed Jabri | Team Lead / Full-Stack Developer |
| ADD_TEAMMATE_NAME | Frontend Developer |
| ADD_TEAMMATE_NAME | Backend Developer |
| ADD_TEAMMATE_NAME | AI / Product Design |

## 📄 License

This project is created for the ADD_COMPETITION_NAME competition on Unstop.

## 🙌 Acknowledgements

Thanks to the competition organizers for the opportunity to build an AI-powered career development platform.
