// "Fast geschafft" notes for the results screen (ARCHITECTURE §14.1, §14.5): what the player was
// close to – one more run is the answer, the one-tap NOCHMAL stays where it is. Pure, read-only.
//
//   nearMissNotes(profile, summary, reward) → [{ text, kind: 'near' | 'record' | 'info', icon }]
//        at most 3, most important first (fixed order below); profile = AFTER applyRunResult,
//        reward = its RunReward (records, daily, balance, balanceBefore …)
//   1. record  daily run that beat the day's best (not the day's first attempt):
//              'Neuer Tagesrekord: 12.340 Punkte'
//   2. near    death while the boss in the bar had ≤ 25 % HP left: 'OVERSEER hatte nur noch 9 % HP'
//              (2 and 3 never for a run given up via RUN AUFGEBEN – that was the player's choice)
//   3. near    death with a portal open, or ≤ 15 s before the next one:
//              'Das Portal war offen – du hättest alles behalten' / 'Das nächste Portal war nur 6 s entfernt'
//   4. near    a record within reach (≥ 85 %, not beaten; the closest one): normal runs time, kills,
//              level, combo ('Nur 12 s bis zu deinem Zeitrekord'), daily runs the day's best score
//              ('Nur 1.234 Punkte bis zu deinem Tagesrekord')
//   5. near    balance ≥ 75 % of the cheapest purchase still out of reach (next upgrade level, runner,
//              arsenal weapon; stage 4: the next Kernboost level once unlocked – 'Kernboost Stufe 4')
//              and the rest within about two runs: ≤ 2 × the largest of this run's kept credits, the
//              average run (stats.creditsEarned / stats.runs) and 100 (a short early run – a thin
//              history never hides the cheap first goals). Late Kernboost levels cost hundreds of
//              thousands – 75 % of them is weeks of runs, no "almost there":
//              'Noch 37 Credits bis Verstärkter Rumpf II'
//   6. info    something became affordable with this run: 'Jetzt bezahlbar: Schubdüsen II'
// Daily runs compare the day's score instead of the records; skins (cosmetic) never count as purchases.
import { CONFIG } from '../config.js';
import { t } from '../core/i18n.js';
import {
  arsenalWeaponIds,
  characterCost,
  creditsOf,
  overclockCost,
  overclockLevel,
  overclockUnlocked,
  ownsCharacter,
  ownsWeapon,
  upgradeCost,
  upgradeLevel,
  upgradeMaxLevel,
  weaponCost,
} from './shop.js';
import { fmtInt, fmtTime } from './views.js';

const MAX_NOTES = 3;
const BOSS_NEAR = 0.25; // boss HP share
const PORTAL_NEAR = 15; // s
const RECORD_NEAR = 0.85; // share of the record
const BUY_NEAR = 0.75; // share of the price …
const BUY_RUNS = 2; // … and the rest within this many runs (runCredits)
const RUN_MIN = 100; // credits a run counts as at least (an early 2-minute extraction ≈ 120)
const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

function isObj(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}

function num(v) {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0;
}

/**
 * Credits one run brings this player: this run's kept credits, the average run so far
 * (stats.creditsEarned / stats.runs, ad doubles included) or RUN_MIN, the largest.
 */
function runCredits(profile, reward) {
  const stats = isObj(profile.stats) ? profile.stats : null;
  const runs = stats ? num(stats.runs) : 0;
  return Math.max(RUN_MIN, num(reward.credits), runs > 0 ? num(stats.creditsEarned) / runs : 0);
}

/** Name of the next purchase step: 'Verstärkter Rumpf II' (level 1 and single-level upgrades plain). */
function upgradeStepName(id, level) {
  const def = CONFIG.shop.upgrades[id];
  const next = level + 1;
  return upgradeMaxLevel(id) > 1 && next >= 2 ? def.name + ' ' + (ROMAN[next] || String(next)) : def.name;
}

/** Every purchase that is still possible: [{ name, cost, icon }] (skins excluded). */
function openPurchases(profile) {
  const out = [];
  for (const id in CONFIG.shop.upgrades) {
    const level = upgradeLevel(profile, id);
    const cost = upgradeCost(id, level);
    if (cost === null || cost <= 0) continue;
    const def = CONFIG.shop.upgrades[id];
    out.push({ name: upgradeStepName(id, level), cost, icon: def.icon || id });
  }
  for (const id in CONFIG.characters) {
    if (ownsCharacter(profile, id)) continue;
    const cost = characterCost(id);
    if (cost > 0) out.push({ name: CONFIG.characters[id].name, cost, icon: 'ship' });
  }
  for (const id of arsenalWeaponIds()) {
    if (ownsWeapon(profile, id)) continue;
    const cost = weaponCost(id);
    if (cost > 0) out.push({ name: CONFIG.weapons[id].name, cost, icon: CONFIG.weapons[id].icon || id });
  }
  // stage 4: once the upgrades are maxed, the next Kernboost level ('Kernboost Stufe 13')
  if (overclockUnlocked(profile)) {
    const level = overclockLevel(profile);
    const cost = overclockCost(level);
    const def = CONFIG.shop.overclock;
    if (cost !== null && cost > 0) out.push({ name: t('{0} Stufe {1}', def.name || t('Kernboost'), level + 1), cost, icon: def.icon || 'turbo' });
  }
  return out;
}

function bossNote(summary) {
  const ctx = isObj(summary.deathContext) ? summary.deathContext : null;
  const boss = ctx && isObj(ctx.boss) ? ctx.boss : null;
  if (!boss) return null;
  const frac = Number(boss.hpFrac);
  if (!(frac > 0 && frac <= BOSS_NEAR)) return null;
  const pct = Math.max(1, Math.ceil(frac * 100 - 1e-9));
  const name = typeof boss.name === 'string' && boss.name ? boss.name : t('Der Boss');
  return { text: t('{0} hatte nur noch {1} % HP', name, pct), kind: 'near', icon: boss.kind === 1 ? 'hunter' : 'boss' };
}

function portalNote(summary) {
  const ctx = isObj(summary.deathContext) ? summary.deathContext : null;
  if (!ctx) return null;
  if (ctx.portalOpen === true) return { text: t('Das Portal war offen – du hättest alles behalten'), kind: 'near', icon: 'portal' };
  const next = ctx.nextPortalIn;
  if (typeof next !== 'number' || !Number.isFinite(next) || next < 0 || next > PORTAL_NEAR) return null;
  return { text: t('Das nächste Portal war nur {0} s entfernt', Math.max(1, Math.ceil(next - 1e-9))), kind: 'near', icon: 'portal' };
}

function recordNote(profile, summary, reward) {
  if (summary.daily === true) {
    const d = isObj(reward.daily) ? reward.daily : null;
    if (!d || d.isBest) return null;
    const best = num(d.best);
    const score = num(d.score);
    const diff = Math.ceil(best - score);
    if (!(best > 0 && score >= RECORD_NEAR * best && diff >= 1)) return null;
    // one unit has its own key (singular in English, 'Punkt' in German), like 'Noch {0} Credit bis {1}'
    const text = diff === 1 ? t('Nur 1 Punkt bis zu deinem Tagesrekord') : t('Nur {0} Punkte bis zu deinem Tagesrekord', fmtInt(diff));
    return { text, kind: 'near', icon: 'trophy' };
  }
  const best = isObj(profile.best) ? profile.best : {};
  const broken = new Set(Array.isArray(reward.records) ? reward.records.map((r) => (isObj(r) ? r.key : null)) : []);
  const values = { time: num(summary.time), kills: num(summary.kills), level: num(summary.level), combo: num(summary.bestCombo) };
  let pick = null;
  for (const key of ['time', 'kills', 'level', 'combo']) {
    if (broken.has(key)) continue;
    const rec = num(best[key]);
    const v = values[key];
    // whole display units (times floored like fmtTime): 4:11.9 against a 4:12 record shows "1 s"
    const diff = Math.floor(rec) - Math.floor(v);
    if (!(rec > 0 && v >= RECORD_NEAR * rec && diff >= 1)) continue;
    const ratio = v / rec;
    if (!pick || ratio > pick.ratio) pick = { key, diff, ratio, value: v };
  }
  if (!pick) return null;
  let text;
  if (pick.key === 'time') text = pick.diff < 60 ? t('Nur {0} s bis zu deinem Zeitrekord', pick.diff) : t('Nur {0} min bis zu deinem Zeitrekord', fmtTime(pick.diff));
  else if (pick.key === 'kills') text = pick.diff === 1 ? t('Nur 1 Gegner bis zu deinem Kill-Rekord') : t('Nur {0} Gegner bis zu deinem Kill-Rekord', fmtInt(pick.diff));
  else if (pick.key === 'level') text = pick.diff === 1 ? t('Nur 1 Level bis zu deinem Level-Rekord') : t('Nur {0} Level bis zu deinem Level-Rekord', fmtInt(pick.diff));
  else text = t('Combo ×{0} – nur {1} unter deinem Rekord', fmtInt(pick.value), fmtInt(pick.diff));
  return { text, kind: 'near', icon: 'trophy' };
}

function purchaseNotes(profile, reward) {
  const balance = Number.isFinite(Number(reward.balance)) ? Math.max(0, Math.floor(Number(reward.balance))) : creditsOf(profile);
  const gained = num(reward.credits) + num(reward.bonusCredits);
  const before = Number.isFinite(Number(reward.balanceBefore)) ? Math.max(0, Math.floor(Number(reward.balanceBefore))) : Math.max(0, balance - gained);
  let near = null;
  let fresh = null;
  for (const p of openPurchases(profile)) {
    if (p.cost > balance) {
      if (!near || p.cost < near.cost) near = p;
    } else if (p.cost > before && (!fresh || p.cost > fresh.cost)) {
      fresh = p; // the priciest thing this run made affordable
    }
  }
  const out = [];
  if (near && balance >= BUY_NEAR * near.cost && near.cost - balance <= BUY_RUNS * runCredits(profile, reward)) {
    const n = near.cost - balance;
    out.push({ text: n === 1 ? t('Noch {0} Credit bis {1}', fmtInt(n), near.name) : t('Noch {0} Credits bis {1}', fmtInt(n), near.name), kind: 'near', icon: near.icon });
  }
  if (fresh) out.push({ text: t('Jetzt bezahlbar: {0}', fresh.name), kind: 'info', icon: 'shop' });
  return out;
}

export function nearMissNotes(profile, summary, reward) {
  if (!isObj(profile) || !isObj(summary)) return [];
  const r = isObj(reward) ? reward : {};
  const notes = [];
  const d = isObj(r.daily) ? r.daily : null;
  if (summary.daily === true && d && d.isBest && num(d.prevBest) > 0) {
    notes.push({ text: t('Neuer Tagesrekord: {0} Punkte', fmtInt(d.score)), kind: 'record', icon: 'trophy' });
  }
  if (summary.outcome !== 'extracted' && summary.abandoned !== true) {
    const boss = bossNote(summary);
    if (boss) notes.push(boss);
    const portal = portalNote(summary);
    if (portal) notes.push(portal);
  }
  const rec = recordNote(profile, summary, r);
  if (rec) notes.push(rec);
  for (const n of purchaseNotes(profile, r)) notes.push(n);
  return notes.slice(0, MAX_NOTES);
}
