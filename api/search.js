// Vercel serverless function: GET /api/search?q=...
import { handleSearch } from '../lib/spotify.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'method_not_allowed' });
  }
  const q = Array.isArray(req.query.q) ? req.query.q[0] : req.query.q;
  const { status, body, headers } = await handleSearch(q);
  for (const [key, value] of Object.entries(headers)) res.setHeader(key, value);
  return res.status(status).json(body);
}
