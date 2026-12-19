// Battle engine. Pure logic, no DOM: it takes actions and returns a list of events
// that the UI plays back. All numbers come from data/settings.json.
import { makeRng } from './rng.js';
import { effectiveness, STAGE_STATS, isAttack, supportedEffects, hasHighCrit } from './data.js';

export const other = (side) => (side === 'player' ? 'foe' : 'player');

const STAT_NAMES = { atk: 'Attack', def: 'Defense', spa: 'Sp. Attack', spd: 'Sp. Defense', spe: 'Speed' };

export function calcStats(base, level, mult = 1) {
  const scale = (level / 100) * mult;
  const out = { hp: Math.floor((base.hp * 2.5 + 110) * scale) };
  for (const s of STAGE_STATS) out[s] = Math.floor((base[s] * 2 + 36) * scale);
  return out;
}

export function makeFighter(data, slot, mult = 1) {
  const c = data.creatureById[slot.creature];
  const stats = calcStats(c.stats, data.settings.level, mult);
  return {
    id: c.id,
    name: c.name,
    types: c.types,
    stats,
    maxHp: stats.hp,
    hp: stats.hp,
    moves: slot.moves.slice(),
    // PP left per move slot (same order as moves). It belongs to the creature, so it is kept
    // when the creature switches out and back in. maxPp is the move's pp from moves.json.
    pp: slot.moves.map((id) => data.moveById[id].pp),
    maxPp: slot.moves.map((id) => data.moveById[id].pp),
    status: null,
    sleepTurns: 0,
    stages: { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
    flinched: false,
    // Timing moves (ticket #11). protected: shielded by Protect for the rest of this turn.
    // protectStreak: Protects in a row that worked. charging: the move slot being charged by a
    // two-turn move, or null. mustRecharge: true when the next turn is lost to recharging.
    protected: false,
    protectStreak: 0,
    charging: null,
    mustRecharge: false,
  };
}

export function createBattle(data, playerTeam, seed) {
  const champ = data.champion;
  return {
    data,
    rng: makeRng(seed),
    turn: 0,
    phase: 'choose', // 'choose' | 'forceSwitch' | 'over'
    winner: null,
    sides: {
      // activeSince is the turn number on which the active creature came in (0 for the lead).
      player: { name: 'You', active: 0, activeSince: 0, team: playerTeam.map((s) => makeFighter(data, s)) },
      foe: { name: champ.name, active: 0, activeSince: 0, team: champ.team.map((s) => makeFighter(data, s, champ.statMultiplier || 1)) },
    },
  };
}

// Move slots of a creature that still have PP left.
export const usableMoves = (f) => f.moves.map((_, i) => i).filter((i) => f.pp[i] > 0);
// True when every move is out of PP: the creature can only use the fallback attack.
export const outOfMoves = (f) => usableMoves(f).length === 0;

// The attack a creature uses when all its moves are out of PP. Typeless (so never super
// effective, resisted or blocked), physical, never misses, and costs the user some HP.
export function fallbackMove(data) {
  return { id: 'fallback', name: data.settings.battle.fallbackName, type: null, category: 'physical', power: data.settings.battle.fallbackPower, accuracy: null };
}

export const stageMult = (n) => (n >= 0 ? (2 + n) / 2 : 2 / (2 - n));
export const activeOf = (state, side) => state.sides[side].team[state.sides[side].active];
// How many full turns the side's active creature has been in battle before the coming turn.
export const turnsActive = (state, side) => state.turn - state.sides[side].activeSince;
export const living = (state, side) =>
  state.sides[side].team.map((f, i) => (f.hp > 0 ? i : -1)).filter((i) => i >= 0);

export function effectiveSpeed(f) {
  return f.stats.spe * stageMult(f.stages.spe) * (f.status === 'paralysis' ? 0.5 : 1);
}

// opts.crit / opts.roll let callers ask for a specific outcome (used by the AI and tests).
export function calcDamage(state, attacker, defender, move, opts = {}) {
  const data = state.data;
  const b = data.settings.battle;
  const eff = effectiveness(data, move.type, defender.types);
  // Status moves and attacks with no power (null or 0) deal no damage and draw no random numbers.
  if (!isAttack(move) || eff === 0) return { damage: 0, eff, crit: false };
  const physical = move.category === 'physical';
  let atk = attacker.stats[physical ? 'atk' : 'spa'] * stageMult(attacker.stages[physical ? 'atk' : 'spa']);
  const def = defender.stats[physical ? 'def' : 'spd'] * stageMult(defender.stages[physical ? 'def' : 'spd']);
  if (physical && attacker.status === 'burn') atk *= 0.5;
  const crit = opts.crit != null ? opts.crit : state.rng.chance(hasHighCrit(move) ? b.highCritChancePercent : b.critChancePercent);
  const roll = opts.roll != null ? opts.roll : (b.randomMinPercent + state.rng.next() * (100 - b.randomMinPercent)) / 100;
  let dmg = b.damageScale * move.power * (atk / def) + 2;
  if (attacker.types.includes(move.type)) dmg *= b.sameTypeBonus;
  dmg *= eff * roll * (crit ? b.critMultiplier : 1);
  return { damage: Math.max(1, Math.floor(dmg)), eff, crit };
}

function label(state, side) {
  const f = activeOf(state, side);
  return side === 'foe' ? `The foe's ${f.name}` : `Your ${f.name}`;
}

function setHp(state, side, events, hp) {
  const f = activeOf(state, side);
  f.hp = Math.max(0, Math.min(f.maxHp, Math.round(hp)));
  events.push({ t: 'hp', side, idx: state.sides[side].active, hp: f.hp });
}

function checkFaint(state, side, events) {
  const f = activeOf(state, side);
  if (f.hp > 0 || f.faintLogged) return;
  f.faintLogged = true;
  f.status = null;
  clearTiming(f);
  events.push({ t: 'faint', side, idx: state.sides[side].active });
  events.push({ t: 'msg', text: `${label(state, side)} fainted!` });
  if (!living(state, side).length && !state.winner) {
    state.winner = other(side);
    state.phase = 'over';
  }
}

function applyStatus(state, side, status, events, announceFail) {
  const f = activeOf(state, side);
  if (f.hp <= 0) return;
  const immune = (state.data.settings.statusImmunity[status] || []).some((t) => f.types.includes(t));
  if (f.status || immune) {
    if (announceFail) events.push({ t: 'msg', text: immune ? `It doesn't affect ${label(state, side).replace(/^The/, 'the').replace(/^Your/, 'your')}.` : 'But it failed!' });
    return;
  }
  const b = state.data.settings.battle;
  f.status = status;
  if (status === 'sleep') f.sleepTurns = b.sleepMinTurns + state.rng.int(b.sleepMaxTurns - b.sleepMinTurns + 1);
  const text = { burn: 'was burned', poison: 'was poisoned', paralysis: 'was paralysed', sleep: 'fell asleep' }[status];
  events.push({ t: 'status', side, idx: state.sides[side].active, status });
  events.push({ t: 'msg', text: `${label(state, side)} ${text}!` });
}

function applyStage(state, side, stat, stages, events) {
  const f = activeOf(state, side);
  if (f.hp <= 0) return;
  const before = f.stages[stat];
  f.stages[stat] = Math.max(-6, Math.min(6, before + stages));
  if (f.stages[stat] === before) {
    events.push({ t: 'msg', text: `${label(state, side)}'s ${STAT_NAMES[stat]} can't go any ${stages > 0 ? 'higher' : 'lower'}!` });
    return;
  }
  const word = stages > 0 ? (stages > 1 ? 'rose sharply' : 'rose') : stages < -1 ? 'fell sharply' : 'fell';
  events.push({ t: 'stages', side, idx: state.sides[side].active, stages: { ...f.stages } });
  events.push({ t: 'msg', text: `${label(state, side)}'s ${STAT_NAMES[stat]} ${word}!` });
}

// A chosen switch (the outgoing creature still standing) adds `from`, the outgoing creature's
// team index, to the switch event so the interface can show it being withdrawn. A replacement
// for a fainted creature has no `from`.
function doSwitch(state, side, idx, events) {
  const s = state.sides[side];
  const from = s.active;
  const old = s.team[from];
  old.stages = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  clearTiming(old);
  s.active = idx;
  s.activeSince = state.turn;
  const f = s.team[idx];
  events.push(old.hp > 0 ? { t: 'switch', side, idx, from } : { t: 'switch', side, idx });
  events.push({ t: 'msg', text: side === 'foe' ? `${s.name} sent out ${f.name}!` : `Go, ${f.name}!` });
}

// ---------- Timing moves: Protect, two-turn moves and recharge moves (ticket #11) ----------

const hasEffect = (move, type) => !!move && (move.effects || []).some((e) => e.type === type);

// Forgets any charge, recharge or Protect streak (on faint and when the creature leaves battle).
function clearTiming(f) {
  f.protected = false;
  f.protectStreak = 0;
  f.charging = null;
  f.mustRecharge = false;
}

// The action a side has to take this turn, or null if it may choose freely:
// { type: 'recharge' } after a recharge move hit, or { type: 'move', index } for the second turn
// of a two-turn move.
export function lockedAction(state, side) {
  const f = activeOf(state, side);
  if (!f || f.hp <= 0) return null;
  if (f.mustRecharge) return { type: 'recharge' };
  if (f.charging != null) return { type: 'move', index: f.charging };
  return null;
}

// Protect: fails if the foe has already moved this turn. Used again right after it worked, it
// works with chance (protectRepeatChancePercent / 100) ^ (Protects in a row that worked). The
// random number is drawn only for such a repeat.
function tryProtect(state, side, events, movedSecond) {
  const f = activeOf(state, side);
  let works = !movedSecond;
  if (works && f.protectStreak > 0) {
    const pct = state.data.settings.battle.protectRepeatChancePercent;
    works = state.rng.next() < Math.pow(pct / 100, f.protectStreak);
  }
  if (!works) {
    f.protectStreak = 0;
    events.push({ t: 'msg', text: 'But it failed!' });
    return;
  }
  f.protected = true;
  f.protectStreak++;
  events.push({ t: 'protect', side, idx: state.sides[side].active });
  events.push({ t: 'msg', text: `${label(state, side)} protected itself!` });
}

// True (and says so) when the target side is shielded by Protect this turn.
function blockedByProtect(state, targetSide, events) {
  if (!activeOf(state, targetSide).protected) return false;
  events.push({ t: 'blocked', side: targetSide, idx: state.sides[targetSide].active });
  events.push({ t: 'msg', text: `${label(state, targetSide)} protected itself!` });
  return true;
}

// First turn of a two-turn move: costs 1 PP, deals nothing and draws no random numbers.
function startCharge(state, side, move, slot, events) {
  const f = activeOf(state, side);
  f.pp[slot]--;
  f.charging = slot;
  const idx = state.sides[side].active;
  events.push({ t: 'move', side, idx, move: move.id, slot, pp: f.pp[slot] });
  events.push({ t: 'msg', text: `${label(state, side)} used ${move.name}!` });
  events.push({ t: 'charge', side, idx, move: move.id, slot });
  events.push({ t: 'msg', text: `${label(state, side)} is gathering power!` });
}

// The turn after a recharge move hit: the creature does nothing.
function doRecharge(state, side, events) {
  const f = activeOf(state, side);
  f.mustRecharge = false;
  events.push({ t: 'recharge', side, idx: state.sides[side].active });
  events.push({ t: 'msg', text: `${label(state, side)} must recharge!` });
}

// The fallback attack, used when every move is out of PP: always hits, then hurts the user.
function doFallback(state, side, move, events) {
  const foeSide = other(side);
  const me = activeOf(state, side);
  const foe = activeOf(state, foeSide);
  events.push({ t: 'fallback', side, idx: state.sides[side].active });
  events.push({ t: 'msg', text: `${label(state, side)} has no moves left!` });
  events.push({ t: 'msg', text: `${label(state, side)} lashes out in desperation!` });
  if (foe.hp <= 0) {
    events.push({ t: 'msg', text: 'But there was no target!' });
    return;
  }
  if (blockedByProtect(state, foeSide, events)) return;
  const { damage, crit } = calcDamage(state, me, foe, move);
  events.push({ t: 'anim', side, kind: 'attack' });
  setHp(state, foeSide, events, foe.hp - damage);
  if (crit) events.push({ t: 'msg', text: 'A critical hit!' });
  const pct = state.data.settings.battle.fallbackSelfDamagePercent;
  if (pct > 0) {
    setHp(state, side, events, me.hp - Math.max(1, Math.floor((me.maxHp * pct) / 100)));
    events.push({ t: 'msg', text: `${label(state, side)} was hurt by the strain!` });
  }
  checkFaint(state, foeSide, events);
  checkFaint(state, side, events);
}

// slot is the move's index in the creature's move list, or null for the fallback attack.
// movedSecond is true when the other side has already moved this turn.
function doMove(state, side, move, slot, events, movedFirst, movedSecond) {
  const b = state.data.settings.battle;
  const foeSide = other(side);
  const me = activeOf(state, side);
  const foe = activeOf(state, foeSide);
  if (me.hp <= 0 || state.phase === 'over') return;

  if (me.status === 'sleep') {
    if (me.sleepTurns > 0) {
      me.sleepTurns--;
      me.charging = null; // a lost turn cancels a two-turn move's charge
      events.push({ t: 'msg', text: `${label(state, side)} is fast asleep.` });
      return;
    }
    me.status = null;
    events.push({ t: 'status', side, idx: state.sides[side].active, status: null });
    events.push({ t: 'msg', text: `${label(state, side)} woke up!` });
  }
  if (me.flinched) {
    me.charging = null;
    events.push({ t: 'msg', text: `${label(state, side)} flinched and couldn't move!` });
    return;
  }
  if (me.status === 'paralysis' && state.rng.chance(b.paralysisSkipChancePercent)) {
    me.charging = null;
    events.push({ t: 'msg', text: `${label(state, side)} is paralysed! It can't move!` });
    return;
  }

  if (slot == null) {
    doFallback(state, side, move, events);
    return;
  }
  // A two-turn move charges on its first turn. Its second turn costs no PP.
  const striking = me.charging === slot;
  if (!striking && hasEffect(move, 'twoTurn')) {
    startCharge(state, side, move, slot, events);
    return;
  }
  me.charging = null;
  // The move is now used (it counts even if it then misses or fails), so it costs 1 PP.
  // Draws no random numbers.
  if (!striking) me.pp[slot]--;
  events.push({ t: 'move', side, idx: state.sides[side].active, move: move.id, slot, pp: me.pp[slot] });
  events.push({ t: 'msg', text: `${label(state, side)} used ${move.name}!` });
  // Effects that are not supported yet (see UNSUPPORTED in data.js) are skipped entirely.
  const effects = supportedEffects(move);
  // highCrit only changes the critical-hit chance of damage, so it does not count as "doing something".
  const doesSomething = effects.some((e) => e.type !== 'highCrit');
  if (move.category === 'status' && !doesSomething) {
    events.push({ t: 'msg', text: 'But nothing happened!' });
    return;
  }
  const needsTarget = move.category !== 'status' || effects.some((e) => e.type === 'status' || e.target === 'foe');
  if (needsTarget && foe.hp <= 0) {
    events.push({ t: 'msg', text: 'But there was no target!' });
    return;
  }
  if (needsTarget && blockedByProtect(state, foeSide, events)) return;
  if (move.accuracy != null && !state.rng.chance(move.accuracy)) {
    events.push({ t: 'msg', text: 'It missed!' });
    return;
  }

  // Any physical or special move, with or without power, does nothing to a type immune to it.
  // This draws no random numbers (calcDamage returns before its rolls when immune).
  if (move.category !== 'status' && effectiveness(state.data, move.type, foe.types) === 0) {
    events.push({ t: 'msg', text: `It doesn't affect ${foe.name}...` });
    return;
  }
  // An attack with no power and nothing else it can do yet.
  if (!isAttack(move) && !doesSomething) {
    events.push({ t: 'msg', text: 'But nothing happened!' });
    return;
  }

  let dealt = 0;
  if (isAttack(move)) {
    const { damage, eff, crit } = calcDamage(state, me, foe, move);
    dealt = Math.min(damage, foe.hp);
    events.push({ t: 'anim', side, kind: 'attack' });
    setHp(state, foeSide, events, foe.hp - damage);
    if (crit) events.push({ t: 'msg', text: 'A critical hit!' });
    if (eff > 1) events.push({ t: 'msg', text: "It's super effective!" });
    else if (eff < 1) events.push({ t: 'msg', text: "It's not very effective..." });
  }

  for (const e of effects) {
    if (e.chance != null && e.chance < 100 && !state.rng.chance(e.chance)) continue;
    if (e.type === 'status') applyStatus(state, foeSide, e.status, events, move.category === 'status');
    else if (e.type === 'stage') applyStage(state, e.target === 'self' ? side : foeSide, e.stat, e.stages, events);
    else if (e.type === 'recoil' && dealt > 0) {
      setHp(state, side, events, me.hp - Math.max(1, Math.floor((dealt * e.percent) / 100)));
      events.push({ t: 'msg', text: `${label(state, side)} was hurt by recoil!` });
    } else if (e.type === 'drain' && dealt > 0 && me.hp < me.maxHp) {
      setHp(state, side, events, me.hp + Math.max(1, Math.floor((dealt * e.percent) / 100)));
      events.push({ t: 'msg', text: `${label(state, side)} drained some energy!` });
    } else if (e.type === 'heal') {
      if (me.hp >= me.maxHp) events.push({ t: 'msg', text: "But its HP is already full!" });
      else {
        setHp(state, side, events, me.hp + Math.floor((me.maxHp * e.percent) / 100));
        events.push({ t: 'msg', text: `${label(state, side)} recovered health!` });
      }
    } else if (e.type === 'flinch' && movedFirst && foe.hp > 0) foe.flinched = true;
    else if (e.type === 'protect') tryProtect(state, side, events, movedSecond);
  }
  // The move hit, so a recharge move costs the user its next turn.
  if (hasEffect(move, 'recharge')) me.mustRecharge = true;

  checkFaint(state, foeSide, events);
  checkFaint(state, side, events);
}

// Throws if a side's action is not allowed right now (the engine refuses it).
function checkAction(state, side, a) {
  const s = state.sides[side];
  const f = activeOf(state, side);
  if (!a) throw new Error('Missing action');
  const locked = lockedAction(state, side);
  if (locked) {
    if (a.type === locked.type && a.index === locked.index) return; // the locked move costs no PP
    throw new Error(locked.type === 'recharge'
      ? `${f.name} must recharge this turn, so it cannot do anything else`
      : `${f.name} is charging ${state.data.moveById[f.moves[locked.index]].name}, so it must use that move this turn`);
  }
  if (a.type === 'recharge') throw new Error(`${f.name} has nothing to recharge from`);
  if (a.type === 'switch') {
    const target = s.team[a.index];
    if (!target || target.hp <= 0 || a.index === s.active) throw new Error('Invalid switch');
  } else if (a.type === 'move') {
    const move = Number.isInteger(a.index) ? state.data.moveById[f.moves[a.index]] : null;
    if (!move) throw new Error('Invalid move');
    if (!(f.pp[a.index] > 0)) throw new Error(`${f.name}'s ${move.name} has no PP left`);
  } else if (a.type === 'fallback') {
    if (!outOfMoves(f)) throw new Error(`${f.name} still has moves with PP left, so it cannot use the fallback attack`);
  } else {
    throw new Error(`Unknown action type "${a.type}"`);
  }
}

// Runs one full turn. Each action is { type: 'move', index }, { type: 'switch', index },
// { type: 'fallback' } (only allowed when every move of the active creature is out of PP) or
// { type: 'recharge' } (only, and then required, when lockedAction says so). While a side is
// locked (see lockedAction) its action must be exactly the locked one.
// pickFoeSwitch(state) chooses the foe's replacement when its creature faints.
export function runTurn(state, playerAction, foeAction, pickFoeSwitch) {
  if (state.phase !== 'choose') throw new Error(`Cannot take a turn during phase "${state.phase}"`);
  const events = [];
  const actions = { player: playerAction, foe: foeAction };
  // Both actions are checked before anything changes, so a refused action leaves the battle as it was.
  for (const side of ['player', 'foe']) checkAction(state, side, actions[side]);
  state.turn++;
  for (const side of ['player', 'foe']) {
    activeOf(state, side).flinched = false;
    activeOf(state, side).protected = false;
  }

  for (const side of ['player', 'foe']) {
    const a = actions[side];
    if (a.type === 'switch') doSwitch(state, side, a.index, events);
  }
  for (const side of ['player', 'foe']) {
    if (actions[side].type === 'recharge') doRecharge(state, side, events);
  }

  const movers = ['player', 'foe']
    .filter((side) => actions[side].type === 'move' || actions[side].type === 'fallback')
    .map((side) => {
      const f = activeOf(state, side);
      const a = actions[side];
      const slot = a.type === 'move' ? a.index : null;
      const move = slot == null ? fallbackMove(state.data) : state.data.moveById[f.moves[slot]];
      return { side, move, slot, priority: move.priority || 0, speed: effectiveSpeed(f), tie: state.rng.next() };
    })
    .sort((a, b) => b.priority - a.priority || b.speed - a.speed || b.tie - a.tie);

  movers.forEach((m, i) => doMove(state, m.side, m.move, m.slot, events, i === 0 && movers.length > 1, i > 0));
  endProtectStreaks(state);

  // End-of-turn damage from burn and poison.
  const b = state.data.settings.battle;
  for (const side of ['player', 'foe']) {
    if (state.phase === 'over') break;
    const f = activeOf(state, side);
    if (f.hp <= 0) continue;
    const pct = f.status === 'burn' ? b.burnDamagePercent : f.status === 'poison' ? b.poisonDamagePercent : 0;
    if (!pct) continue;
    setHp(state, side, events, f.hp - Math.max(1, Math.floor((f.maxHp * pct) / 100)));
    events.push({ t: 'msg', text: `${label(state, side)} was hurt by its ${f.status}!` });
    checkFaint(state, side, events);
  }

  if (state.phase !== 'over') {
    if (activeOf(state, 'foe').hp <= 0) {
      const alive = living(state, 'foe');
      const pick = pickFoeSwitch ? pickFoeSwitch(state) : alive[0];
      doSwitch(state, 'foe', alive.includes(pick) ? pick : alive[0], events);
    }
    if (activeOf(state, 'player').hp <= 0) state.phase = 'forceSwitch';
  }
  if (state.phase === 'over') events.push({ t: 'over', winner: state.winner });
  return events;
}

// A Protect streak only lasts while Protect keeps working: any turn without a working Protect
// (another move, a miss, a lost turn, a recharge) ends it.
function endProtectStreaks(state) {
  for (const side of ['player', 'foe']) {
    const f = activeOf(state, side);
    if (!f.protected) f.protectStreak = 0;
  }
}

// Used when the player's creature has fainted and they must send in another.
export function forceSwitch(state, index) {
  if (state.phase !== 'forceSwitch') throw new Error('No switch is needed right now');
  const target = state.sides.player.team[index];
  if (!target || target.hp <= 0) throw new Error('Invalid switch');
  const events = [];
  doSwitch(state, 'player', index, events);
  state.phase = 'choose';
  return events;
}
