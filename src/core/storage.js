// Generic versioned save storage (ARCHITECTURE §13.3). One JSON document under `key`, migrations,
// a backup of the last good state and an in-memory fallback. Knows nothing about game content
// (src/meta/profile.js wires it for the player profile). Never throws on storage problems: a missing,
// disabled or full localStorage (Safari private mode, quota exceeded, blocked site data) keeps the
// game running in memory and is reported via onError. Touches only the injected backend: no DOM, no
// window, no Date.
//
//   createStorage({ key, backupKey = key + '.bak', version, migrate(raw, fromVersion) → data,
//                   defaults() → data, legacy?() → data | null, backend = globalThis.localStorage,
//                   debounceMs = 400, onError?(err) })
//     → { load() → { data, source: 'main' | 'backup' | 'legacy' | 'new', migratedFrom: n | null,
//                    error: string | null },
//         save(data) → boolean     writes the main key now (replaces a pending saveSoon)
//         saveSoon(data)           debounced save (purchases, selection, settings)
//         flush() → boolean        runs a pending saveSoon now (pagehide / visibilitychange hidden);
//                                  false = the newest state is not persisted (write failed)
//         clear()                  debug: deletes main, backup and corrupt keys
//         changedElsewhere() → boolean   another window wrote / removed the main key since this
//                                  instance last loaded or saved it (then load() again first)
//         pending, available       getters: saveSoon waiting / last write worked
//         backend, key, backupKey, corruptKey }
//   getDefaultBackend() → globalThis.localStorage | null   (guarded: the access itself may throw)
//
// load(): main key → on failure (missing, not JSON, not an object, migrate throws or returns no
// object) backup key → legacy() → defaults(). migrate(raw, fromVersion) runs for every loaded
// document, also for the current version (normalisation); fromVersion = raw.version (missing or
// invalid → 0). migratedFrom = the stored version if it was older than `version`, else null (a newer
// version is passed through untouched, never wiped). The first successful main load of a session
// copies that exact string to the backup key (the backup is always the last state that loaded
// fine). When no backup exists yet (fresh install: nothing has loaded this session), the first
// successful save seeds it. Unreadable content is kept under key + '.corrupt' (the first one
// found per load). A state recovered from the backup or imported via legacy() is written to the
// main key right away.
// `error` is a technical (English) description for logs, null when nothing went wrong.
//
// onError(err): err.code = 'unavailable' (no backend; reported by the first load() already)
// | 'write' (setItem threw: quota, private mode) | 'read' (getItem threw) | 'serialize' (data not
// JSON-serialisable). Called once per failure streak (first failure after a working write), so the
// UI can show one toast „Speichern nicht möglich". Values that could not be written stay in memory
// for this session: a later load() still returns the newest data. A main-key write that hits the
// quota drops the '.corrupt' copy (diagnostics only) and retries once before it counts as failed.

import { clearTimer, setTimer } from './timers.js';

/** globalThis.localStorage if usable, else null (accessing it throws when site data is blocked). */
export function getDefaultBackend() {
  try {
    const ls = globalThis.localStorage;
    return isBackend(ls) ? ls : null;
  } catch {
    return null;
  }
}

function isBackend(b) {
  return !!b && typeof b.getItem === 'function' && typeof b.setItem === 'function' && typeof b.removeItem === 'function';
}

function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

/** Stored document version: finite number (or numeric string) ≥ 0, floored; anything else → 0. */
function versionOf(raw) {
  const r = raw.version;
  const v = typeof r === 'number' ? r : typeof r === 'string' && r.trim() !== '' ? Number(r) : NaN;
  return Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

function errText(e) {
  if (e && typeof e === 'object') return String(e.name || 'Error') + (e.message ? ': ' + e.message : '');
  return String(e);
}

function makeError(code, message, cause) {
  const err = new Error(message);
  err.code = code;
  if (cause !== undefined && cause !== null) err.cause = cause;
  return err;
}

export function createStorage(opts) {
  const o = opts && typeof opts === 'object' ? opts : {};
  const key = typeof o.key === 'string' && o.key ? o.key : '';
  if (!key) throw new TypeError('createStorage: options.key is required');
  const backupKey = typeof o.backupKey === 'string' && o.backupKey ? o.backupKey : key + '.bak';
  const corruptKey = key + '.corrupt';
  const version = Number.isFinite(o.version) ? Math.floor(o.version) : 0;
  const migrate = typeof o.migrate === 'function' ? o.migrate : (raw) => raw;
  const defaults = typeof o.defaults === 'function' ? o.defaults : () => ({ version });
  const legacy = typeof o.legacy === 'function' ? o.legacy : null;
  const debounceMs = Number.isFinite(o.debounceMs) ? Math.max(0, o.debounceMs) : 400;
  const onError = typeof o.onError === 'function' ? o.onError : null;
  const backend = o.backend !== undefined ? (isBackend(o.backend) ? o.backend : null) : getDefaultBackend();

  const mem = new Map(); // key → string the backend refused this session (newer than the backend's copy)
  let failing = false; // inside a failure streak (onError already called)
  let lastOk = true; // result of the latest main-key write
  let backedUp = false; // backup copy made this session (or the backup itself loaded fine)
  let backupMissing = false; // load() found no usable backup: the next good save seeds it
  let hasPending = false;
  let pendingData = null;
  let timer = null;
  let known = null; // main-key text as this instance last loaded or wrote it (null = no main key)
  let tracked = false; // load() ran: `known` is meaningful

  function report(code, message, cause) {
    if (failing) return;
    failing = true;
    if (!onError) return;
    try {
      onError(makeError(code, message, cause));
    } catch {
      // a throwing listener must never break saving
    }
  }

  function read(k) {
    if (mem.has(k)) return mem.get(k);
    if (!backend) return null;
    try {
      const v = backend.getItem(k);
      return typeof v === 'string' ? v : null;
    } catch (e) {
      report('read', 'storage read failed: ' + errText(e), e);
      return null;
    }
  }

  function write(k, text) {
    if (!backend) {
      mem.set(k, text);
      report('unavailable', 'no storage backend: keeping the save in memory', null);
      return false;
    }
    try {
      backend.setItem(k, text);
    } catch (e) {
      // Quota: the kept corrupt copy is only a diagnostic aid – drop it and try once more.
      if (!(k === key && dropCorrupt() && tryWrite(k, text))) {
        mem.set(k, text);
        report('write', 'storage write failed: ' + errText(e), e);
        return false;
      }
    }
    mem.delete(k);
    failing = false;
    return true;
  }

  function tryWrite(k, text) {
    try {
      backend.setItem(k, text);
      return true;
    } catch {
      return false;
    }
  }

  /** Removes the corrupt copy if there is one (frees quota). true = something was removed. */
  function dropCorrupt() {
    try {
      if (backend.getItem(corruptKey) === null) return false;
      backend.removeItem(corruptKey);
      return true;
    } catch {
      return false;
    }
  }

  /** Best-effort write for backup / corrupt copies: no memory fallback, no error report. */
  function writeQuiet(k, text) {
    if (!backend) return;
    try {
      backend.setItem(k, text);
    } catch {
      // quota: the copy is a bonus, the main save reports its own failures
    }
  }

  function remove(k) {
    mem.delete(k);
    if (!backend) return;
    try {
      backend.removeItem(k);
    } catch {
      // nothing to do
    }
  }

  /** Parses + migrates one stored string → { data, from } | { error }. */
  function decode(text) {
    let raw;
    try {
      raw = JSON.parse(text);
    } catch {
      return { error: 'invalid JSON' };
    }
    if (!isPlainObject(raw)) return { error: 'not an object' };
    const from = versionOf(raw);
    let data;
    try {
      data = migrate(raw, from);
    } catch (e) {
      return { error: 'migration failed (' + errText(e) + ')' };
    }
    if (!isPlainObject(data)) return { error: 'migration returned no object' };
    return { data, from };
  }

  function result(data, source, from, errors) {
    return {
      data,
      source,
      migratedFrom: from !== null && from < version ? from : null,
      error: errors.length ? errors.join('; ') : null,
    };
  }

  function load() {
    cancelPending(); // the caller adopts the loaded state: a pending saveSoon of the old object is obsolete
    const errors = [];
    if (!backend) {
      errors.push('no storage backend');
      report('unavailable', 'no storage backend: the save lives in memory only', null);
    }
    let corruptKept = false;
    const keepCorrupt = (text) => {
      if (corruptKept) return;
      corruptKept = true;
      writeQuiet(corruptKey, text);
    };

    const mainText = read(key);
    tracked = true;
    known = mainText;
    if (mainText !== null) {
      const r = decode(mainText);
      if (r.data) {
        if (!backedUp) {
          backedUp = true;
          backupMissing = false;
          writeQuiet(backupKey, mainText);
        }
        return result(r.data, 'main', r.from, errors);
      }
      errors.push('main: ' + r.error);
      keepCorrupt(mainText);
    }

    const backupText = read(backupKey);
    if (backupText !== null) {
      const r = decode(backupText);
      if (r.data) {
        backedUp = true;
        backupMissing = false;
        if (mainText === null) errors.push('main: missing');
        save(r.data); // repair the main key right away
        return result(r.data, 'backup', r.from, errors);
      }
      errors.push('backup: ' + r.error);
      keepCorrupt(backupText);
    }
    backupMissing = true;

    if (legacy) {
      let raw = null;
      try {
        raw = legacy();
      } catch (e) {
        errors.push('legacy: ' + errText(e));
      }
      if (isPlainObject(raw)) {
        const from = versionOf(raw);
        try {
          const data = migrate(raw, from);
          if (isPlainObject(data)) {
            save(data); // the import happens once: from now on the main key exists
            return result(data, 'legacy', from, errors);
          }
          errors.push('legacy: migration returned no object');
        } catch (e) {
          errors.push('legacy: migration failed (' + errText(e) + ')');
        }
      }
    }

    return result(defaults(), 'new', null, errors);
  }

  function cancelPending() {
    if (timer !== null) {
      clearTimer(timer);
      timer = null;
    }
    hasPending = false;
    pendingData = null;
  }

  function save(data) {
    cancelPending(); // this write carries the newest state
    let text;
    try {
      text = JSON.stringify(data);
    } catch (e) {
      text = undefined;
      report('serialize', 'save data is not serialisable: ' + errText(e), e);
      lastOk = false;
      return false;
    }
    if (typeof text !== 'string') {
      report('serialize', 'save data is not serialisable', null);
      lastOk = false;
      return false;
    }
    lastOk = write(key, text);
    if (lastOk) known = text;
    // First session of a fresh install (or after both copies broke): nothing has loaded fine yet,
    // so the first good write seeds the missing backup – a later corrupt main key still recovers.
    // (save() before any load() only fills an empty backup slot, it never replaces one.)
    if (lastOk && (backupMissing || (!backedUp && read(backupKey) === null))) {
      backedUp = true;
      backupMissing = false;
      writeQuiet(backupKey, text);
    }
    return lastOk;
  }

  function flush() {
    if (!hasPending) return lastOk;
    return save(pendingData);
  }

  function onTimer() {
    timer = null;
    flush();
  }

  function saveSoon(data) {
    hasPending = true;
    pendingData = data;
    if (debounceMs <= 0 || typeof setTimeout !== 'function') {
      flush();
      return;
    }
    if (timer !== null) clearTimer(timer);
    timer = setTimer(onTimer, debounceMs);
  }

  function clear() {
    cancelPending();
    remove(key);
    remove(backupKey);
    remove(corruptKey);
    backedUp = false;
    backupMissing = true;
    lastOk = true;
    known = null;
  }

  /**
   * true = another tab / window of the same origin wrote (or removed) the main key since this
   * instance last loaded or saved it. Our own pending saveSoon does not count (not written yet);
   * neither does a write the backend refused (the newer copy lives in memory here).
   */
  function changedElsewhere() {
    if (!tracked || !backend || mem.has(key)) return false;
    let t;
    try {
      t = backend.getItem(key);
    } catch {
      return false;
    }
    return (typeof t === 'string' ? t : null) !== known;
  }

  return {
    load,
    save,
    saveSoon,
    flush,
    clear,
    changedElsewhere,
    get pending() {
      return hasPending;
    },
    get available() {
      return !!backend && !failing;
    },
    backend,
    key,
    backupKey,
    corruptKey,
  };
}
