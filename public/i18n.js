// All user-facing text lives here so Sinhala (si) and Tamil (ta) can be added later.
// To add a language: fill in the `si` or `ta` object with the same keys as `en`.
// Any missing key falls back to English automatically.
// Choose a language with ?lang=si or ?lang=ta (remembered on this device).

export const STRINGS = {
  en: {
    app_name: 'ISRC Copy',
    eyebrow: 'Instagram music · Sri Lanka',
    hero_1: 'Find the song.',
    hero_2: 'Copy the code.',
    tagline: "Search any song or paste a Spotify link. Tap Copy, then paste it into Instagram's music search.",
    search_label: 'Song, artist or Spotify link',
    search_placeholder: 'Song, artist or Spotify link',
    clear: 'Clear search',
    note: 'Not every song is available on Instagram. If one code does not work, try another version.',

    howto_title: 'How to use it on Instagram',
    howto_1: 'Search for your song, or paste a Spotify track link.',
    howto_2: 'Tap Copy on the version you want.',
    howto_3: 'In Instagram, open the music search (Story, Reel or post), paste and search.',

    idle: '',
    loading: 'Searching…',
    results_count: 'Top results',
    results_link: 'From your link + other versions',
    empty: 'No songs found for "{q}". Check the spelling or try the artist name.',
    retry: 'Try again',

    error_query_too_short: 'Type at least 2 characters.',
    error_unsupported_link: 'That link is not a Spotify track link. Open the song in Spotify, tap Share → Copy link, and paste it here.',
    error_not_found: 'We could not find that track on Spotify. Check the link and try again.',
    error_rate_limited: 'Too many searches right now. Please wait about {s} seconds and try again.',
    error_timeout: 'Spotify is taking too long to respond. Please try again.',
    error_spotify_down: 'We could not reach Spotify right now. Please try again in a moment.',
    error_offline: 'You seem to be offline. Check your connection and try again.',
    error_config: 'The site is not set up correctly yet. Please try again later.',
    error_generic: 'Something went wrong. Please try again.',

    isrc_label: 'ISRC',
    no_isrc: 'No ISRC available for this version',
    copy: 'Copy',
    copied: 'Copied!',
    copy_failed: 'Could not copy automatically. Press and hold the code above to copy it.',
    copy_aria: 'Copy {code} for {title}',
    copied_announce: 'Copied {code} — now paste it in Instagram',
    open_spotify: 'Open in Spotify',
    cover_alt: 'Cover art for {album}',

    label_best_match: 'Best match',
    label_from_link: 'From your link',
    label_single: 'Single',
    label_album: 'Album',
    label_compilation: 'Compilation',
    label_remaster: 'Remaster',
    label_live: 'Live',
    label_remix: 'Remix',
    label_acoustic: 'Acoustic',
    label_instrumental: 'Instrumental',
    label_sped_up: 'Sped up',
    label_slowed: 'Slowed',
    label_radio_edit: 'Radio edit',
    label_extended: 'Extended',
    label_deluxe: 'Deluxe',
    label_karaoke: 'Karaoke / cover',
    label_explicit: 'E',

    attribution: 'Song data and cover art provided by Spotify.',
    disclaimer: 'ISRC Copy is not affiliated with Spotify or Instagram.',
  },
  si: {
    // සිංහල — add translations here, using the same keys as `en`.
  },
  ta: {
    // தமிழ் — add translations here, using the same keys as `en`.
  },
};

function detectLanguage() {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  let saved = null;
  try {
    if (fromUrl && STRINGS[fromUrl]) localStorage.setItem('isrc-copy-lang', fromUrl);
    saved = localStorage.getItem('isrc-copy-lang');
  } catch { /* storage blocked: ignore */ }
  const choice = fromUrl || saved || 'en';
  return STRINGS[choice] ? choice : 'en';
}

export const lang = detectLanguage();

/** t('empty', { q: 'abc' }) → 'No songs found for "abc"…' */
export function t(key, vars = {}) {
  const template = STRINGS[lang]?.[key] ?? STRINGS.en[key] ?? key;
  return template.replace(/\{(\w+)\}/g, (_, name) => (vars[name] ?? '').toString());
}

/** Fills elements marked with data-i18n, data-i18n-placeholder and data-i18n-aria-label. */
export function applyTranslations(root = document) {
  document.documentElement.lang = lang;
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-placeholder]').forEach((el) => { el.placeholder = t(el.dataset.i18nPlaceholder); });
  root.querySelectorAll('[data-i18n-aria-label]').forEach((el) => { el.setAttribute('aria-label', t(el.dataset.i18nAriaLabel)); });
}
