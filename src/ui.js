const prompts = require("prompts");

function renderPlaylistList(playlists) {
  console.log("Playlists:");
  playlists.forEach((playlist, index) => {
    const count = playlist.trackCount != null ? ` (${playlist.trackCount} tracks)` : "";
    console.log(`${index + 1}. ${playlist.name}${count}`);
  });
  console.log("");
}

async function promptSelectPlaylist(playlists) {
  const response = await prompts(
    {
      type: "number",
      name: "index",
      message: "Select a playlist by number",
      validate: (value) => {
        if (!Number.isInteger(value)) {
          return "Enter a whole number.";
        }
        if (value < 1 || value > playlists.length) {
          return `Enter a number between 1 and ${playlists.length}.`;
        }
        return true;
      }
    },
    {
      onCancel: () => {
        console.log("Cancelled.");
        process.exit(0);
      }
    }
  );

  return playlists[response.index - 1];
}

function logTrackStatus(info) {
  const prefix = `[${info.index}/${info.total}]`;
  const artist = info.track.artists.join(", ");
  const name = `${info.track.name} - ${artist}`;
  let suffix = "";

  if (info.status === "cached") {
    suffix = `(cached) ${info.playcount}`;
  } else if (info.status === "fetched") {
    suffix = `${info.playcount}`;
  } else if (info.status === "error") {
    suffix = "skipped (lookup error)";
  } else if (info.status === "skipped") {
    suffix = "skipped";
  }

  console.log(`${prefix} ${name} - ${suffix}`);
}

function logInfo(message) {
  console.log(message);
}

module.exports = {
  renderPlaylistList,
  promptSelectPlaylist,
  logTrackStatus,
  logInfo
};
