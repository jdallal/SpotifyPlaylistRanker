const { getCachedPlaycount, setCachedPlaycount } = require("./db");
const { sleep } = require("./rateLimiter");

function getStatusCode(err) {
  if (!err) {
    return null;
  }
  return err.status || err.statusCode || null;
}

function getRetryAfterMs(target) {
  if (target && typeof target.retryAfterMs === "number") {
    return target.retryAfterMs;
  }
  const header =
    target?.headers?.get?.("retry-after") ||
    target?.headers?.get?.("Retry-After");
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

function extractIdFromUri(uri) {
  if (!uri) {
    return null;
  }
  const parts = uri.split(":");
  return parts.length === 3 ? parts[2] : null;
}

function extractTrackItems(payload) {
  const union =
    payload?.data?.albumUnion ||
    payload?.albumUnion ||
    payload?.data?.album ||
    payload?.album ||
    payload?.data?.data?.albumUnion ||
    payload?.data?.data?.album;

  if (!union || !union.tracks || !Array.isArray(union.tracks.items)) {
    return [];
  }
  return union.tracks.items;
}

async function fetchAlbumTrackMap(albumId, baseUrl, limiter) {
  const url = new URL("/getAlbum", baseUrl);
  url.searchParams.set("id", albumId);

  const response = await callWithRetry(limiter, async () => {
    const res = await fetch(url.toString());
    if (res.status === 429) {
      const wait = getRetryAfterMs(res) || 1000;
      const err = new Error("Rate limited by playcount API.");
      err.status = 429;
      err.retryAfterMs = wait;
      throw err;
    }
    if (!res.ok) {
      const err = new Error(`Playcount API error: ${res.status}`);
      err.status = res.status;
      throw err;
    }
    return res.json();
  });

  if (!response || response.success !== true) {
    const message = response && response.data ? response.data : "Playcount API error.";
    throw new Error(message);
  }

  const items = extractTrackItems(response.data);
  const trackMap = new Map();
  items.forEach((item) => {
    const track = item.track;
    if (!track) {
      return;
    }
    const playcount = Number(track.playcount);
    if (Number.isNaN(playcount)) {
      return;
    }
    const trackId = extractIdFromUri(track.uri);
    if (trackId) {
      trackMap.set(trackId, playcount);
    }
    const linkedUri = track.relinkingInformation?.linkedTrack?.uri;
    const linkedId = extractIdFromUri(linkedUri);
    if (linkedId) {
      trackMap.set(linkedId, playcount);
    }
  });

  return trackMap;
}

function createPlaycountService(options) {
  const albumCache = new Map();

  async function getAlbumMap(albumId) {
    if (albumCache.has(albumId)) {
      return albumCache.get(albumId);
    }
    try {
      const map = await fetchAlbumTrackMap(
        albumId,
        options.baseUrl,
        options.limiter
      );
      albumCache.set(albumId, map);
      return map;
    } catch (err) {
      albumCache.set(albumId, null);
      return null;
    }
  }

  async function rankTracksByPlaycount(tracks) {
    const seen = new Set();
    const ranked = [];
    const total = tracks.length;

    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i];
      const index = i + 1;

      if (seen.has(track.id)) {
        options.ui.logTrackStatus({
          index,
          total,
          track,
          status: "skipped"
        });
        continue;
      }
      seen.add(track.id);

      const cached = await getCachedPlaycount(options.db, track.id);
      if (cached) {
        if (cached.status === "error") {
          options.ui.logTrackStatus({
            index,
            total,
            track,
            status: "error"
          });
          continue;
        }
        const playcount = Number(cached.playcount);
        if (!Number.isFinite(playcount)) {
          options.ui.logTrackStatus({
            index,
            total,
            track,
            status: "error"
          });
          continue;
        }
        options.ui.logTrackStatus({
          index,
          total,
          track,
          status: "cached",
          playcount
        });
        ranked.push({ ...track, playcount });
        continue;
      }

      if (!track.albumId) {
        await setCachedPlaycount(options.db, {
          trackId: track.id,
          name: track.name,
          artist: track.artists.join(", "),
          playcount: null,
          status: "error",
          fetchedAt: Date.now()
        });
        options.ui.logTrackStatus({
          index,
          total,
          track,
          status: "error"
        });
        continue;
      }

      const albumMap = await getAlbumMap(track.albumId);
      if (!albumMap || !albumMap.has(track.id)) {
        await setCachedPlaycount(options.db, {
          trackId: track.id,
          name: track.name,
          artist: track.artists.join(", "),
          playcount: null,
          status: "error",
          fetchedAt: Date.now()
        });
        options.ui.logTrackStatus({
          index,
          total,
          track,
          status: "error"
        });
        continue;
      }

      const playcount = albumMap.get(track.id);
      await setCachedPlaycount(options.db, {
        trackId: track.id,
        name: track.name,
        artist: track.artists.join(", "),
        playcount,
        status: "ok",
        fetchedAt: Date.now()
      });
      options.ui.logTrackStatus({
        index,
        total,
        track,
        status: "fetched",
        playcount
      });
      ranked.push({ ...track, playcount });
    }

    ranked.sort((a, b) => {
      if (b.playcount !== a.playcount) {
        return b.playcount - a.playcount;
      }
      return a.position - b.position;
    });

    return ranked;
  }

  return {
    rankTracksByPlaycount
  };
}

module.exports = {
  createPlaycountService
};
