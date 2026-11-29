import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

const currentVersion = 3;
const readSql = (name) => readFileSync(new URL(name, import.meta.url), 'utf8');

export function openDatabase(file) {
  if (file !== ':memory:') mkdirSync(dirname(resolve(file)), { recursive: true });
  const db = new DatabaseSync(file);
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL');
    db.exec('BEGIN IMMEDIATE');
    try {
      const version = db.prepare('PRAGMA user_version').get().user_version;
      if (version > currentVersion)
        throw new Error('Версия SQLite новее, чем поддерживает эта сборка «Витка».');
      if (version === 0) {
        db.exec(readSql('001.sql'));
        db.exec(readSql('seed.sql'));
      }
      if (version < 2) db.exec(readSql('002.sql'));
      if (version < 3) db.exec(readSql('003.sql'));
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
    return db;
  } catch (error) {
    db.close();
    throw error;
  }
}
