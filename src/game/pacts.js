// 2.3 D: the pacts of DER ABGRUND (PLAN-2.3.md D, CONFIG.abyss.pacts). After every warden the abyss offers
// CONFIG.abyss.pacts.offer pacts not taken yet (drawn from world.rngAbyss) and the run waits – state 'pact', like a
// level-up: stepWorld does nothing, the golden portal's time stands – until choosePact takes one or none. A pact lasts
// until the run ends and each id is taken once; every pact taken raises the wage by CONFIG.abyss.wage.pact (abyss.js
// payWage). Their effects live in world.abyss.pacts, never in world.rules (an abyss run wears no relic: summary.relic
// stays unset); the rules are read through abyss.js's pact helpers where they act:
//   maxHp, damage, moveSpeed, cooldown   stats.js recomputeStats (recomputed when a pact is taken: HP clamped)
//   noAbilities                          the ability slots are locked here when it is taken (level 0: no button), and
//                                        what was cast before ends with it (a storm turning, a dash, a Nachbeben)
//   storm, strikes                       hazards.js updateStorm
//   rageAfter                            bosses.js (abyss.abyssRageAfter)
//   finalLife                            extraction.js openAt – and an open golden portal here, when it is taken
//   noHeal, killHeal                     player.js (regeneration, healPlayer), combat.js killEnemy
// Pure simulation: no DOM, no Math.random, no Date.
//
//   dealPacts(world) → offer | null        bosses.bossKilled after abyssBossDown: world.abyss.offer – always
//                                          CONFIG.abyss.pacts.offer draws from world.rngAbyss, whatever is left; none
//                                          left → null (no dialog). Event 'abyssPact' (a = the pacts offered)
//   checkPact(world) → boolean             end of stepWorld (after death and portal): an open offer → state 'pact'
//   choosePact(world, id | null) → boolean state 'pact' only: id one of the offer (taken) or null (no pact) → 'playing';
//                                          anything else – also an offered id that is no pact or already taken (an
//                                          offer this module never deals) – → false and nothing changes. Event
//                                          'abyssPactTaken' (a = the pacts taken, b = 1 when one was taken now,
//                                          ref = its id | null)
import { CONFIG } from '../config.js';
import { recomputeStats } from './stats.js';

/** 2.3 D: the pacts after a warden's death – see the header. */
export function dealPacts(world) {
  const ab = world.abyss;
  if (!ab || !world.rngAbyss) return null;
  const P = CONFIG.abyss.pacts;
  const left = [];
  for (let i = 0; i < P.order.length; i++) if (ab.pacts.indexOf(P.order[i]) < 0) left.push(P.order[i]);
  const rng = world.rngAbyss;
  const offer = [];
  for (let i = 0; i < P.offer; i++) {
    const u = rng.next(); // fixed: `offer` draws per warden, whatever is left
    if (left.length === 0) continue;
    const j = Math.min(left.length - 1, Math.floor(u * left.length));
    offer.push(left[j]);
    left.splice(j, 1);
  }
  ab.offer = offer.length > 0 ? offer : null;
  if (ab.offer !== null) {
    const p = world.player;
    world.events.emit('abyssPact', p.x, p.y, 0, offer.length, 0, null);
  }
  return ab.offer;
}

/** 2.3 D: end of the step – an open offer makes the run wait for the choice (state 'pact'). */
export function checkPact(world) {
  const ab = world.abyss;
  if (!ab || ab.offer === null || world.state !== 'playing') return false;
  world.state = 'pact';
  return true;
}

/** What a pact does the moment it is taken; the rest is read where it acts (see the header). */
function takePact(world, id) {
  const r = CONFIG.abyss.pacts[id].rules;
  recomputeStats(world); // max HP (the HP clamped to it), damage, weapon cooldown, move speed
  if (r.noAbilities === true && world.abilities) {
    // Stille: no special ability from now on – the slots as a locked one (abilities.js slot): no button, never ready
    const ab = world.abilities;
    const order = CONFIG.abilities.order;
    for (let i = 0; i < order.length; i++) {
      const s = ab[order[i]];
      if (!s) continue;
      s.level = 0;
      s.cd = 0;
      s.max = 0;
    }
    // 2.3 review: … and what was cast before ends here too. A VOID STORM still turning (the usual way a warden
    // falls) ticked on for seconds with the damage of a level 0 that does not exist (abilities.abilityDamage: less
    // than level 1), and NOVA's Nachbeben landed after the pact. A dash ends as its last step does: the ship flies
    // on at its cruising speed, not at the dash's.
    if (ab.dashT > 0) {
      const p = world.player;
      p.vx = ab.dashX * world.stats.moveSpeed;
      p.vy = ab.dashY * world.stats.moveSpeed;
    }
    ab.dashT = 0;
    ab.stormT = 0;
    ab.stormAcc = 0;
    ab.novaEchoT = 0;
  }
  if (typeof r.finalLife === 'number' && r.finalLife > 0) {
    // Zeitdruck: the golden portal of the warden that just fell closes sooner as well
    const pt = world.portal;
    if (pt !== null && pt.final) {
      if (pt.life > r.finalLife) pt.life = r.finalLife;
      if (pt.maxLife > r.finalLife) pt.maxLife = r.finalLife;
    }
  }
}

/** 2.3 D: takes pact `id` of the open offer, or none (null) – see the header. */
export function choosePact(world, id) {
  const ab = world.abyss;
  if (!ab || world.state !== 'pact' || ab.offer === null) return false;
  if (id !== null) {
    if (typeof id !== 'string' || !Array.isArray(ab.offer) || ab.offer.indexOf(id) < 0) return false;
    // 2.3 review: … and a pact that exists and is not taken yet, whatever the offer holds. dealPacts and a restored
    // run (snapshot.js) never offer anything else; an id that is no pact would throw where its rules are read (here
    // and in abyss.js's helpers, every step), one taken twice would count twice for the wage.
    if (CONFIG.abyss.pacts.order.indexOf(id) < 0 || ab.pacts.indexOf(id) >= 0) return false;
  }
  ab.offer = null;
  world.state = 'playing';
  if (id !== null) {
    ab.pacts.push(id);
    takePact(world, id);
  }
  const p = world.player;
  world.events.emit('abyssPactTaken', p.x, p.y, 0, ab.pacts.length, id !== null ? 1 : 0, id);
  return true;
}
