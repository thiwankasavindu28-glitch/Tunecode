// Shared server-side logic for ISRC Copy.
// Runs ONLY on the server (Vercel / Netlify function or the local dev server).
// The Spotify Client ID and Secret are read from environment variables and never sent to the browser.

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const API_BASE = 'https://api.spotify.com/v1';

const MAX_RESULTS = 5;          // results shown to the user
const SEARCH_LIMIT = 10;        // max allowed for new Development Mode apps (Feb 2026 rules)
const MAX_QUERY_LENGTH = 200;
const REQUEST_TIMEOUT_MS = 8000;

export class AppError extends Error {
  constructor(code, status = 500, extra = {}) {
    super(code);
    this.code = code;
    this.status = status;
    Object.assign(this, extra);
  }
}

/* ------------------------------------------------------------------ */
/* Access token (Client Credentials flow), cached until it expires     */
/* ------------------------------------------------------------------ */

// Module-level cache: survives between invocations while the function instance stays warm.
let tokenCache = { token: null, expiresAt: 0 };
let tokenRequest = null; // de-duplicates concurrent token requests

export function resetTokenCache() {
  tokenCache = { token: null, expiresAt: 0 };
}

export async function getAccessToken() {
  if (tokenCache.token && Date.now() < tokenCache.expiresAt) return tokenCache.token;
  if (tokenRequest) return tokenRequest;

  const clientId = process.env.SPOTIFY_CLIENT_ID;
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET;
  if (!clientId || !clientSecret) {
    console.error('[isrc-copy] SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET are not set');
    throw new AppError('config', 500);
  }

  tokenRequest = (async () => {
    try {
      const res = await fetchWithTimeout(TOKEN_URL, {
        method: 'POST',
        headers: {
          Authorization: 'Basic ' + Buffer.from(`${clientId}:${clientSecret}`).toString('base64'),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: 'grant_type=client_credentials',
      });
      if (!res.ok) {
        console.error('[isrc-copy] token request failed', res.status, await safeText(res));
        throw new AppError(res.status === 400 || res.status === 401 ? 'config' : 'spotify_down', 502);
      }
      const data = await res.json();
      const lifetime = Number(data.expires_in) || 3600;
      // Refresh 60 seconds early so we never send an expired token.
      tokenCache = { token: data.access_token, expiresAt: Date.now() + (lifetime - 60) * 1000 };
      return tokenCache.token;
    } finally {
      tokenRequest = null;
    }
  })();

  return tokenRequest;
}

/* ------------------------------------------------------------------ */
/* HTTP helpers                                                        */
/* ------------------------------------------------------------------ */

async function fetchWithTimeout(url, options = {}) {
  try {
    return await fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
  } catch (err) {
    if (err && (err.name === 'TimeoutError' || err.name === 'AbortError')) throw new AppError('timeout', 504);
    console.error('[isrc-copy] network error', err);
    throw new AppError('spotify_down', 502);
  }
}

async function safeText(res) {
  try { return (await res.text()).slice(0, 300); } catch { return ''; }
}

async function spotifyGet(path, params = {}, isRetry = false) {
  const url = new URL(API_BASE + path);
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  }

  const token = await getAccessToken();
  const res = await fetchWithTimeout(url, { headers: { Authorization: `Bearer ${token}` } });

  if (res.ok) return res.json();

  if (res.status === 401 && !isRetry) {
    // Token was revoked or expired early: get a new one and try once more.
    resetTokenCache();
    return spotifyGet(path, params, true);
  }
  if (res.status === 429) {
    const retryAfter = parseInt(res.headers.get('retry-after') || '', 10);
    console.warn('[isrc-copy] rate limited by Spotify', await safeText(res));
    throw new AppError('rate_limited', 429, { retryAfter: Number.isFinite(retryAfter) ? retryAfter : 30 });
  }
  if (res.status === 404) throw new AppError('not_found', 404);
  if (res.status === 400) throw new AppError('bad_request', 400);
  if (res.status === 403) {
    // Usually: app owner's Premium lapsed, or the endpoint is not allowed for this app.
    console.error('[isrc-copy] Spotify returned 403', await safeText(res));
    throw new AppError('spotify_down', 502);
  }
  console.error('[isrc-copy] Spotify error', res.status, await safeText(res));
  throw new AppError('spotify_down', 502);
}

/* ------------------------------------------------------------------ */
/* Parsing & formatting                                                */
/* ------------------------------------------------------------------ */

const TRACK_LINK_RE =
  /^(?:https?:\/\/)?(?:open|play)\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?track\/([A-Za-z0-9]{22})(?:[/?#].*)?$/i;
const TRACK_URI_RE = /^spotify:track:([A-Za-z0-9]{22})$/;

/** Returns the 22-character Spotify track ID if the input is a track link or URI, otherwise null. */
export function parseTrackId(input) {
  const s = String(input || '').trim();
  const m = s.match(TRACK_URI_RE) || s.match(TRACK_LINK_RE);
  return m ? m[1] : null;
}

/** True for URLs/URIs we can't turn into a track (album, playlist, spotify.link short links, other sites). */
export function looksLikeUnsupportedLink(input) {
  const s = String(input || '').trim();
  return /^https?:\/\//i.test(s) || /^spotify:/i.test(s) || /(^|\.)spotify\.(com|link)\//i.test(s);
}

/** Cleans an ISRC to 12 uppercase letters/digits (e.g. "us-um7-17-03861" -> "USUM71703861"). */
export function normalizeIsrc(raw) {
  if (!raw) return null;
  const clean = String(raw).replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  return clean.length === 12 ? clean : null;
}

/** The exact text Instagram's music search needs. */
export function toInstagramQuery(isrc) {
  return `isrc:${isrc}`;
}

/** Removes "(Remastered 2011)", "[Live]", " - Radio Edit" etc. from a title. */
export function cleanTitle(name) {
  return String(name || '')
    .replace(/\s*[([][^)\]]*[)\]]/g, '')
    .replace(/\s+-\s+.*$/, '')
    .trim();
}

function normalizeForCompare(s) {
  return String(s || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

/** Text that describes the version: whatever is inside () / [] or after " - " in the title. */
function versionText(name) {
  const parts = [];
  const s = String(name || '');
  for (const m of s.matchAll(/[([]([^)\]]*)[)\]]/g)) parts.push(m[1]);
  const dash = s.match(/\s+-\s+(.*)$/);
  if (dash) parts.push(dash[1]);
  return parts.join(' ').toLowerCase();
}

const VERSION_RULES = [
  ['remaster', /\bremaster(ed)?\b/],
  ['live', /\blive\b/],
  ['remix', /\bremix\b|\bmix\b(?!tape)/],
  ['acoustic', /\bacoustic\b|\bunplugged\b/],
  ['instrumental', /\binstrumental\b/],
  ['sped_up', /\bsped up\b|\bspeed up\b|\bnightcore\b/],
  ['slowed', /\bslowed\b|\breverb\b/],
  ['radio_edit', /\bradio edit\b|\bradio version\b/],
  ['extended', /\bextended\b/],
];

/**
 * Translation-friendly label keys that describe the version of a track.
 * The browser turns these keys into text (English now, Sinhala/Tamil later).
 */
export function versionLabels(track) {
  const labels = new Set();
  const albumType = track?.album?.album_type;
  if (albumType === 'single') labels.add('single');
  else if (albumType === 'compilation') labels.add('compilation');
  else if (albumType === 'album') labels.add('album');

  const vText = versionText(track?.name);
  const albumName = String(track?.album?.name || '').toLowerCase();
  const albumVText = versionText(track?.album?.name);

  for (const [key, re] of VERSION_RULES) {
    if (re.test(vText)) labels.add(key);
  }
  if (/\bremaster(ed)?\b/.test(albumName)) labels.add('remaster');
  if (/\blive (at|from|in)\b/.test(albumName) || /\blive\b/.test(albumVText)) labels.add('live');
  if (/\bdeluxe\b/.test(albumName)) labels.add('deluxe');

  const full = `${track?.name || ''} ${albumName} ${(track?.artists || []).map((a) => a.name).join(' ')}`.toLowerCase();
  if (/karaoke|originally performed|in the style of|tribute/.test(full)) labels.add('karaoke');

  if (track?.explicit) labels.add('explicit');
  return [...labels];
}

function pickImage(images) {
  if (!Array.isArray(images) || images.length === 0) return null;
  const sorted = [...images].sort((a, b) => (b.width || 0) - (a.width || 0));
  // Smallest image that is still sharp on high-DPI phones (thumbnails are ~80-100px).
  const good = sorted.filter((img) => (img.width || 0) >= 200);
  return (good.length ? good[good.length - 1] : sorted[0]).url || null;
}

export function formatTrack(track) {
  const isrc = normalizeIsrc(track?.external_ids?.isrc);
  return {
    id: track.id,
    title: track.name || '',
    artists: (track.artists || []).map((a) => a.name).filter(Boolean).join(', '),
    album: track.album?.name || '',
    year: (track.album?.release_date || '').slice(0, 4) || null,
    image: pickImage(track.album?.images),
    url: track.external_urls?.spotify || `https://open.spotify.com/track/${track.id}`,
    isrc,
    copyText: isrc ? toInstagramQuery(isrc) : null,
    labels: versionLabels(track),
  };
}

/**
 * Formats tracks, removes duplicates that share the same ISRC (same code = same Instagram result),
 * drops tracks without an ISRC (except a track the user linked directly), and caps the list.
 */
export function pickResults(tracks, { keepFirst = false, max = MAX_RESULTS } = {}) {
  const seen = new Set();
  const out = [];
  tracks.forEach((track, index) => {
    if (!track || !track.id || out.length >= max) return;
    const item = formatTrack(track);
    const forced = keepFirst && index === 0;
    if (!item.isrc && !forced) return;
    if (item.isrc && seen.has(item.isrc)) return;
    if (item.isrc) seen.add(item.isrc);
    out.push(item);
  });
  return out;
}

/* ------------------------------------------------------------------ */
/* Use cases                                                           */
/* ------------------------------------------------------------------ */

function marketParam() {
  const m = (process.env.SPOTIFY_MARKET || '').trim().toUpperCase();
  return /^[A-Z]{2}$/.test(m) ? m : undefined;
}

export async function searchTracks(query) {
  const data = await spotifyGet('/search', {
    q: query,
    type: 'track',
    limit: SEARCH_LIMIT,
    market: marketParam(),
  });
  const items = data?.tracks?.items || [];
  const results = pickResults(items);
  if (results[0]) results[0].labels.unshift('best_match');
  return results;
}

export async function lookupTrackLink(trackId) {
  const track = await spotifyGet(`/tracks/${trackId}`, { market: marketParam() });

  // Also look for other versions of the same song so the user has a backup ISRC.
  let others = [];
  try {
    const base = cleanTitle(track.name);
    const mainArtist = track.artists?.[0]?.name || '';
    const data = await spotifyGet('/search', {
      q: `${base} ${mainArtist}`.trim(),
      type: 'track',
      limit: SEARCH_LIMIT,
      market: marketParam(),
    });
    const key = normalizeForCompare(base);
    others = (data?.tracks?.items || []).filter(
      (t) =>
        t &&
        t.id !== track.id &&
        normalizeForCompare(cleanTitle(t.name)) === key &&
        (t.artists || []).some((a) => a.name === mainArtist)
    );
  } catch (err) {
    // Other versions are a bonus. If this extra search fails, still return the linked track.
    console.warn('[isrc-copy] alternate version search failed', err?.code || err);
  }

  const results = pickResults([track, ...others], { keepFirst: true });
  if (results[0]) results[0].labels.unshift('from_link');
  return results;
}

/* ------------------------------------------------------------------ */
/* Platform-neutral request handler                                    */
/* ------------------------------------------------------------------ */

const SUCCESS_CACHE = {
  // Browser keeps it 5 min; the Vercel/Netlify CDN keeps it 1 day. This saves Spotify quota.
  'Cache-Control': 'public, max-age=300, s-maxage=86400, stale-while-revalidate=86400',
  'CDN-Cache-Control': 'public, max-age=86400, stale-while-revalidate=86400',
};
const NO_CACHE = { 'Cache-Control': 'no-store' };

function reply(status, body, headers = NO_CACHE) {
  return { status, body, headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers } };
}

/** Returns { status, body, headers }. Adapters for each platform turn this into a real HTTP response. */
export async function handleSearch(rawQuery) {
  const query = String(rawQuery ?? '').trim().slice(0, MAX_QUERY_LENGTH);
  if (query.length < 2) return reply(400, { error: 'query_too_short' });

  try {
    const trackId = parseTrackId(query);
    if (trackId) {
      const results = await lookupTrackLink(trackId);
      return reply(200, { mode: 'link', results }, SUCCESS_CACHE);
    }
    if (looksLikeUnsupportedLink(query)) return reply(400, { error: 'unsupported_link' });

    const results = await searchTracks(query);
    return reply(200, { mode: 'search', results }, SUCCESS_CACHE);
  } catch (err) {
    if (err instanceof AppError) {
      const body = { error: err.code };
      const headers = { ...NO_CACHE };
      if (err.code === 'rate_limited') {
        body.retryAfter = err.retryAfter;
        headers['Retry-After'] = String(err.retryAfter);
      }
      const status = err.code === 'bad_request' ? 400 : err.status;
      return reply(status, body, headers);
    }
    console.error('[isrc-copy] unexpected error', err);
    return reply(500, { error: 'generic' });
  }
}
