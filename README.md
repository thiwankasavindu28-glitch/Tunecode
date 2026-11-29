# Tunecode

A mobile-first web app for people in Sri Lanka. Search for a song or paste a Spotify track link, then tap **Copy** to get its ISRC in the exact format Instagram's music search needs, for example `isrc:USUM71703861`.

## File structure

```
tunecode/
├── public/               # Static frontend (no build step)
│   ├── index.html        # Page, hero and result card <template>
│   ├── styles.css        # Dark music-app theme (green accent) + light mode
│   ├── app.js            # Debounced search, rendering, copy + fallback, toast
│   ├── i18n.js           # ALL user-facing text (add Sinhala / Tamil here)
│   └── favicon.svg
├── lib/spotify.js        # Server only: token cache, Spotify calls, ISRC format, version labels
├── api/search.js         # Vercel function   → GET /api/search?q=
├── netlify/functions/search.mjs  # Netlify function → GET /api/search?q=
├── test/spotify.test.js  # npm test (no network)
├── dev-server.mjs        # npm run dev (zero dependencies)
├── vercel.json, netlify.toml, .env.example, .gitignore, package.json
```
