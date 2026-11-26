# ISRC Copy

A mobile-first web app for people in Sri Lanka. Search for a song or paste a Spotify track link, then tap **Copy** to get its ISRC in the exact format Instagram's music search needs, for example `isrc:USUM71703861`.

## File structure

```
isrc-copy/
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

You need Node.js 18.17 or newer. The project has no npm dependencies.

## Step 1: Create the Spotify developer app

> In 2026, Development Mode apps need the **app owner to have an active Spotify Premium subscription**. New apps can get at most 10 search results per request. This app asks for 10 and shows 5.

1. Go to <https://developer.spotify.com/dashboard>, log in, and accept the terms.
2. Click **Create app**. Name: `ISRC Copy`. Redirect URI: `http://127.0.0.1:3000/callback` (required by the form, but this app doesn't use it). Tick **Web API**. Save.
3. Open **Settings** and copy the **Client ID** and **Client secret**.

Visitors never log in with Spotify, so the "5 users" limit doesn't apply to them.

## Step 2: Run it locally

```bash
cp .env.example .env      # Windows: copy .env.example .env
# edit .env and paste your ID and secret
npm run dev               # open http://127.0.0.1:3000
npm test                  # optional
```

| Variable | Required | Notes |
|---|---|---|
| `SPOTIFY_CLIENT_ID` | Yes | From the dashboard |
| `SPOTIFY_CLIENT_SECRET` | Yes | Server only. Never commit it. |
| `SPOTIFY_MARKET` | No | e.g. `LK`. Leave empty to see more versions. |
| `PORT` | No | Local server only |

## Step 3: Deploy for free

**Vercel (recommended):** push the project to GitHub without `.env`. On vercel.com, choose **Add New → Project** and import the repo. Keep the preset as **Other** with no build command. Add the environment variables, then click **Deploy**. If you change a variable later, redeploy.

**Netlify:** choose **Add new site → Import an existing project**. `netlify.toml` sets everything up. Add the environment variables, then deploy.

Afterwards, add your live URL as the **Website** in the Spotify app settings, and test on your phone.

## Spotify attribution

Every cover and result links back to the track on Spotify, and the footer credits Spotify. Download the official logo from <https://developer.spotify.com/documentation/design> and save it as `public/spotify-logo.png`. It appears automatically once the file exists.

The theme is a dark music-app look with a green accent, but it uses its own logo and name. Spotify's design guidelines say third-party apps must not look like an official Spotify product, so don't use Spotify's logo as your app icon or call the site "Spotify ...".

## Adding Sinhala and Tamil

Fill in the `si` and `ta` objects in `public/i18n.js` using the same keys as `en`. Then open `/?lang=si` or `/?lang=ta`. Any missing key falls back to English.

## Security

- The secret lives only in server code (`lib/`), never in `public/`.
- Results are rendered with `textContent`, and a strict CSP is set.
- If your secret is ever exposed, rotate (reset) it in the Spotify dashboard and redeploy.
