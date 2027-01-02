import type { MetadataRoute } from 'next';

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/candidate', '/company', '/api'] }],
    sitemap: 'https://genuai-technologies.vercel.app/sitemap.xml',
  };
}
