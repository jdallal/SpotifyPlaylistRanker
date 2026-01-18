const { sleep } = require("./rateLimiter");

function getStatusCode(err) {
  if (!err) {
    return null;
  }
  return err.statusCode || err.status || err?.body?.error?.status || null;
}

function getRetryAfterMs(err) {
  const header =
    err?.headers?.["retry-after"] ||
    err?.headers?.["Retry-After"] ||
    err?.body?.error?.retry_after;
  if (!header) {
    return null;
  }
  const value = Number(header);
  if (Number.isNaN(value)) {
    return null;
  }
  return value * 1000;
}

async function callWithRetry(limiter, fn, maxRetries = 3) {
  let attempt = 0;
  while (true) {
    try {
      return await limiter.schedule(fn);
    } catch (err) {
      const status = getStatusCode(err);
      if (status === 429 && attempt < maxRetries) {
        const wait = getRetryAfterMs(err) || 1000;
        await sleep(wait);
        attempt += 1;
        continue;
      }
      throw err;
    }
  }
}

function createSpotifyService(spotifyApi, limiter) {
  async function listUserPlaylists() {
    const playlists = [];
    let offset = 0;
    const limit = 50;

    while (true) {
      const response = await callWithRetry(limiter, () =>
        spotifyApi.getUserPlaylists({ limit, offset })
      );
      const items = response.body.items || [];
      playlists.push(
        ...items.map((item) => ({
          id: item.id,
          name: item.name,
          public: item.public,
          trackCount: item.tracks ? item.tracks.total : null
        }))
      );
      if (items.length < limit) {
        break;
      }
      offset += limit;
    }

    return playlists;
  }

  async function getAllPlaylistTracks(playlistId) {
    const tracks = [];
    let offset = 0;
    const limit = 100;

    while (true) {
      const response = await callWithRetry(limiter, () =>
        spotifyApi.getPlaylistTracks(playlistId, { limit, offset })
      );
      const items = response.body.items || [];
      items.forEach((item, index) => {
        const track = item.track;
        if (!track || !track.id || item.is_local || track.is_local) {
          return;
        }
        tracks.push({
          id: track.id,
          name: track.name || "Unknown",
          artists: (track.artists || []).map((artist) => artist.name),
          albumId: track.album ? track.album.id : null,
          uri: track.uri,
          position: offset + index
        });
      });

      if (items.length < limit) {
        break;
      }
      offset += limit;
    }

    return tracks;
  }

  async function createRankedPlaylist(original) {
    const name = `${original.name} - Ranked`;
    const created = await callWithRetry(limiter, () =>
      spotifyApi.createPlaylist(name, {
        public: original.public === true,
        description: `Ranked by play count from "${original.name}".`
      })
    );
    return created.body.id;
  }

  async function addTracksInBatches(playlistId, tracks) {
    const uris = tracks.map((track) => track.uri).filter(Boolean);
    const batchSize = 100;
    for (let i = 0; i < uris.length; i += batchSize) {
      const batch = uris.slice(i, i + batchSize);
      await callWithRetry(limiter, () =>
        spotifyApi.addTracksToPlaylist(playlistId, batch)
      );
    }
  }

  return {
    listUserPlaylists,
    getAllPlaylistTracks,
    createRankedPlaylist,
    addTracksInBatches
  };
}

module.exports = {
  createSpotifyService
};
