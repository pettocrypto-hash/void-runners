// Daily login bonus (ARCHITECTURE §14.1, §14.5): a 7-day cycle (CONFIG.login.rewards), cumulative –
// a missed day never resets it (no streak anxiety). One claim per LOCAL calendar day: claimable only
// when the local day of `now` is after the day of the last claim, so a clock turned back (or a flight
// westwards) never pays a day twice. Pure: mutates only the profile passed in, no DOM, no clock.
//
//   loginStatus(profile, now) → { claimable, dayInCycle (1..7), claims, today, nextInMs, nextInText,
//        rewards: [{ day, credits, passXp, claimed, today, text }] }
//        dayInCycle = the field for today (claimable: the next one, else the one claimed last);
//        claimed = fields of the current cycle already taken; nextInMs = 0 when claimable, else time
//        until the next claim (next local midnight; later when the clock is behind the last claim)
//   claimLogin(profile, now) → { ok, reward: { credits, passXp } | null, dayInCycle, achievements }
//        reward granted via rewards.grantReward; login.lastDay = today, login.claims + 1,
//        stats.loginClaims + 1; achievements = newly unlocked ones (e.g. 'Hole 7 Tagesboni ab')
//   loginReward(index, profile?) → { credits, passXp }   0-based field of the cycle; with a profile the credits
//        are what it is paid (2.1: × the factor of its highest zone, shop.zoneReward), without one the table's
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import { DAY_MS, dayIndex, dayKey, formatCountdown, isDayKey, msUntilNextDay } from '../core/time.js';
import { checkAchievements } from './achievements.js';
import { touchClock } from './profile.js';
import { grantReward } from './rewards.js';
import { zoneReward } from './shop.js';
import { fmtInt } from './views.js';

const MAX_COUNT = Number.MAX_SAFE_INTEGER;

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function count(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(MAX_COUNT, Math.floor(v)) : 0;
}

function rewardsList() {
  const r = isObj(CONFIG.login) && Array.isArray(CONFIG.login.rewards) ? CONFIG.login.rewards : [];
  return r.length ? r : [{ credits: 0 }];
}

export function loginReward(index, profile) {
  const list = rewardsList();
  const i = Number.isInteger(index) && index >= 0 ? index % list.length : 0;
  const r = isObj(list[i]) ? list[i] : {};
  const credits = count(r.credits);
  return { credits: isObj(profile) ? zoneReward(profile, credits) : credits, passXp: count(r.passXp) };
}

function rewardText(r) {
  const parts = [];
  if (r.credits > 0) parts.push(t('{0} Credits', fmtInt(r.credits)));
  if (r.passXp > 0) parts.push(t('{0} Pass-XP', fmtInt(r.passXp)));
  return parts.join(' + ');
}

function loginOf(profile) {
  return isObj(profile) && isObj(profile.login) ? profile.login : {};
}

export function loginStatus(profile, now) {
  const l = loginOf(profile);
  const cycle = rewardsList().length;
  const claims = count(l.claims);
  const today = dayKey(now);
  const last = isDayKey(l.lastDay) ? l.lastDay : null;
  const ahead = last === null ? -1 : dayIndex(last) - dayIndex(today); // > 0: clock behind the last claim
  const claimable = last === null || ahead < 0;
  // today's field: the next one when claimable, else the one claimed last
  const field = claimable ? claims % cycle : (claims + cycle - 1) % cycle;
  const taken = claimable ? claims % cycle : field + 1; // fields of the current cycle already claimed
  let nextInMs = 0;
  if (!claimable) nextInMs = msUntilNextDay(now) + Math.max(0, ahead) * DAY_MS;
  const rewards = [];
  for (let i = 0; i < cycle; i++) {
    const r = loginReward(i, profile);
    rewards.push({ day: i + 1, credits: r.credits, passXp: r.passXp, claimed: i < taken, today: i === field, text: rewardText(r) });
  }
  return {
    claimable,
    dayInCycle: field + 1,
    claims,
    today,
    nextInMs,
    nextInText: claimable ? '' : formatCountdown(nextInMs),
    rewards,
  };
}

export function claimLogin(profile, now) {
  const status = loginStatus(profile, now);
  const out = { ok: false, reward: null, dayInCycle: status.dayInCycle, achievements: [] };
  if (!isObj(profile) || !status.claimable) return out;
  if (!isObj(profile.login)) profile.login = { lastDay: null, claims: 0 };
  const r = loginReward(status.dayInCycle - 1, profile);
  profile.login.lastDay = status.today;
  profile.login.claims = Math.min(MAX_COUNT, count(profile.login.claims) + 1);
  if (!isObj(profile.stats)) profile.stats = {};
  profile.stats.loginClaims = Math.min(MAX_COUNT, count(profile.stats.loginClaims) + 1);
  touchClock(profile, now);
  const g = grantReward(profile, r, now);
  out.ok = true;
  out.reward = { credits: g.credits, passXp: g.passXp };
  out.achievements = checkAchievements(profile, now);
  return out;
}
