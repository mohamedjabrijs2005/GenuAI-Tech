import { getApiBaseUrl } from '@/lib/env';

export interface PublicVacancy {
  id: string;
  title: string;
  location: string | null;
  work_mode: string | null;
  salary_range: string | null;
  experience_level: string | null;
  employment_type: string | null;
  closing_date: string | null;
  published_at: string | null;
  company_name: string;
  department_name: string | null;
  requirements: string[];
}

// Server-side fetch, cached for 5 minutes. Returns null if the API is unreachable.
export async function fetchPublicVacancies(): Promise<PublicVacancy[] | null> {
  const base = getApiBaseUrl();
  if (base.startsWith('/')) return null; // backend origin not configured on the server
  try {
    const res = await fetch(`${base}/public/vacancies`, { next: { revalidate: 300 } });
    if (!res.ok) return null;
    const json = await res.json();
    return Array.isArray(json.vacancies) ? json.vacancies : [];
  } catch {
    return null;
  }
}

export async function fetchPublicVacancy(id: string): Promise<PublicVacancy | null | 'error'> {
  const base = getApiBaseUrl();
  if (base.startsWith('/')) return 'error';
  try {
    const res = await fetch(`${base}/public/vacancies/${encodeURIComponent(id)}`, { next: { revalidate: 300 } });
    if (res.status === 404) return null;
    if (!res.ok) return 'error';
    const json = await res.json();
    return json.vacancy ?? null;
  } catch {
    return 'error';
  }
}

export function formatLabel(value: string | null | undefined): string {
  if (!value) return '';
  return value.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}
