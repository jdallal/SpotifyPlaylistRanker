const fs = require("fs/promises");
const path = require("path");
const sqlite3 = require("sqlite3");

function openDb(dbPath) {
  return new Promise((resolve, reject) => {
    const db = new sqlite3.Database(dbPath, (err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(db);
    });
  });
}

function run(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function onRun(err) {
      if (err) {
        reject(err);
        return;
      }
      resolve(this);
    });
  });
}

function get(db, sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(row);
    });
  });
}

async function initDb(dbPath) {
  await fs.mkdir(path.dirname(dbPath), { recursive: true });
  const db = await openDb(dbPath);
  await run(
    db,
    "CREATE TABLE IF NOT EXISTS playcounts (track_id TEXT PRIMARY KEY, name TEXT NOT NULL, artist TEXT NOT NULL, playcount INTEGER, status TEXT NOT NULL, fetched_at INTEGER NOT NULL)"
  );
  return db;
}

async function getCachedPlaycount(db, trackId) {
  const row = await get(
    db,
    "SELECT track_id, name, artist, playcount, status, fetched_at FROM playcounts WHERE track_id = ?",
    [trackId]
  );
  return row || null;
}

async function setCachedPlaycount(db, row) {
  await run(
    db,
    "INSERT OR REPLACE INTO playcounts (track_id, name, artist, playcount, status, fetched_at) VALUES (?, ?, ?, ?, ?, ?)",
    [
      row.trackId,
      row.name,
      row.artist,
      row.playcount,
      row.status,
      row.fetchedAt
    ]
  );
}

function closeDb(db) {
  return new Promise((resolve, reject) => {
    db.close((err) => {
      if (err) {
        reject(err);
        return;
      }
      resolve();
    });
  });
}

module.exports = {
  initDb,
  getCachedPlaycount,
  setCachedPlaycount,
  closeDb
};
