import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
import { createHash, randomBytes, scrypt } from 'node:crypto'

export const directory = resolve(process.env.DATA_DIR || 'data')
export const random = () => randomBytes(32).toString('base64url')
export const digest = (s: string) => createHash('sha256').update(s).digest('hex')
export const passwordKey = (password: string, salt: string) => new Promise<Buffer>((resolve, reject) =>
  scrypt(password, salt, 64, { N: 131072, r: 8, p: 1, maxmem: 192 * 1024 * 1024 }, (err, key) => err ? reject(err) : resolve(key))
)

export function database() {
  mkdirSync(directory, { recursive: true, mode: 0o700 })
  const db = new DatabaseSync(resolve(directory, 'lunadeck.sqlite'))
  db.exec(`
    PRAGMA journal_mode=WAL;
    PRAGMA busy_timeout=3000;
    PRAGMA foreign_keys=ON;
    CREATE TABLE IF NOT EXISTS account (id INTEGER PRIMARY KEY CHECK (id=1), salt TEXT NOT NULL, hash TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT, token TEXT NOT NULL UNIQUE,
      kind TEXT NOT NULL CHECK(kind IN ('web','android')), name TEXT NOT NULL,
      created INTEGER NOT NULL, used INTEGER NOT NULL, expires INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pairing (
      owner INTEGER PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
      invite TEXT NOT NULL UNIQUE, expires INTEGER NOT NULL, claim TEXT UNIQUE, code TEXT, device TEXT, approved INTEGER DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS tasks (
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, done INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS links (
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, url TEXT NOT NULL UNIQUE
    );
    CREATE TABLE IF NOT EXISTS modules (name TEXT PRIMARY KEY, enabled INTEGER NOT NULL);
  `)
  return db
}
