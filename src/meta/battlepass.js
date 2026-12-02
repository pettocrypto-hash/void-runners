// Battle pass (ARCHITECTURE §14.1, §14.4, §14.5): seasons of CONFIG.pass.seasonDays days counted in
// UTC from CONFIG.pass.epoch (season 1 starts there), CONFIG.pass.tiers tiers of pass.xpPerTier XP,
// a free and a premium track (premium = product 'pass' bought for that season). Rewards are
// claimed in the pass screen; when a season ends, its reached but unclaimed rewards are granted
// automatically (premium ones only if premium was owned) and XP / claims start over. A season
// never runs backwards (clock turned back → the stored season stays). Pure: mutates only the
// profile passed in, no DOM, no clock (`now` in ms); every reward goes through rewards.grantReward.
//
//   seasonInfo(now) → { season, startsAt, endsAt, endsInMs }          season ≥ 1 (before the
//        epoch: season 1, which then simply has not started yet)
//   syncSeason(profile, now) → { rolledOver, granted: [reward], season, endedSeason }
//        granted = [{ tier, track, credits?, skin?, text, result }] (result = grantReward's return);
//        a profile without a season (0, new or migrated) adopts the current one without granting
//   addPassXp(profile, xp, now) → { xp, added, tier, tierUps, sync }   xp = total XP of the season;
//        tier caps at CONFIG.pass.tiers, extra XP is kept (harmless); sync = syncSeason's result
//   claimPass(profile, now, tier?, track?) → [{ tier, track, credits?, skin?, text, result }]
//        no tier: every open reward (free; premium only while premium); a tier: that tier on
//        `track` ('free' | 'premium') or on both tracks when track is omitted; a skin that was
//        owned already pays duplicateCredits (result.duplicate, text '… – besitzt du (+300 Credits)')
//   passView(profile, now) → { season, startsAt, endsAt, endsInMs, tier, maxTier, xp, xpInTier,
//        xpPerTier, xpToNext, pct, maxed, premium, claimable, premiumLocked, premiumNewSkins,
//        tiers: [{ tier, free, premium, freeText, premiumText, freeClaimed, premiumClaimed,
//                  freeClaimable, premiumClaimable, reached, freeOwned, premiumOwned }] }
//        read-only (shows the season as syncSeason would leave it); pct = whole % of the current
//        tier (100 at the last tier); claimable = rewards claimable right now; premiumLocked =
//        reached premium rewards that need the premium pass (information, never a timer);
//        freeOwned / premiumOwned = the tier's skin is owned already (a theme that runs again, see
//        below: claiming it pays CONFIG.cosmetics.duplicateCredits; an open one says so in
//        freeText / premiumText); premiumNewSkins = distinct premium-track skins of this season the
//        player does not own yet – what the premium pass can honestly promise (0 → credits only)
//   runPassXp(summary) → n      minutes × perMinute + kills × perKill + extract + miniBoss × n + boss
//   grantPremium(profile, season?, now, { restored }?) → boolean   records a bought premium pass
//        (purchases.passSeasons) BEFORE the season sync – a pass whose season ends at that moment
//        pays its premium track at the rollover – and activates it when it is for the pass's
//        current season (default season); true = active. A NEW purchase (restored === false, as
//        the PurchaseService's onGrant reports it) of a season this profile had already finished
//        without it (pending / Ask-to-Buy completing late, a profile ahead of the clock) counts for
//        the current season instead – never lost. A restore (restored true or missing) never moves
//        an old season into the current one.
//   tierForXp(xp) → 0..tiers · seasonBounds(season) → { startsAt, endsAt }
//
// Stage 4 – season themes (ARCHITECTURE §15.6): CONFIG.pass.free / premium hold the credits of every
// season; their skin slots (free tiers 10/20/30, premium 5/15/25/30, in this order) carry the skins of
// the season's theme CONFIG.pass.themes[(season − 1) % themes.length] (theme 0 = the stage-3 skins the
// tables name). Claiming, the season-end payout (syncSeason) and passView all use the tables of the
// season concerned – a rollover pays the ended season's skins.
//   seasonTheme(season) → { index, name, repeat }     repeat = the theme ran in an earlier season
//   seasonRewards(season) → { season, theme: { index, name, repeat }, free: [reward | null],
//        premium: [reward | null] }   fresh copies of the tables with the theme's skins in the slots
//   themeOfSkin(id) → { index, name, track: 'free' | 'premium', tier } | null   the theme slot of a skin
//   passView(…) += { theme: { index, name }, repeat, repeatText }   repeatText (repeats only):
//        'Wiederholung – Skins, die du hast, werden zu +300 Credits' (CONFIG.cosmetics.duplicateCredits)
//
// profile.pass = { season, xp, premium, claimed: { free: [tier], premium: [tier] } },
// profile.purchases.passSeasons = [season] (written by grantPremium / the purchase flow).
import { CONFIG } from '../config.js';
import { NUM, t } from '../core/i18n.js';
import { isRewardSkin, ownsSkin, rewardText } from './cosmetics.js';
import { grantReward } from './rewards.js';

const DAY_MS = 86400000;
const MAX_XP = Number.MAX_SAFE_INTEGER;
const MAX_TIME_MS = 8.64e15;
const MAX_SEASON = 100000;
const TRACKS = ['free', 'premium'];
const OWNED = Object.freeze({ owned: true }); // rewardText option: the skin is owned already

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function whole(v, max = MAX_XP) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? Math.min(max, Math.floor(v)) : 0;
}

function timeOf(now) {
  const n = Number(now);
  return typeof now === 'number' && Number.isFinite(n) && n > 0 ? Math.min(MAX_TIME_MS, n) : 0;
}

/** Days since 1970-01-01 of a proleptic Gregorian date (Howard Hinnant's days_from_civil). */
function daysFromCivil(y, m, d) {
  const yy = m <= 2 ? y - 1 : y;
  const era = Math.floor(yy / 400);
  const yoe = yy - era * 400;
  const doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** CONFIG.pass.epoch ('YYYY-MM-DD', UTC midnight) in ms; a broken value counts as 1970-01-01. */
function epochMs() {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(CONFIG.pass.epoch || ''));
  if (!m) return 0;
  return daysFromCivil(Number(m[1]), Number(m[2]), Number(m[3])) * DAY_MS;
}

function seasonMs() {
  const d = Number(CONFIG.pass.seasonDays);
  return (Number.isFinite(d) && d >= 1 ? Math.floor(d) : 28) * DAY_MS;
}

function maxTier() {
  const n = Number(CONFIG.pass.tiers);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

function xpPerTier() {
  const n = Number(CONFIG.pass.xpPerTier);
  return Number.isFinite(n) && n >= 1 ? Math.floor(n) : 1;
}

export function tierForXp(xp) {
  return Math.min(maxTier(), Math.floor(whole(xp) / xpPerTier()));
}

export function seasonBounds(season) {
  const s = Math.max(1, Math.min(MAX_SEASON, Math.floor(Number(season)) || 1));
  const startsAt = epochMs() + (s - 1) * seasonMs();
  return { startsAt, endsAt: startsAt + seasonMs() };
}

export function seasonInfo(now) {
  const t = timeOf(now);
  const start = epochMs();
  const index = t > start ? Math.min(MAX_SEASON - 1, Math.floor((t - start) / seasonMs())) : 0;
  const season = index + 1;
  const { startsAt, endsAt } = seasonBounds(season);
  return { season, startsAt, endsAt, endsInMs: Math.max(0, endsAt - t) };
}

/** Season number ≥ 1 (anything invalid counts as season 1). */
function seasonOf(season) {
  const s = Math.floor(Number(season));
  return Number.isFinite(s) && s >= 1 ? Math.min(MAX_SEASON, s) : 1;
}

function themeCount() {
  return Array.isArray(CONFIG.pass.themes) ? CONFIG.pass.themes.length : 0;
}

/** Theme `index` of the config; a malformed entry keeps its place but changes no skin. */
function themeDef(index) {
  const t = Array.isArray(CONFIG.pass.themes) ? CONFIG.pass.themes[index] : null;
  return { name: isObj(t) && typeof t.name === 'string' ? t.name : '', skins: isObj(t) && Array.isArray(t.skins) ? t.skins : [] };
}

export function seasonTheme(season) {
  const s = seasonOf(season);
  const n = themeCount();
  const index = n > 0 ? (s - 1) % n : 0;
  return { index, name: n > 0 ? themeDef(index).name : '', repeat: n > 0 && s > n };
}

/** Indices (tier − 1) of the skin slots of a config reward table, in tier order. */
function skinSlots(table) {
  const out = [];
  if (Array.isArray(table)) for (let i = 0; i < table.length; i++) if (isObj(table[i]) && typeof table[i].skin === 'string') out.push(i);
  return out;
}

function frozenTable(table, top) {
  const out = [];
  for (let i = 0; i < top; i++) {
    const r = Array.isArray(table) ? table[i] : null;
    out.push(isObj(r) ? Object.freeze({ ...r }) : null);
  }
  return out;
}

// Reward tables per theme index and the theme slot of every theme skin, built on first use and
// rebuilt when the config tables are replaced (tests); read-only inside this module (frozen).
let tableCache = null;

function cacheOf() {
  const c = tableCache;
  if (c && c.free === CONFIG.pass.free && c.premium === CONFIG.pass.premium && c.themes === CONFIG.pass.themes && c.tiers === CONFIG.pass.tiers) return c;
  tableCache = { free: CONFIG.pass.free, premium: CONFIG.pass.premium, themes: CONFIG.pass.themes, tiers: CONFIG.pass.tiers, byTheme: [], bySkin: null };
  return tableCache;
}

/** { free, premium } of theme `index`: the config tables with the theme's skins in the skin slots. */
function themeTables(index) {
  const c = cacheOf();
  if (c.byTheme[index]) return c.byTheme[index];
  const top = maxTier();
  const free = frozenTable(CONFIG.pass.free, top);
  const premium = frozenTable(CONFIG.pass.premium, top);
  const skins = themeDef(index).skins;
  const slots = skinSlots(CONFIG.pass.free).map((i) => [free, i]).concat(skinSlots(CONFIG.pass.premium).map((i) => [premium, i]));
  for (let k = 0; k < slots.length; k++) {
    const [table, i] = slots[k];
    // an unknown id (config error, caught by the tests) keeps the table's own skin
    if (i < top && isRewardSkin(skins[k])) table[i] = Object.freeze({ ...table[i], skin: skins[k] });
  }
  c.byTheme[index] = Object.freeze({ free: Object.freeze(free), premium: Object.freeze(premium) });
  return c.byTheme[index];
}

function tablesFor(season) {
  return themeTables(seasonTheme(season).index);
}

function rewardAt(tables, track, tier) {
  const r = (track === 'premium' ? tables.premium : tables.free)[tier - 1];
  return isObj(r) ? r : null;
}

export function seasonRewards(season) {
  const s = seasonOf(season);
  const theme = seasonTheme(s);
  const t = themeTables(theme.index);
  const copy = (list) => list.map((r) => (r ? { ...r } : null));
  return { season: s, theme, free: copy(t.free), premium: copy(t.premium) };
}

export function themeOfSkin(id) {
  if (!isRewardSkin(id)) return null;
  const c = cacheOf();
  if (c.bySkin === null) {
    const map = new Map();
    const n = Math.max(1, themeCount()); // without themes: the tables themselves
    for (let index = 0; index < n; index++) {
      const t = themeTables(index);
      for (const track of TRACKS) {
        const table = track === 'premium' ? t.premium : t.free;
        for (let i = 0; i < table.length; i++) {
          const skin = table[i] ? table[i].skin : null;
          if (typeof skin === 'string' && !map.has(skin)) map.set(skin, Object.freeze({ index, name: themeDef(index).name, track, tier: i + 1 }));
        }
      }
    }
    c.bySkin = map;
  }
  const info = c.bySkin.get(id);
  return info ? { ...info } : null;
}

/** 12500 → '12.500' (English '12,500'). */
function fmtInt(n) {
  const digits = String(Math.max(0, Math.floor(Number(n) || 0)));
  let out = '';
  for (let i = 0; i < digits.length; i++) {
    if (i > 0 && (digits.length - i) % 3 === 0) out += NUM.thousands;
    out += digits[i];
  }
  return out;
}

/** What a repeated theme means for skins the player owns (passView.repeatText). */
function repeatText() {
  const n = Number(CONFIG.cosmetics.duplicateCredits);
  const dup = Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
  return dup > 0 ? t('Wiederholung – Skins, die du hast, werden zu +{0} Credits', fmtInt(dup)) : t('Wiederholung – Skins, die du hast, gibt es nicht doppelt');
}

/** The skin a tier reward grants (a known skin), else null. */
function skinOf(reward) {
  return reward !== null && isRewardSkin(reward.skin) ? reward.skin : null;
}

/** Sorted unique tier numbers 1..maxTier from a claimed list. */
function tierList(v) {
  const out = [];
  if (!Array.isArray(v)) return out;
  const max = maxTier();
  for (let i = 0; i < v.length && i < 1000; i++) {
    const t = v[i];
    if (Number.isInteger(t) && t >= 1 && t <= max && out.indexOf(t) < 0) out.push(t);
  }
  return out.sort((a, b) => a - b);
}

function seasonNum(v) {
  return Number.isInteger(v) && v >= 0 && v <= MAX_SEASON ? v : 0;
}

/** Read-only, sanitised copy of profile.pass. */
function readPass(profile) {
  const p = isObj(profile) && isObj(profile.pass) ? profile.pass : {};
  const claimed = isObj(p.claimed) ? p.claimed : {};
  return {
    season: seasonNum(p.season),
    xp: whole(p.xp),
    premium: p.premium === true,
    claimed: { free: tierList(claimed.free), premium: tierList(claimed.premium) },
  };
}

/** profile.pass, created / repaired in place (writers only). */
function passOf(profile) {
  const clean = readPass(profile);
  if (!isObj(profile.pass)) profile.pass = {};
  const p = profile.pass;
  p.season = clean.season;
  p.xp = clean.xp;
  p.premium = clean.premium;
  if (!isObj(p.claimed)) p.claimed = {};
  p.claimed.free = clean.claimed.free;
  p.claimed.premium = clean.claimed.premium;
  return p;
}

function passSeasonsOf(profile) {
  const pu = isObj(profile) && isObj(profile.purchases) ? profile.purchases : null;
  return pu && Array.isArray(pu.passSeasons) ? pu.passSeasons : [];
}

function boughtPremium(profile, season) {
  return season >= 1 && passSeasonsOf(profile).indexOf(season) >= 0;
}

/** Grants one tier reward and returns the list entry (an owned skin: its text says what it paid). */
function payOut(profile, track, tier, reward, now) {
  const r = { ...reward };
  const result = grantReward(profile, { ...r }, now);
  const duplicate = isObj(result) && result.duplicate === true;
  return { tier, track, ...r, text: rewardText(r, duplicate ? OWNED : null), result: result === undefined ? null : result };
}

export function syncSeason(profile, now) {
  const info = seasonInfo(now);
  const out = { rolledOver: false, granted: [], season: info.season, endedSeason: null };
  if (!isObj(profile)) return out;
  const p = passOf(profile);
  if (p.season >= info.season) {
    // same season, or the clock went back: the stored season stays (never backwards)
    if (!p.premium && boughtPremium(profile, p.season)) p.premium = true;
    out.season = p.season;
    return out;
  }
  const ended = p.season;
  const endedXp = p.xp;
  const endedPremium = p.premium || boughtPremium(profile, ended);
  const claimed = { free: p.claimed.free.slice(), premium: p.claimed.premium.slice() };
  // switch first: anything a payout triggers (pass XP …) lands in the new season, never recurses
  p.season = info.season;
  p.premium = boughtPremium(profile, info.season);
  if (ended < 1) return out; // no season yet (new or migrated profile): adopt the current one
  p.xp = 0;
  p.claimed = { free: [], premium: [] };
  out.rolledOver = true;
  out.endedSeason = ended;
  const reached = tierForXp(endedXp);
  const tables = tablesFor(ended); // the ended season's theme skins
  for (let tier = 1; tier <= reached; tier++) {
    for (const track of TRACKS) {
      if (track === 'premium' && !endedPremium) continue;
      const reward = rewardAt(tables, track, tier);
      if (!reward || claimed[track].indexOf(tier) >= 0) continue;
      out.granted.push(payOut(profile, track, tier, reward, now));
    }
  }
  return out;
}

export function addPassXp(profile, xp, now) {
  const sync = syncSeason(profile, now);
  if (!isObj(profile)) return { xp: 0, added: 0, tier: 0, tierUps: 0, sync };
  const p = passOf(profile);
  const before = tierForXp(p.xp);
  const added = whole(xp);
  p.xp = Math.min(MAX_XP, p.xp + added);
  const tier = tierForXp(p.xp);
  return { xp: p.xp, added, tier, tierUps: tier - before, sync };
}

export function claimPass(profile, now, tier, track) {
  if (!isObj(profile)) return [];
  syncSeason(profile, now);
  const p = passOf(profile);
  const reached = tierForXp(p.xp);
  const premium = p.premium || boughtPremium(profile, p.season);
  let tiers;
  if (tier === undefined || tier === null) {
    tiers = [];
    for (let t = 1; t <= reached; t++) tiers.push(t);
  } else {
    if (!Number.isInteger(tier) || tier < 1 || tier > reached) return [];
    tiers = [tier];
  }
  let tracks = TRACKS;
  if (track !== undefined && track !== null) {
    if (TRACKS.indexOf(track) < 0) return [];
    tracks = [track];
  }
  const out = [];
  const tables = tablesFor(p.season);
  for (const t of tiers) {
    for (const tr of tracks) {
      if (tr === 'premium' && !premium) continue;
      const reward = rewardAt(tables, tr, t);
      if (!reward || p.claimed[tr].indexOf(t) >= 0) continue;
      p.claimed[tr] = tierList(p.claimed[tr].concat(t)); // marked before paying
      out.push(payOut(profile, tr, t, reward, now));
    }
  }
  return out;
}

/** Adds a bought season to purchases.passSeasons (sorted, unique); true = it was not there yet. */
function addPassSeason(profile, season) {
  if (!isObj(profile.purchases)) profile.purchases = {};
  const list = Array.isArray(profile.purchases.passSeasons) ? profile.purchases.passSeasons.filter((v) => Number.isInteger(v) && v >= 1) : [];
  const added = list.indexOf(season) < 0;
  if (added) list.push(season);
  profile.purchases.passSeasons = list.sort((a, b) => a - b);
  return added;
}

export function grantPremium(profile, season, now, opts) {
  if (!isObj(profile)) return false;
  let s;
  if (season === undefined || season === null) {
    syncSeason(profile, now);
    s = passOf(profile).season; // default: the pass's current season
  } else s = Number(season);
  if (!Number.isInteger(s) || s < 1 || s > MAX_SEASON) {
    syncSeason(profile, now);
    return passOf(profile).premium;
  }
  const stored = readPass(profile).season;
  // recorded BEFORE the sync: when season s ends right now (a purchase confirmed over the season
  // boundary), the rollover pays its reached premium rewards like for any premium owner
  const added = addPassSeason(profile, s);
  syncSeason(profile, now);
  const p = passOf(profile);
  if (s === p.season) p.premium = true;
  else if (s < p.season && s !== stored && added && isObj(opts) && opts.restored === false) {
    // a NEW purchase of a season this profile finished without it (its rollover happened before
    // the grant arrived, or the profile is ahead of the clock): nothing paid its premium track, so
    // it counts for the season the player is in. Never for a restore or an unknown caller: that
    // would unlock the current season with an old purchase on every restore / new device.
    addPassSeason(profile, p.season);
    p.premium = true;
  }
  return p.premium;
}

/**
 * Skins the season-end payout of a profile that is not synced yet will grant (the reached, open
 * skin rewards of its stored season; premium ones only with premium) – the view counts them as owned.
 */
function payoutSkins(profile, stored) {
  const out = [];
  const premium = stored.premium || boughtPremium(profile, stored.season);
  const reached = tierForXp(stored.xp);
  const tables = tablesFor(stored.season);
  for (let tier = 1; tier <= reached; tier++) {
    for (const track of TRACKS) {
      if (track === 'premium' && !premium) continue;
      const skin = skinOf(rewardAt(tables, track, tier));
      if (skin !== null && stored.claimed[track].indexOf(tier) < 0 && out.indexOf(skin) < 0) out.push(skin);
    }
  }
  return out;
}

export function passView(profile, now) {
  const info = seasonInfo(now);
  const stored = readPass(profile);
  let state = stored;
  let pending = null; // skins the pending rollover will grant
  if (stored.season < info.season) {
    // what syncSeason will make of it: a new season starts empty (a profile without a season
    // keeps its XP); premium only when bought for that season
    const fresh = stored.season < 1;
    state = {
      season: info.season,
      xp: fresh ? stored.xp : 0,
      premium: boughtPremium(profile, info.season),
      claimed: fresh ? stored.claimed : { free: [], premium: [] },
    };
    if (!fresh) pending = payoutSkins(profile, stored);
  } else if (!state.premium && boughtPremium(profile, state.season)) {
    state = { ...state, premium: true };
  }
  const owned = (skin) => skin !== null && (ownsSkin(profile, skin) || (pending !== null && pending.indexOf(skin) >= 0));
  const t = timeOf(now);
  const bounds = seasonBounds(state.season);
  const theme = seasonTheme(state.season);
  const tables = themeTables(theme.index);
  const top = maxTier();
  const per = xpPerTier();
  const tier = tierForXp(state.xp);
  const maxed = tier >= top;
  const xpInTier = maxed ? per : state.xp - tier * per;
  let claimable = 0;
  let premiumLocked = 0;
  const newSkins = [];
  const tiers = [];
  for (let i = 1; i <= top; i++) {
    const free = rewardAt(tables, 'free', i);
    const prem = rewardAt(tables, 'premium', i);
    const reached = i <= tier;
    const freeClaimed = !!free && state.claimed.free.indexOf(i) >= 0;
    const premiumClaimed = !!prem && state.claimed.premium.indexOf(i) >= 0;
    const freeClaimable = !!free && reached && !freeClaimed;
    const premiumOpen = !!prem && reached && !premiumClaimed;
    const premiumClaimable = premiumOpen && state.premium;
    if (freeClaimable) claimable++;
    if (premiumClaimable) claimable++;
    if (premiumOpen && !state.premium) premiumLocked++;
    const premSkin = skinOf(prem);
    const freeOwned = owned(skinOf(free));
    const premiumOwned = owned(premSkin);
    if (premSkin !== null && !premiumOwned && !premiumClaimed && newSkins.indexOf(premSkin) < 0) newSkins.push(premSkin);
    tiers.push({
      tier: i,
      free: free ? { ...free } : null,
      premium: prem ? { ...prem } : null,
      freeText: free ? rewardText(free, freeOwned && !freeClaimed ? OWNED : null) : null,
      premiumText: prem ? rewardText(prem, premiumOwned && !premiumClaimed ? OWNED : null) : null,
      freeClaimed,
      premiumClaimed,
      freeClaimable,
      premiumClaimable,
      reached,
      freeOwned,
      premiumOwned,
    });
  }
  return {
    season: state.season,
    startsAt: bounds.startsAt,
    endsAt: bounds.endsAt,
    endsInMs: Math.max(0, bounds.endsAt - t),
    tier,
    maxTier: top,
    xp: state.xp,
    xpInTier,
    xpPerTier: per,
    xpToNext: maxed ? 0 : per - xpInTier,
    pct: maxed ? 100 : Math.floor((xpInTier * 100) / per),
    maxed,
    premium: state.premium,
    claimable,
    premiumLocked,
    premiumNewSkins: newSkins.length,
    tiers,
    theme: { index: theme.index, name: theme.name },
    repeat: theme.repeat,
    repeatText: theme.repeat ? repeatText() : null,
  };
}

export function runPassXp(summary) {
  if (!isObj(summary)) return 0;
  const r = isObj(CONFIG.pass.runXp) ? CONFIG.pass.runXp : {};
  const rate = (k) => (typeof r[k] === 'number' && Number.isFinite(r[k]) && r[k] > 0 ? r[k] : 0);
  const time = typeof summary.time === 'number' && Number.isFinite(summary.time) && summary.time > 0 ? Math.min(1e7, summary.time) : 0;
  const kills = whole(summary.kills, 1e9);
  const bossKilled = summary.bossKilled === true || summary.zoneCleared === true;
  const xp =
    (time / 60) * rate('perMinute') +
    kills * rate('perKill') +
    (summary.outcome === 'extracted' ? rate('extract') : 0) +
    whole(summary.miniBossKills, 1e6) * rate('miniBoss') +
    (bossKilled ? rate('boss') : 0);
  return Math.max(0, Math.floor(xp + 1e-9));
}
