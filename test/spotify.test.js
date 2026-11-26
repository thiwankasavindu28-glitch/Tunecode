// Run with: npm test  (uses Node's built-in test runner, no network needed)
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseTrackId, normalizeIsrc, toInstagramQuery, versionLabels, cleanTitle,
  pickResults, handleSearch, resetTokenCache,
} from '../lib/spotify.js';

const ID = '3n3Ppam7vgaVa1iaRUc9Lp';

const track = (over = {}) => ({
  id: over.id || ID,
  name: 'Mr. Brightside',
  explicit: false,
  artists: [{ name: 'The Killers' }],
  album: { name: 'Hot Fuss', album_type: 'album', release_date: '2004-06-07', images: [{ url: 'big', width: 640 }, { url: 'mid', width: 300 }, { url: 'small', width: 64 }] },
  external_ids: { isrc: 'USIR20400274' },
  external_urls: { spotify: `https://open.spotify.com/track/${over.id || ID}` },
  ...over,
});

test('parses Spotify track links and URIs', () => {
  assert.equal(parseTrackId(`https://open.spotify.com/track/${ID}?si=abc123`), ID);
  assert.equal(parseTrackId(`open.spotify.com/intl-en/track/${ID}`), ID);
  assert.equal(parseTrackId(`https://open.spotify.com/embed/track/${ID}`), ID);
  assert.equal(parseTrackId(`spotify:track:${ID}`), ID);
  assert.equal(parseTrackId('https://open.spotify.com/album/1A2GTWGtFfWp7KSQTwWOyo'), null);
  assert.equal(parseTrackId('mr brightside'), null);
});

test('formats the copy text exactly as isrc:CODE', () => {
  assert.equal(normalizeIsrc('us-ir2-04-00274'), 'USIR20400274');
  assert.equal(normalizeIsrc('bad'), null);
  assert.equal(toInstagramQuery('USIR20400274'), 'isrc:USIR20400274');
  assert.equal(pickResults([track()])[0].copyText, 'isrc:USIR20400274');
});

test('labels versions', () => {
  assert.deepEqual(versionLabels(track({ name: 'Bohemian Rhapsody - Remastered 2011' })), ['album', 'remaster']);
  assert.deepEqual(versionLabels(track({ album: { name: 'X', album_type: 'single' }, name: 'Song (Sped Up)' })), ['single', 'sped_up']);
  assert.ok(versionLabels(track({ name: 'Live Forever' })).every((l) => l !== 'live'));
  assert.ok(versionLabels(track({ name: 'Song (Live at Wembley)' })).includes('live'));
  assert.ok(versionLabels(track({ explicit: true })).includes('explicit'));
  assert.equal(cleanTitle('Song (feat. X) - Radio Edit'), 'Song');
});

test('dedupes by ISRC, drops tracks without ISRC, caps at 5', () => {
  const list = [
    track({ id: 'a'.repeat(22) }),
    track({ id: 'b'.repeat(22) }), // same ISRC → removed
    track({ id: 'c'.repeat(22), external_ids: {} }), // no ISRC → removed
    ...Array.from({ length: 8 }, (_, i) => track({ id: String(i).repeat(22), external_ids: { isrc: `USIR2040010${i}` } })),
  ];
  const out = pickResults(list);
  assert.equal(out.length, 5);
  assert.equal(new Set(out.map((r) => r.isrc)).size, 5);
  assert.equal(out[0].image, 'mid');
  assert.equal(out[0].year, '2004');
});

let calls;
beforeEach(() => {
  calls = { token: 0, api: [] };
  resetTokenCache();
  process.env.SPOTIFY_CLIENT_ID = 'id';
  process.env.SPOTIFY_CLIENT_SECRET = 'secret';
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('accounts.spotify.com')) {
      calls.token++;
      assert.match(opts.headers.Authorization, /^Basic /);
      return Response.json({ access_token: 'tok', expires_in: 3600 });
    }
    calls.api.push(u);
    const { pathname, searchParams } = new URL(u);
    if (pathname === '/v1/search') {
      assert.equal(searchParams.get('limit'), '10');
      return Response.json({ tracks: { items: [track(), track({ id: 'r'.repeat(22), name: 'Mr. Brightside - Live', external_ids: { isrc: 'USIR20900001' } })] } });
    }
    if (pathname === `/v1/tracks/${ID}`) return Response.json(track());
    return new Response('nope', { status: 404 });
  };
});

test('search: caches the token across requests', async () => {
  const r1 = await handleSearch('mr brightside');
  const r2 = await handleSearch('killers');
  assert.equal(r1.status, 200);
  assert.equal(r2.status, 200);
  assert.equal(calls.token, 1);
  assert.equal(r1.body.results[0].labels[0], 'best_match');
  assert.match(r1.headers['Cache-Control'], /s-maxage/);
});

test('link: returns linked track first plus other versions', async () => {
  const r = await handleSearch(`https://open.spotify.com/track/${ID}?si=x`);
  assert.equal(r.status, 200);
  assert.equal(r.body.mode, 'link');
  assert.equal(r.body.results[0].labels[0], 'from_link');
  assert.equal(r.body.results.length, 2);
});

test('errors are friendly codes', async () => {
  assert.equal((await handleSearch('a')).body.error, 'query_too_short');
  assert.equal((await handleSearch('https://open.spotify.com/playlist/xyz')).body.error, 'unsupported_link');
  globalThis.fetch = async (u) => String(u).includes('accounts')
    ? Response.json({ access_token: 't', expires_in: 3600 })
    : new Response('slow down', { status: 429, headers: { 'Retry-After': '12' } });
  const r = await handleSearch('anything');
  assert.equal(r.status, 429);
  assert.equal(r.body.retryAfter, 12);
  delete process.env.SPOTIFY_CLIENT_SECRET;
  resetTokenCache();
  assert.equal((await handleSearch('x y')).body.error, 'config');
});

test('retries once with a fresh token on 401', async () => {
  let first = true;
  globalThis.fetch = async (u) => {
    if (String(u).includes('accounts')) { calls.token++; return Response.json({ access_token: 't', expires_in: 3600 }); }
    if (first) { first = false; return new Response('', { status: 401 }); }
    return Response.json({ tracks: { items: [track()] } });
  };
  const r = await handleSearch('song');
  assert.equal(r.status, 200);
  assert.equal(calls.token, 2);
});
