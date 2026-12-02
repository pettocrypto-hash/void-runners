// A Cloudflare D1 stand-in on Node's built-in SQLite (node:sqlite, Node ≥ 22.13) – D1 is SQLite, so the
// leaderboard worker's SQL runs unchanged. For tests/lb-backend.test.mjs and tools/lb-dev-server.mjs;
// never part of the game or the deployed worker.
//   const DB = createD1(schemaSql)   → { prepare(sql).bind(...).first(col?) | .all() | .run(), batch([…]), raw }
import { DatabaseSync } from 'node:sqlite';

const conv = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const plain = (row) => (row ? { ...row } : null);

export function createD1(schemaSql, file = ':memory:') {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (schemaSql) db.exec(schemaSql);
  function prepare(sql) {
    const stmt = db.prepare(sql);
    const make = (params) => ({
      bind: (...args) => make(args.map(conv)),
      async first(col) {
        const row = plain(stmt.get(...params));
        if (!row) return null;
        return col ? (row[col] === undefined ? null : row[col]) : row;
      },
      async all() {
        return { success: true, results: stmt.all(...params).map(plain), meta: {} };
      },
      async run() {
        const info = stmt.run(...params);
        return { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } };
      },
    });
    return make([]);
  }
  return {
    prepare,
    async batch(stmts) {
      db.exec('BEGIN');
      try {
        const out = [];
        for (const s of stmts) out.push(await s.run());
        db.exec('COMMIT');
        return out;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
    raw: db,
  };
}
