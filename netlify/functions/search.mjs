// Netlify function: GET /api/search?q=...
import { handleSearch } from '../../lib/spotify.js';

export default async (req) => {
  if (req.method !== 'GET') {
    return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json', Allow: 'GET' },
    });
  }
  const q = new URL(req.url).searchParams.get('q');
  const { status, body, headers } = await handleSearch(q);
  return new Response(JSON.stringify(body), { status, headers });
};

export const config = { path: '/api/search' };
