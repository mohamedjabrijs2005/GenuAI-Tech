export const dynamic = 'force-static';

export function GET() {
  return new Response(LLMS_TEXT, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'public, max-age=3600' },
  });
}

const LLMS_TEXT = `# GenuAI Technologies

> GenuAI is an AI-assisted recruitment platform. Candidates submit role-specific evidence against a company's confirmed requirements, and companies make the hiring decisions themselves.

Key facts:
- Hiring decisions are made by people. AI produces decision-support output only.
- Companies define requirements for each role, and candidates see which requirements they meet.
- Published vacancies from verified companies are listed publicly.

## Pages
- [Home](https://genuai-technologies.vercel.app/): product overview
- [Open vacancies](https://genuai-technologies.vercel.app/vacancies): published roles from verified companies
- [Trust](https://genuai-technologies.vercel.app/trust): how hiring decisions stay human-led
- [Privacy](https://genuai-technologies.vercel.app/privacy): how personal data is handled
- [Terms](https://genuai-technologies.vercel.app/terms): terms of use
- [Accessibility](https://genuai-technologies.vercel.app/accessibility): accessibility commitments
- [Contact](https://genuai-technologies.vercel.app/contact): contact the team

Sitemap: https://genuai-technologies.vercel.app/sitemap.xml
`;
