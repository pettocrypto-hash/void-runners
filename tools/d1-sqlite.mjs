// A Cloudflare D1 stand-in on Node's built-in SQLite (node:sqlite, Node ≥ 22.13) – D1 is SQLite, so the
// leaderboard worker's SQL runs unchanged. For tests/lb-backend.test.mjs and tools/lb-dev-server.mjs;
// never part of the game or the deployed worker.
//   const DB = createD1(schemaSql)   → { prepare(sql).bind(...).first(col?) | .all() | .run(), batch([…]), raw }
//   schemaSql()                       → backend/schema.sql and every backend/migrations/*.sql in order
//   createD1(sql, file, { onStatement }) – a meter for the free quota (2.0.1 audit): after each
//     statement onStatement({ sql, params, rows, written, changed }) – rows: what it returned;
//     written: the rows D1 bills as written (each changed row once, plus once per index it changes –
//     D1 counts an index entry as a row), triggers included; changed: the rows themselves. Rows read
//     cannot be seen from outside SQLite: the quota test derives them from the statement and the data
//     (tests/lb-backend.test.mjs).
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';

const conv = (v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v);
const plain = (row) => (row ? { ...row } : null);

/** The database as deployed: schema.sql, then the migrations (backend/README.md, in this order). */
export function schemaSql() {
  const dir = new URL('../backend/migrations/', import.meta.url);
  const files = readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
  return [readFileSync(new URL('../backend/schema.sql', import.meta.url), 'utf8'), ...files.map((f) => readFileSync(new URL(f, dir), 'utf8'))].join('\n');
}

export function createD1(schemaSql, file = ':memory:', opts = {}) {
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (schemaSql) db.exec(schemaSql);
  const onStatement = opts && typeof opts.onStatement === 'function' ? opts.onStatement : null;
  const indexes = new Map(); // table → [{ cols: Set }] of the indexes D1 writes besides the table row

  function tableIndexes(table) {
    if (!indexes.has(table)) {
      const info = db.prepare('SELECT wr FROM pragma_table_list WHERE name = ?').get(table);
      const withoutRowid = !!(info && info.wr);
      const list = [];
      for (const ix of db.prepare('SELECT name, origin FROM pragma_index_list(?)').all(table)) {
        if (withoutRowid && ix.origin === 'pk') continue; // the table itself
        list.push({ cols: new Set(db.prepare('SELECT name FROM pragma_index_info(?)').all(ix.name).map((c) => c.name)) });
      }
      const cols = db.prepare('SELECT name FROM pragma_table_info(?) ORDER BY cid').all(table).map((c) => c.name);
      indexes.set(table, { list, cols });
    }
    return indexes.get(table);
  }

  /**
   * Rows written by a changeset (sqlite3session format): INSERT / DELETE = 1 + every index, UPDATE =
   * 1 + the indexes of a changed column → { written, changed (rows) }.
   */
  function writtenBy(cs) {
    let p = 0;
    let n = 0;
    let changedRows = 0;
    const varint = () => {
      let v = 0;
      for (let i = 0; i < 9; i++) {
        const b = cs[p++];
        if (i === 8) return v * 256 + b;
        v = v * 128 + (b & 0x7f);
        if (!(b & 0x80)) return v;
      }
      return v;
    };
    const value = () => {
      const t = cs[p++];
      if (t === 1 || t === 2) p += 8;
      else if (t === 3 || t === 4) {
        const len = varint(); // first: varint() moves p past the length itself
        p += len;
      }
      return t !== 0; // 0: undefined (unchanged column of an UPDATE)
    };
    while (p < cs.length) {
      if (cs[p++] !== 0x54) throw new Error('d1-sqlite: unknown changeset');
      const nCol = varint();
      p += nCol;
      let end = p;
      while (cs[end] !== 0) end++;
      const table = Buffer.from(cs.subarray(p, end)).toString('utf8');
      p = end + 1;
      const { list, cols } = tableIndexes(table);
      while (p < cs.length && cs[p] !== 0x54) {
        const op = cs[p++];
        p++; // indirect
        changedRows++;
        if (op === 23) {
          for (let i = 0; i < nCol; i++) value(); // old values
          const changed = new Set();
          for (let i = 0; i < nCol; i++) if (value()) changed.add(cols[i]);
          n += 1 + list.filter((ix) => [...ix.cols].some((c) => changed.has(c))).length;
        } else {
          for (let i = 0; i < nCol; i++) value();
          n += 1 + list.length;
        }
      }
    }
    return { written: n, changed: changedRows };
  }

  function metered(sql, params, exec) {
    if (!onStatement) return exec().value;
    const session = db.createSession();
    let out;
    try {
      out = exec();
    } finally {
      const cs = session.changeset();
      session.close();
      const rows = out && Array.isArray(out.rows) ? out.rows : [];
      onStatement({ sql, params, rows, ...(cs.length ? writtenBy(cs) : { written: 0, changed: 0 }) });
    }
    return out.value;
  }

  function prepare(sql) {
    const stmt = db.prepare(sql);
    const make = (params) => ({
      bind: (...args) => make(args.map(conv)),
      async first(col) {
        const row = metered(sql, params, () => {
          const r = plain(stmt.get(...params));
          return { rows: r ? [r] : [], value: r };
        });
        if (!row) return null;
        return col ? (row[col] === undefined ? null : row[col]) : row;
      },
      async all() {
        const results = metered(sql, params, () => {
          const rows = stmt.all(...params).map(plain);
          return { rows, value: rows };
        });
        return { success: true, results, meta: {} };
      },
      async run() {
        return metered(sql, params, () => {
          const info = stmt.run(...params);
          return { rows: [], value: { success: true, meta: { changes: Number(info.changes), last_row_id: Number(info.lastInsertRowid) } } };
        });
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
