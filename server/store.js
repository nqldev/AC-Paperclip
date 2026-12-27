import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

/** One SQLite file. Each command is saved as one transaction. */
export function openStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, existsSync(join(dir, 'crewdeck.db')) ? 'crewdeck.db' : 'ac-paperclip.db'));
  // Exclusive: a second AC-Paperclip on the same data must fail, not start everything twice.
  db.exec(`PRAGMA locking_mode = EXCLUSIVE; PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS records (kind TEXT, id TEXT, company TEXT, json TEXT NOT NULL, PRIMARY KEY (kind, id)) WITHOUT ROWID;
    BEGIN IMMEDIATE; COMMIT;`);
  const put = db.prepare('INSERT INTO records VALUES (?, ?, ?, ?) ON CONFLICT (kind, id) DO UPDATE SET json = excluded.json');
  const del = db.prepare('DELETE FROM records WHERE kind = ? AND id = ?');
  return {
    load() {
      const data = {};
      for (const r of db.prepare('SELECT kind, id, json FROM records').all()) (data[r.kind] ??= {})[r.id] = JSON.parse(r.json);
      return data;
    },
    save(changes) {
      db.exec('BEGIN IMMEDIATE');
      try {
        for (const { kind, id, row } of changes) row ? put.run(kind, id, row.companyId || id, JSON.stringify(row)) : del.run(kind, id);
        db.exec('COMMIT');
      } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    close() { db.close(); },
  };
}
