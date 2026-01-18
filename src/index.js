require("dotenv").config();

const path = require("path");
const { ensureAuth } = require("./auth");
const { createSpotifyService } = require("./spotify");
const { createPlaycountService } = require("./playcounts");
const { initDb, closeDb } = require("./db");
const { createLimiter } = require("./rateLimiter");
const ui = require("./ui");

function requireEnv(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

async function main() {
  const clientId = requireEnv("SPOTIFY_CLIENT_ID");
  const clientSecret = requireEnv("SPOTIFY_CLIENT_SECRET");
  const redirectUri =
    process.env.SPOTIFY_REDIRECT_URI || "http://localhost:8888/callback";
  const playcountBaseUrl =
    process.env.SP_PLAYCOUNT_BASE_URL || "https://api.t4ils.dev";

  const tokenPath = path.join("data", "auth.json");
  const dbPath = path.join("data", "playcounts.sqlite");

  const db = await initDb(dbPath);
  try {
    const spotifyApi = await ensureAuth({
      clientId,
      clientSecret,
      redirectUri,
      tokenPath
    });

    const spotifyLimiter = createLimiter({
      minDelayMs: 250,
      maxConcurrent: 1
    });

    const playcountLimiter = createLimiter({
      minDelayMs: 600,
      maxConcurrent: 1
    });

    const spotify = createSpotifyService(spotifyApi, spotifyLimiter);
    const playcounts = createPlaycountService({
      db,
      baseUrl: playcountBaseUrl,
      limiter: playcountLimiter,
      ui
    });

    const playlists = await spotify.listUserPlaylists();
    if (playlists.length === 0) {
      ui.logInfo("No playlists found.");
      return;
    }

    ui.renderPlaylistList(playlists);
    const selected = await ui.promptSelectPlaylist(playlists);
    ui.logInfo(`Selected: ${selected.name}`);

    const tracks = await spotify.getAllPlaylistTracks(selected.id);
    if (tracks.length === 0) {
      ui.logInfo("No playable tracks found in that playlist.");
      return;
    }

    ui.logInfo(`Looking up playcounts for ${tracks.length} tracks...`);
    const ranked = await playcounts.rankTracksByPlaycount(tracks);
    if (ranked.length === 0) {
      ui.logInfo("No tracks with playcounts were found.");
      return;
    }

    ui.logInfo(`Creating ranked playlist with ${ranked.length} tracks...`);
    const newPlaylistId = await spotify.createRankedPlaylist(selected);
    await spotify.addTracksInBatches(newPlaylistId, ranked);
    ui.logInfo(`Done. Created playlist: ${selected.name} - Ranked`);
  } finally {
    await closeDb(db);
  }
}

main().catch((err) => {
  console.error("Error:", err.message || err);
  process.exitCode = 1;
});
