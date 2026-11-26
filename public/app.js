import { t, applyTranslations } from './i18n.js';

const DEBOUNCE_MS = 400;
const CLIENT_TIMEOUT_MS = 12000;
const COPIED_RESET_MS = 2000;

const form = document.getElementById('search-form');
const input = document.getElementById('q');
const clearBtn = document.getElementById('clear');
const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('results');
const template = document.getElementById('card-template');
const spotifyLogo = document.getElementById('spotify-logo');

let debounceTimer = null;
let controller = null;
let lastQuery = '';
const cache = new Map(); // in-memory cache for this visit: query -> response data

// Same rule as the server: is this a Spotify track link / URI?
const TRACK_LINK_RE =
  /^(?:https?:\/\/)?(?:open|play)\.spotify\.com\/(?:intl-[a-z]{2}(?:-[a-z]{2})?\/)?(?:embed\/)?track\/[A-Za-z0-9]{22}/i;
const isTrackLink = (s) => TRACK_LINK_RE.test(s) || /^spotify:track:[A-Za-z0-9]{22}$/.test(s);

/* ------------------------------------------------------------------ */
/* Setup                                                               */
/* ------------------------------------------------------------------ */

applyTranslations();

// Hide the logo slot until you add the official Spotify logo file (see README).
const hideLogo = () => { spotifyLogo.hidden = true; };
spotifyLogo.addEventListener('error', hideLogo);
if (spotifyLogo.complete && spotifyLogo.naturalWidth === 0) hideLogo();

input.addEventListener('input', () => {
  updateClearButton();
  const value = input.value.trim();
  clearTimeout(debounceTimer);

  if (isTrackLink(value)) return runSearch(value); // pasted link: no need to wait
  if (value.length < 2) {
    cancelInFlight();
    lastQuery = '';
    resultsEl.replaceChildren();
    setStatus(value.length === 0 ? t('idle') : '');
    setHero(value.length === 0);
    syncUrl('');
    return;
  }
  debounceTimer = setTimeout(() => runSearch(value), DEBOUNCE_MS);
});

form.addEventListener('submit', (event) => {
  event.preventDefault();
  clearTimeout(debounceTimer);
  const value = input.value.trim();
  if (value.length < 2) return setStatus(t('error_query_too_short'), 'error');
  input.blur(); // hides the keyboard on phones so the results are visible
  runSearch(value, { force: true });
});

clearBtn.addEventListener('click', () => {
  input.value = '';
  input.dispatchEvent(new Event('input'));
  input.focus();
});

// Event delegation for Copy and Retry buttons.
resultsEl.addEventListener('click', (event) => {
  const btn = event.target.closest('.copy-btn');
  if (btn && !btn.disabled) handleCopy(btn);
});
statusEl.addEventListener('click', (event) => {
  if (event.target.closest('.retry-btn')) runSearch(input.value.trim(), { force: true });
});

// Start from ?q= if the page was shared with a search.
const initialQuery = new URLSearchParams(location.search).get('q');
if (initialQuery) {
  input.value = initialQuery;
  updateClearButton();
  runSearch(initialQuery.trim());
} else {
  setStatus(t('idle'));
}

/* ------------------------------------------------------------------ */
/* Search                                                              */
/* ------------------------------------------------------------------ */

function cancelInFlight() {
  if (controller) controller.abort();
  controller = null;
}

async function runSearch(query, { force = false } = {}) {
  if (!query || query.length < 2) return;
  if (!force && query === lastQuery) return;
  lastQuery = query;
  syncUrl(query);

  if (cache.has(query)) return render(cache.get(query), query);

  if (!navigator.onLine) return showError('offline');

  cancelInFlight();
  const thisController = new AbortController();
  controller = thisController;
  const timeout = setTimeout(() => thisController.abort('timeout'), CLIENT_TIMEOUT_MS);

  showLoading();

  try {
    const res = await fetch(`/api/search?q=${encodeURIComponent(query)}`, {
      signal: thisController.signal,
      headers: { Accept: 'application/json' },
    });
    let data = null;
    try { data = await res.json(); } catch { /* non-JSON error page */ }

    if (thisController !== controller) return; // a newer search has started

    if (!res.ok || !data) {
      return showError(data?.error || 'generic', data?.retryAfter);
    }
    cache.set(query, data);
    render(data, query);
  } catch (err) {
    if (thisController !== controller) return; // aborted because the user kept typing
    if (thisController.signal.reason === 'timeout') return showError('timeout');
    showError(navigator.onLine ? 'generic' : 'offline');
  } finally {
    clearTimeout(timeout);
    if (controller === thisController) controller = null;
  }
}

/* ------------------------------------------------------------------ */
/* Rendering                                                           */
/* ------------------------------------------------------------------ */

function setHero(show) {
  document.body.classList.toggle('has-results', !show);
}

function setStatus(message, kind = 'info', { retry = false } = {}) {
  statusEl.className = `status status-${kind}`;
  statusEl.replaceChildren();
  if (!message) return;
  const p = document.createElement('p');
  p.textContent = message;
  statusEl.append(p);
  if (retry) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'retry-btn';
    b.textContent = t('retry');
    statusEl.append(b);
  }
}

function showLoading() {
  setHero(false);
  setStatus(t('loading'), 'loading');
  resultsEl.setAttribute('aria-busy', 'true');
  const skeletons = Array.from({ length: 3 }, () => {
    const li = document.createElement('li');
    li.className = 'card skeleton';
    li.setAttribute('aria-hidden', 'true');
    li.innerHTML = '<div class="sk-row"><div class="sk sk-cover"></div><div class="sk-lines"><div class="sk sk-line"></div><div class="sk sk-line short"></div></div></div><div class="sk sk-btn"></div>';
    return li;
  });
  resultsEl.replaceChildren(...skeletons);
}

function showError(code, retryAfter) {
  setHero(false);
  resultsEl.removeAttribute('aria-busy');
  resultsEl.replaceChildren();
  const key = `error_${code}`;
  const known = t(key) !== key;
  const message = known ? t(key, { s: Math.min(Number(retryAfter) || 30, 600) }) : t('error_generic');
  const canRetry = !['query_too_short', 'unsupported_link', 'not_found', 'config'].includes(code);
  setStatus(message, 'error', { retry: canRetry });
}

function render(data, query) {
  setHero(false);
  resultsEl.removeAttribute('aria-busy');
  const results = Array.isArray(data.results) ? data.results : [];

  if (results.length === 0) {
    resultsEl.replaceChildren();
    return setStatus(t('empty', { q: query }), 'empty');
  }

  setStatus(data.mode === 'link' ? t('results_link') : t('results_count', { n: results.length }), 'heading');
  resultsEl.replaceChildren(...results.map(buildCard));
}

function buildCard(item) {
  const node = template.content.firstElementChild.cloneNode(true);

  const coverLink = node.querySelector('.cover');
  const img = node.querySelector('.cover img');
  coverLink.href = item.url;
  coverLink.setAttribute('aria-label', `${t('open_spotify')}: ${item.title}`);
  if (item.image) {
    img.src = item.image;
    img.alt = t('cover_alt', { album: item.album });
  } else {
    img.remove();
  }

  node.querySelector('.title').textContent = item.title;
  node.querySelector('.artist').textContent = item.artists;
  node.querySelector('.album').textContent = [item.album, item.year].filter(Boolean).join(' • ');

  const chips = node.querySelector('.chips');
  for (const key of item.labels || []) {
    const text = t(`label_${key}`);
    if (text === `label_${key}`) continue; // unknown label key
    const li = document.createElement('li');
    li.className = `chip chip-${key}`;
    li.textContent = text;
    chips.append(li);
  }

  node.querySelector('.code-label').textContent = t('isrc_label');
  const code = node.querySelector('.code');
  const btn = node.querySelector('.copy-btn');
  const label = node.querySelector('.copy-label');

  if (item.copyText) {
    code.textContent = item.copyText;
    label.textContent = t('copy');
    btn.dataset.copy = item.copyText;
    btn.setAttribute('aria-label', t('copy_aria', { code: item.copyText, title: item.title }));
  } else {
    code.textContent = '—';
    label.textContent = t('no_isrc');
    btn.disabled = true;
  }

  const spotifyLink = node.querySelector('.spotify-link');
  spotifyLink.href = item.url;
  spotifyLink.textContent = `${t('open_spotify')} ↗`;

  return node;
}

function updateClearButton() {
  clearBtn.hidden = input.value.length === 0;
}

function syncUrl(query) {
  const url = new URL(location.href);
  if (query) url.searchParams.set('q', query);
  else url.searchParams.delete('q');
  history.replaceState(null, '', url);
}

/* ------------------------------------------------------------------ */
/* Copy to clipboard (modern API + fallback for older mobile browsers) */
/* ------------------------------------------------------------------ */

async function handleCopy(btn) {
  const text = btn.dataset.copy;
  const card = btn.closest('.card');
  const ok = await copyText(text);
  const label = btn.querySelector('.copy-label');

  if (ok) {
    resultsEl.querySelectorAll('.card.is-copied').forEach((c) => c.classList.remove('is-copied'));
    card.classList.add('is-copied');
    btn.classList.add('copied');
    label.textContent = t('copied');
    showToast(t('copied_announce', { code: text }));
    if (navigator.vibrate) navigator.vibrate(30);
    clearTimeout(btn._resetTimer);
    btn._resetTimer = setTimeout(() => {
      btn.classList.remove('copied');
      label.textContent = t('copy');
    }, COPIED_RESET_MS);
  } else {
    // Last resort: select the code so the user can long-press → Copy.
    selectElementText(card.querySelector('.code'));
    setStatus(t('copy_failed'), 'error');
  }
}

// Small toast at the bottom of the screen (announced to screen readers).
let toastEl = null;
let toastTimer = null;
function showToast(message) {
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.className = 'toast';
    toastEl.setAttribute('role', 'status');
    toastEl.setAttribute('aria-live', 'polite');
    document.body.append(toastEl);
  }
  toastEl.textContent = message;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 2400);
}

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* permission denied or unsupported: fall through */ }
  }
  return legacyCopy(text);
}

function legacyCopy(text) {
  const ta = document.createElement('textarea');
  ta.value = text;
  // 16px font stops iOS from zooming; fixed + transparent keeps the page from jumping.
  Object.assign(ta.style, { position: 'fixed', top: '0', left: '0', opacity: '0', fontSize: '16px', pointerEvents: 'none' });
  ta.setAttribute('aria-hidden', 'true');
  document.body.append(ta);

  const selection = document.getSelection();
  const previous = selection && selection.rangeCount ? selection.getRangeAt(0) : null;

  // iOS Safari needs contentEditable + an explicit range to select text in a textarea.
  ta.contentEditable = 'true';
  ta.readOnly = false;
  const range = document.createRange();
  range.selectNodeContents(ta);
  selection?.removeAllRanges();
  selection?.addRange(range);
  ta.focus({ preventScroll: true });
  ta.select();
  ta.setSelectionRange(0, text.length);

  let ok = false;
  try { ok = document.execCommand('copy'); } catch { ok = false; }

  ta.remove();
  if (previous && selection) {
    selection.removeAllRanges();
    selection.addRange(previous);
  }
  return ok;
}

function selectElementText(el) {
  if (!el) return;
  const range = document.createRange();
  range.selectNodeContents(el);
  const selection = window.getSelection();
  selection.removeAllRanges();
  selection.addRange(range);
}
