import type { MetadataRoute } from 'next';
import { fetchPublicVacancies } from './vacancies/lib';

const SITE = 'https://genuai-technologies.vercel.app';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const vacancies = (await fetchPublicVacancies()) ?? [];
  return [
    { url: `${SITE}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${SITE}/vacancies`, changeFrequency: 'daily', priority: 0.9 },
    ...vacancies.map((v) => ({
      url: `${SITE}/vacancies/${v.id}`,
      lastModified: v.published_at ?? undefined,
      changeFrequency: 'weekly' as const,
      priority: 0.7,
    })),
  ];
}
