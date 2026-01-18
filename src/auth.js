const http = require("http");
const fs = require("fs/promises");
const path = require("path");
const SpotifyWebApi = require("spotify-web-api-node");

const SCOPES = [
  "playlist-read-private",
  "playlist-read-collaborative",
  "playlist-modify-private",
  "playlist-modify-public"
];

async function loadTokens(tokenPath) {
  try {
    const raw = await fs.readFile(tokenPath, "utf8");
    return JSON.parse(raw);
  } catch (err) {
    if (err.code === "ENOENT") {
      return null;
    }
    throw err;
  }
}

async function saveTokens(tokenPath, tokens) {
  await fs.mkdir(path.dirname(tokenPath), { recursive: true });
  await fs.writeFile(tokenPath, JSON.stringify(tokens, null, 2), "utf8");
}

function isExpired(tokens) {
  if (!tokens || !tokens.expiresAt) {
    return true;
  }
  return Date.now() >= tokens.expiresAt - 60 * 1000;
}

async function waitForAuthCode(redirectUri, expectedState) {
  const redirectUrl = new URL(redirectUri);

  return new Promise((resolve, reject) => {
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, redirectUri);
      if (url.pathname !== redirectUrl.pathname) {
        res.statusCode = 404;
        res.end("Not found.");
        return;
      }

      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const error = url.searchParams.get("error");

      if (error) {
        res.statusCode = 400;
        res.end("Authentication failed. Check the CLI for details.");
        server.close();
        reject(new Error(error));
        return;
      }

      if (!code) {
        res.statusCode = 400;
        res.end("Missing code.");
        server.close();
        reject(new Error("Missing code in callback."));
        return;
      }

      if (expectedState && state !== expectedState) {
        res.statusCode = 400;
        res.end("State mismatch.");
        server.close();
        reject(new Error("State mismatch."));
        return;
      }

      res.statusCode = 200;
      res.end("Authentication complete. You can close this window.");
      server.close();
      resolve(code);
    });

    const port =
      redirectUrl.port !== ""
        ? Number(redirectUrl.port)
        : redirectUrl.protocol === "https:"
          ? 443
          : 80;
    server.on("error", (err) => reject(err));
    server.listen(port, redirectUrl.hostname);
  });
}

async function ensureAuth(config) {
  const spotifyApi = new SpotifyWebApi({
    clientId: config.clientId,
    clientSecret: config.clientSecret,
    redirectUri: config.redirectUri
  });

  const tokens = await loadTokens(config.tokenPath);
  if (tokens) {
    spotifyApi.setAccessToken(tokens.accessToken);
    if (tokens.refreshToken) {
      spotifyApi.setRefreshToken(tokens.refreshToken);
    }
  }

  if (tokens && !isExpired(tokens)) {
    return spotifyApi;
  }

  if (tokens && tokens.refreshToken) {
    try {
      const refreshed = await spotifyApi.refreshAccessToken();
      const updated = {
        accessToken: refreshed.body.access_token,
        refreshToken: tokens.refreshToken,
        expiresAt: Date.now() + refreshed.body.expires_in * 1000
      };
      spotifyApi.setAccessToken(updated.accessToken);
      await saveTokens(config.tokenPath, updated);
      return spotifyApi;
    } catch (err) {
      // Fall back to full auth flow.
    }
  }

  const state = Math.random().toString(36).slice(2);
  const authUrl = spotifyApi.createAuthorizeURL(SCOPES, state, true);

  console.log("Open this URL in your browser to authorize:");
  console.log(authUrl);

  const code = await waitForAuthCode(config.redirectUri, state);
  const grant = await spotifyApi.authorizationCodeGrant(code);
  const newTokens = {
    accessToken: grant.body.access_token,
    refreshToken: grant.body.refresh_token,
    expiresAt: Date.now() + grant.body.expires_in * 1000
  };
  spotifyApi.setAccessToken(newTokens.accessToken);
  spotifyApi.setRefreshToken(newTokens.refreshToken);
  await saveTokens(config.tokenPath, newTokens);

  return spotifyApi;
}

module.exports = {
  ensureAuth
};
