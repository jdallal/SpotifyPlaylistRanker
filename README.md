# Spotify Playlist Ranker (MVP)

CLI tool that clones a playlist into a new sibling playlist sorted by play count (highest to lowest) using the `sp-playcount` API. Tracks that return a playcount error are skipped and cached to avoid repeat lookups.

## Requirements
- Node.js 18+
- A Spotify developer app (Client ID + Client Secret)

## Setup
1. Create a Spotify app at https://developer.spotify.com/dashboard
2. Add a redirect URI (default used here): `http://localhost:8888/callback`
3. Create a `.env` file (or export env vars):
   - `SPOTIFY_CLIENT_ID=...`
   - `SPOTIFY_CLIENT_SECRET=...`
   - `SPOTIFY_REDIRECT_URI=http://localhost:8888/callback`
   - `SP_PLAYCOUNT_BASE_URL=https://api.t4ils.dev` (optional override)

## Install
```bash
npm install
```

## Run
```bash
npm start
```

## What it does
- Starts a local OAuth redirect server and prompts you to log in.
- Lists your playlists in a numbered CLI list.
- After selection, fetches every track and looks up play counts.
- Caches play counts in SQLite at `./data/playcounts.sqlite`.
- Caches OAuth tokens in `./data/auth.json`.
- Creates a new playlist named `<Original Name> - Ranked` and adds tracks in ranked order.

## Notes
- Tracks that fail playcount lookup are skipped and stored as an error in the cache.
- API calls are rate-limited and batched to minimize 429s.
- `SP_PLAYCOUNT_BASE_URL` should point at a deployed `sp-playcount` service that supports the `/getAlbum` endpoint.
