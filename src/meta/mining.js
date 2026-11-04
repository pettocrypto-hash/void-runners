// Offline mining bot (ARCHITECTURE §14.1, §14.5): collects CONFIG.mining.rate[level] credits per hour
// (level = shop upgrade 'mining', no effect inside a run), also while the game is closed; the storage
// is full after mining.capHours hours. Collected in the menu. Clock rules: mining.lastAt only ever
// moves forward – a clock turned back yields nothing for that gap (and nothing until the clock has
// passed the last collection again), a jump forward is capped by the storage. A new level counts for
// the whole stored time (buying the upgrade fills the storage faster right away). Pure: mutates only
// the profile passed in, no DOM, no clock (`now` in ms).
//
//   miningStatus(profile, now) → { amount, rate, capacity, fullInMs, level, pct, full, paused,
//                                  elapsedMs, capMs }
//        amount = ⌊rate × stored hours⌋ (stored = now − lastAt, 0..capHours h); capacity = rate ×
//        capHours; pct whole % of the capacity (100 only when full); paused = the clock is behind
//        lastAt; lastAt 0 (never started) → nothing stored yet
//   claimMining(profile, now) → amount   credited via rewards.grantReward; lastAt moves on by the time
//        those credits took (the fraction of the next credit stays), to now when the storage was
//        full; never backwards. Nothing stored → 0 and nothing changes (a never-started bot starts now)
//   miningRate(level) → credits / h · miningLevel(profile) → 0..max
import { CONFIG } from '../config.js';
import { HOUR_MS } from '../core/time.js';
import { touchClock } from './profile.js';
import { grantReward } from './rewards.js';
import { upgradeLevel } from './shop.js';

const MAX_TIME_MS = 8.64e15;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function capHours() {
  const n = Number(isObj(CONFIG.mining) ? CONFIG.mining.capHours : NaN);
  return Number.isFinite(n) && n > 0 ? Math.min(24 * 365, n) : 8;
}

export function miningRate(level) {
  const rates = isObj(CONFIG.mining) && Array.isArray(CONFIG.mining.rate) ? CONFIG.mining.rate : [];
  if (!rates.length) return 0;
  const l = Number.isInteger(level) && level > 0 ? Math.min(rates.length - 1, level) : 0;
  const r = Number(rates[l]);
  return Number.isFinite(r) && r > 0 ? r : 0;
}

export function miningLevel(profile) {
  return upgradeLevel(profile, 'mining');
}

function timeOf(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_TIME_MS, Math.floor(v)) : 0;
}

function lastAtOf(profile) {
  return isObj(profile) && isObj(profile.mining) ? timeOf(profile.mining.lastAt) : 0;
}

export function miningStatus(profile, now) {
  const level = miningLevel(profile);
  const rate = miningRate(level);
  const capMs = Math.round(capHours() * HOUR_MS);
  const capacity = Math.floor(rate * capHours() + 1e-9);
  const t = timeOf(now);
  const lastAt = lastAtOf(profile);
  const elapsedMs = lastAt > 0 && t > lastAt ? Math.min(capMs, t - lastAt) : 0;
  const full = lastAt > 0 && elapsedMs >= capMs;
  const amount = full ? capacity : Math.floor((rate * elapsedMs) / HOUR_MS + 1e-9);
  return {
    amount,
    rate,
    capacity,
    fullInMs: full ? 0 : capMs - elapsedMs,
    level,
    pct: full ? 100 : capacity > 0 ? Math.min(99, Math.floor((amount * 100) / capacity)) : 0,
    full,
    paused: lastAt > 0 && t < lastAt,
    elapsedMs,
    capMs,
  };
}

export function claimMining(profile, now) {
  if (!isObj(profile)) return 0;
  const t = timeOf(now);
  if (!isObj(profile.mining)) profile.mining = { lastAt: 0 };
  touchClock(profile, t);
  const lastAt = lastAtOf(profile);
  if (lastAt <= 0) {
    profile.mining.lastAt = t; // never started: the bot starts now
    return 0;
  }
  const st = miningStatus(profile, t);
  if (st.amount <= 0) return 0; // keeps the started fraction (no reset by impatient taps)
  const g = grantReward(profile, { credits: st.amount }, t);
  // move on by exactly the time the paid credits took (rounded up: never pays a credit twice)
  profile.mining.lastAt = st.full ? t : Math.min(t, lastAt + Math.ceil((st.amount * HOUR_MS) / st.rate));
  return g.credits;
}
