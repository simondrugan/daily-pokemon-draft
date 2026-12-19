import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTestData, loadFixtureData } from './helpers.js';
import { createBattle, runTurn, forceSwitch, calcDamage, living, activeOf, stageMult, usableMoves, outOfMoves, fallbackMove, lockedAction } from '../public/js/engine.js';
import { chooseAction, chooseSwitch } from '../public/js/ai.js';
import { generateDraft } from '../public/js/draft.js';
import { makeRng } from '../public/js/rng.js';

const data = loadFixtureData();
const team = (d, seed) => generateDraft(d, seed).map((round) => round[0]);

// The fixture data with a different champion team, for testing one move at a time.
const withChampion = (teamSlots) => ({ ...data, champion: { ...data.champion, team: teamSlots } });
const idle = withChampion([{ creature: 'copyclay', moves: ['mimic-dance'] }]);
const msgs = (events) => events.filter((e) => e.t === 'msg').map((e) => e.text);
const snapshot = (f) => JSON.stringify({ hp: f.hp, stages: f.stages, status: f.status });
// The player's action for the n-th turn of a scripted battle: cycles through the moves that
// still have PP, and uses the fallback attack once all are empty. A locked creature (recharging
// or finishing a two-turn move) takes its locked action.
const pilot = (state, n) => {
  const locked = lockedAction(state, 'player');
  if (locked) return locked;
  const usable = usableMoves(activeOf(state, 'player'));
  return usable.length ? { type: 'move', index: usable[n % usable.length] } : { type: 'fallback' };
};

test('super-effective hits do double damage and same-type attacks get a bonus', () => {
  const state = createBattle(data, [{ creature: 'puddlefin', moves: ['tide-pulse', 'volt-pulse'] }], 1);
  const me = activeOf(state, 'player');
  const fire = { ...me, types: ['fire'] };
  const neutral = { ...me, types: ['normal'] };
  const opts = { crit: false, roll: 1 };
  const strong = calcDamage(state, me, fire, data.moveById['tide-pulse'], opts).damage;
  const plain = calcDamage(state, me, neutral, data.moveById['tide-pulse'], opts).damage;
  assert.ok(Math.abs(strong - plain * 2) <= 2);
  const offType = calcDamage(state, me, neutral, data.moveById['volt-pulse'], opts).damage;
  assert.ok(plain > offType, 'same-type bonus applies');
  assert.equal(calcDamage(state, me, { ...me, types: ['ghost'] }, data.moveById['bonk'], opts).damage, 0);
});

test('stat stages scale symmetrically', () => {
  assert.equal(stageMult(2), 2);
  assert.equal(stageMult(-2), 0.5);
  assert.equal(stageMult(0), 1);
});

test('a status move with only unsupported effects (or none) says "But nothing happened!" and changes nothing', () => {
  // Fog Veil used to be the example here; its protect now runs in battle (#11), so the evasion
  // raise it also has stands on its own as the unsupported-only move.
  const mist = { id: 'test-mist', name: 'Test Mist', type: 'normal', category: 'status', power: 0, accuracy: null, pp: 10,
    effects: [{ type: 'stage', target: 'self', stat: 'evasion', stages: 1 }] };
  const d = { ...idle, moveById: { ...idle.moveById, [mist.id]: mist } };
  for (const moveId of ['test-mist', 'mimic-dance']) {
    const state = createBattle(d, [{ creature: 'wispling', moves: [moveId] }], 7);
    const before = [snapshot(activeOf(state, 'player')), snapshot(activeOf(state, 'foe'))];
    const events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
    const text = msgs(events);
    const used = text.indexOf(`Your Wispling used ${state.data.moveById[moveId].name}!`);
    assert.ok(used >= 0);
    assert.equal(text[used + 1], 'But nothing happened!');
    assert.ok(text.includes("The foe's Copyclay used Mimic Dance!"));
    assert.deepEqual([snapshot(activeOf(state, 'player')), snapshot(activeOf(state, 'foe'))], before);
    assert.ok(!events.some((e) => ['hp', 'stages', 'status'].includes(e.t)));
    assert.ok(!text.some((t) => t.includes('undefined')));
    // The only random numbers drawn were the two speed-tie rolls.
    const rng = makeRng(7);
    rng.next();
    rng.next();
    assert.equal(state.rng.next(), rng.next());
  }
});

test('an attack with no power deals no damage and still runs its effects; with none it says "But nothing happened!"', () => {
  const state = createBattle(idle, [{ creature: 'sproutle', moves: ['hurl-gamble', 'echo-back'] }], 3);
  const me = activeOf(state, 'player');
  const foe = activeOf(state, 'foe');
  for (const id of ['hurl-gamble', 'echo-back']) {
    for (const opts of [{}, { crit: false, roll: 1 }]) {
      const r = calcDamage(state, me, foe, data.moveById[id], opts);
      assert.equal(r.damage, 0);
      assert.ok(!Number.isNaN(r.damage));
    }
  }
  let events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
  assert.equal(foe.hp, foe.maxHp);
  assert.equal(me.stages.spe, 1, 'the supported stage effect still runs');
  assert.ok(!events.some((e) => e.t === 'hp'));
  let text = msgs(events);
  assert.equal(text[text.indexOf('Your Sproutle used Hurl Gamble!') + 1], "Your Sproutle's Speed rose!");

  events = runTurn(state, { type: 'move', index: 1 }, { type: 'move', index: 0 });
  text = msgs(events);
  const used = text.indexOf('Your Sproutle used Echo Back!');
  assert.ok(used >= 0);
  assert.equal(text[used + 1], 'But nothing happened!', text.join(' / '));
  assert.equal(foe.hp, foe.maxHp);
  assert.ok(!events.some((e) => e.t === 'hp' || Number.isNaN(e.hp)));
});

test('"But nothing happened!" comes after the accuracy roll, so it draws the same random numbers', () => {
  const state = createBattle(idle, [{ creature: 'sproutle', moves: ['echo-back'] }], 21);
  runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
  // Two speed-tie rolls, then Echo Back's accuracy roll. Mimic Dance never misses, so draws nothing.
  const rng = makeRng(21);
  for (let i = 0; i < 3; i++) rng.next();
  assert.equal(state.rng.next(), rng.next());

  // A miss still says "It missed!" rather than "But nothing happened!".
  const shaky = { ...data.moveById['echo-back'], id: 'echo-shaky', accuracy: 1 };
  const d = { ...idle, moveById: { ...idle.moveById, 'echo-shaky': shaky } };
  const s2 = createBattle(d, [{ creature: 'sproutle', moves: ['echo-shaky'] }], 21);
  const text = msgs(runTurn(s2, { type: 'move', index: 0 }, { type: 'move', index: 0 }));
  assert.equal(text[text.indexOf('Your Sproutle used Echo Back!') + 1], 'It missed!');
});

test('an attack with no power against an immune type does not affect it and skips its effects', () => {
  // Normal moves do not affect ghost types.
  const ghostIdle = withChampion([{ creature: 'wispling', moves: ['mimic-dance'] }]);
  for (const id of ['hurl-gamble', 'echo-back']) {
    const state = createBattle(ghostIdle, [{ creature: 'sproutle', moves: [id] }], 5);
    const me = activeOf(state, 'player');
    const events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
    const text = msgs(events);
    const used = text.indexOf(`Your Sproutle used ${data.moveById[id].name}!`);
    assert.equal(text[used + 1], "It doesn't affect Wispling...", text.join(' / '));
    assert.equal(me.stages.spe, 0, 'effects are skipped');
    // Same random numbers as before: two speed-tie rolls and one accuracy roll.
    const rng = makeRng(5);
    for (let i = 0; i < 3; i++) rng.next();
    assert.equal(state.rng.next(), rng.next());
  }
});

test('high critical-hit chance works as an effect exactly like the move-level flag', () => {
  const b = data.settings.battle;
  const wail = data.moveById['wail']; // written as {"type": "highCrit"}
  const flag = { ...wail, effects: [], highCrit: true };
  const plain = { ...wail, effects: [] };
  let highCrits = 0;
  for (let seed = 0; seed < 400; seed++) {
    const run = (move) => {
      const state = createBattle(data, [{ creature: 'wispling', moves: ['wail'] }], seed);
      const r = calcDamage(state, activeOf(state, 'player'), activeOf(state, 'foe'), move);
      return { ...r, next: state.rng.next() };
    };
    const a = run(wail);
    assert.deepEqual(a, run(flag), `seed ${seed}`);
    // The first draw is the crit roll, at the high percent; the same number of draws as a plain attack.
    const rng = makeRng(seed);
    assert.equal(a.crit, rng.next() * 100 < b.highCritChancePercent);
    rng.next();
    assert.equal(a.next, rng.next());
    assert.equal(run(plain).next, a.next);
    if (a.crit) highCrits++;
  }
  assert.ok(highCrits > 400 * (b.critChancePercent + 4) / 100, `${highCrits} crits`);
});

test('the AI values stage changes only when they help it', async () => {
  const pick = (moves, seed) => {
    const d = withChampion([{ creature: 'duoduck', moves }]);
    const state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }], seed);
    return chooseAction(state).index;
  };
  for (let seed = 0; seed < 50; seed++) {
    // Goad raises the foe's Attack: worth no more than a move that does nothing.
    assert.equal(pick(['mimic-dance', 'goad'], seed), 0, `seed ${seed}: chose Goad`);
    // Scowl lowers the foe's Attack and Deep Focus raises its own Sp. Attack: both are worth using.
    assert.equal(pick(['mimic-dance', 'scowl'], seed), 1, `seed ${seed}: skipped Scowl`);
    assert.equal(pick(['mimic-dance', 'deep-focus'], seed), 1, `seed ${seed}: skipped Deep Focus`);
  }
  const selfDrop = { id: 'slump', name: 'Slump', type: 'normal', category: 'status', power: 0, accuracy: null, pp: 10,
    effects: [{ type: 'stage', target: 'self', stat: 'def', stages: -1 }] };
  const d = withChampion([{ creature: 'duoduck', moves: ['mimic-dance', 'slump'] }]);
  const dd = { ...d, moveById: { ...d.moveById, slump: selfDrop } };
  const state = createBattle(dd, [{ creature: 'sproutle', moves: ['bonk'] }], 1);
  assert.equal(chooseAction(state).index, 0, 'lowering its own stat is worth nothing');
});

test('unsupported effects on an attack are skipped without drawing random numbers', () => {
  // rime-spray has a 10% "freeze" (not supported yet); a copy with no effects must play out identically.
  const plain = { ...data.moveById['rime-spray'], id: 'rime-plain', effects: [] };
  const variant = { ...idle, moveById: { ...idle.moveById, 'rime-plain': plain } };
  const play = (d, moveId) => {
    const state = createBattle(d, [{ creature: 'puddlefin', moves: [moveId] }], 11);
    const log = [];
    for (let i = 0; i < 4 && state.phase === 'choose'; i++) log.push(runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 }));
    // The two copies have different ids, so compare 'move' events without the id.
    const strip = (e) => (e.t === 'move' ? { ...e, move: '*' } : e);
    return { log: JSON.stringify(log.map((events) => events.map(strip))), next: state.rng.next(), foe: activeOf(state, 'foe') };
  };
  const a = play(idle, 'rime-spray');
  const b = play(variant, 'rime-plain');
  assert.equal(a.log, b.log);
  assert.equal(a.next, b.next);
  assert.equal(a.foe.status, null);
});

// A move that always makes the foe flinch, for testing skipped turns.
const flinchMove = { id: 'test-flinch', name: 'Test Flinch', type: 'normal', category: 'physical', power: 10, accuracy: null, pp: 10,
  effects: [{ type: 'flinch' }] };
const withMove = (d, move) => ({ ...d, moveById: { ...d.moveById, [move.id]: move } });
const moveEvents = (events) => events.filter((e) => e.t === 'move');

test('using a move emits a "move" event with side, active index and move id, just before "used"', () => {
  const d = withChampion([{ creature: 'duoduck', moves: ['mimic-dance'] }, { creature: 'copyclay', moves: ['mimic-dance'] }]);
  const state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }, { creature: 'wispling', moves: ['fog-veil', 'wail'] }], 4);
  runTurn(state, { type: 'switch', index: 1 }, { type: 'move', index: 0 });
  const events = runTurn(state, { type: 'move', index: 1 }, { type: 'move', index: 0 });
  assert.deepEqual(moveEvents(events).sort((a, b) => a.side.localeCompare(b.side)), [
    { t: 'move', side: 'foe', idx: 0, move: 'mimic-dance', slot: 0, pp: 8 },
    { t: 'move', side: 'player', idx: 1, move: 'wail', slot: 1, pp: 14 },
  ]);
  for (const e of moveEvents(events)) {
    const next = events[events.indexOf(e) + 1];
    const f = state.sides[e.side].team[e.idx];
    assert.equal(next.t, 'msg');
    assert.match(next.text, new RegExp(`${f.name} used ${d.moveById[e.move].name}!$`));
  }
});

test('a move that misses still emits a "move" event', () => {
  const shaky = { ...data.moveById['bonk'], id: 'bonk-shaky', accuracy: 1 };
  const state = createBattle(withMove(idle, shaky), [{ creature: 'sproutle', moves: ['bonk-shaky'] }], 21);
  const events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes('It missed!'));
  assert.deepEqual(moveEvents(events).find((e) => e.side === 'player'), { t: 'move', side: 'player', idx: 0, move: 'bonk-shaky', slot: 0, pp: 34 });
});

test('no "move" event when the creature flinches, is fully paralysed or is asleep', () => {
  // Flinch: the fast foe always flinches the slow player.
  const fast = withMove(withChampion([{ creature: 'sparkit', moves: ['test-flinch'] }]), flinchMove);
  let state = createBattle(fast, [{ creature: 'pebblet', moves: ['bonk'] }], 2);
  let events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes("Your Pebblet flinched and couldn't move!"));
  assert.deepEqual(moveEvents(events), [{ t: 'move', side: 'foe', idx: 0, move: 'test-flinch', slot: 0, pp: 9 }]);

  // Full paralysis, made certain through the setting.
  const b = data.settings.battle;
  const stuck = { ...idle, settings: { ...idle.settings, battle: { ...b, paralysisSkipChancePercent: 100 } } };
  state = createBattle(stuck, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  activeOf(state, 'player').status = 'paralysis';
  events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes("Your Sproutle is paralysed! It can't move!"));
  assert.ok(!moveEvents(events).some((e) => e.side === 'player'));

  // Asleep.
  state = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  Object.assign(activeOf(state, 'player'), { status: 'sleep', sleepTurns: 2 });
  events = runTurn(state, { type: 'move', index: 0 }, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes('Your Sproutle is fast asleep.'));
  assert.ok(!moveEvents(events).some((e) => e.side === 'player'));
});

test('"move" events name a known move, match the "used" messages, and seeded battles end as before', () => {
  // Winner, turns and next random number per seed, recorded from the engine before "move" events existed.
  // Seeds 2 and 3 were re-recorded when PP limits arrived (ticket #2): the champion's Cragmaw runs
  // out of Crag Slam (pp 5) on turn 6 and turn 9, so those battles now go differently. They were
  // ['foe', 12, 303410126] and ['foe', 15, 902601570]. Seeds 1, 4 and 5 never run a move out of PP.
  const before = [['foe', 22, 26423230], ['foe', 15, 118734901], ['foe', 15, 384400092], ['foe', 8, 984934699], ['foe', 10, 361782834]];
  // The recording predates the champion's voluntary switching (#1), so it is turned off here;
  // switching has its own tests in ai.test.js.
  const noSwitching = { ...data, settings: { ...data.settings, ai: { ...data.settings.ai, switchEagerness: 0 } } };
  [1, 2, 3, 4, 5].forEach((seed, n) => {
    const s = createBattle(noSwitching, team(data, seed), seed);
    let i = 0;
    while (s.phase !== 'over' && i < 300) {
      if (s.phase === 'forceSwitch') { forceSwitch(s, living(s, 'player')[0]); continue; }
      const events = runTurn(s, pilot(s, i++), chooseAction(s), chooseSwitch);
      for (const e of moveEvents(events)) {
        assert.ok(s.sides[e.side].team[e.idx].moves.includes(e.move), JSON.stringify(e));
        assert.equal(events[events.indexOf(e) + 1].t, 'msg');
      }
      assert.equal(moveEvents(events).length, msgs(events).filter((t) => / used .+!$/.test(t)).length);
    }
    assert.deepEqual([s.winner, s.turn, Math.floor(s.rng.next() * 1e9)], before[n], `seed ${seed}`);
  });
});

test('the champion keeps its fixed moves, even a creature with no attack', () => {
  const state = createBattle(data, team(data, 1), 1);
  data.champion.team.forEach((slot, i) => assert.deepEqual(state.sides.foe.team[i].moves, slot.moves));
});

test('battles are deterministic for a given seed and actions', () => {
  for (const d of [data, loadTestData()]) {
    const run = () => {
      const s = createBattle(d, team(d, 5), 99);
      const log = [];
      for (let i = 0; i < 8 && s.phase === 'choose'; i++) {
        log.push(runTurn(s, pilot(s, i), chooseAction(s), chooseSwitch));
      }
      return JSON.stringify(log);
    };
    assert.equal(run(), run());
  }
});

function playRandomBattles(d, count) {
  for (let seed = 0; seed < count; seed++) {
    const rng = makeRng(seed + 1000);
    const state = createBattle(d, team(d, seed), seed);
    let guard = 0;
    while (state.phase !== 'over') {
      assert.ok(++guard < 2000, `battle ${seed} did not finish`);
      if (state.phase === 'forceSwitch') {
        forceSwitch(state, rng.pick(living(state, 'player')));
        continue;
      }
      const bench = living(state, 'player').filter((i) => i !== state.sides.player.active);
      const usable = usableMoves(activeOf(state, 'player'));
      const action = lockedAction(state, 'player') || (bench.length && rng.chance(10)
        ? { type: 'switch', index: rng.pick(bench) }
        : usable.length ? { type: 'move', index: rng.pick(usable) } : { type: 'fallback' });
      const events = runTurn(state, action, chooseAction(state), chooseSwitch);
      assert.ok(events.length > 0);
      for (const e of events) {
        if (e.t === 'msg') assert.ok(!e.text.includes('undefined') && !e.text.includes('NaN'), e.text);
        if (e.t === 'hp') assert.ok(Number.isInteger(e.hp), `battle ${seed}: hp ${e.hp}`);
      }
      for (const side of ['player', 'foe']) {
        for (const f of state.sides[side].team) assert.ok(f.hp >= 0 && f.hp <= f.maxHp);
      }
    }
    assert.ok(['player', 'foe'].includes(state.winner));
    assert.equal(living(state, state.winner === 'player' ? 'foe' : 'player').length, 0);
  }
}

test('random battles always finish with a winner and consistent state', () => {
  playRandomBattles(data, 300);
});

test('random battles on the shipped data finish without errors', () => {
  playRandomBattles(loadTestData(), 100);
});

test('a switch cannot target a fainted creature or the active one', () => {
  const state = createBattle(data, team(data, 1), 1);
  assert.throws(() => runTurn(state, { type: 'switch', index: 0 }, { type: 'move', index: 0 }));
});

// --- PP: limited uses per move (ticket #2) ---

const turn = (state, playerAction, foeAction = { type: 'move', index: 0 }) => runTurn(state, playerAction, foeAction);
const withBattle = (d, patch) => ({ ...d, settings: { ...d.settings, battle: { ...d.settings.battle, ...patch } } });
// Every move of the fighter set to 0 PP.
const drain = (f) => f.pp.fill(0);

test('each creature starts with the pp from moves.json for every move slot', () => {
  const state = createBattle(data, [{ creature: 'sproutle', moves: ['bonk', 'sap-bite', 'drowse-pollen'] }], 1);
  const me = activeOf(state, 'player');
  assert.deepEqual(me.pp, [35, 15, 15]);
  assert.deepEqual(me.maxPp, [35, 15, 15]);
  data.champion.team.forEach((slot, i) => {
    assert.deepEqual(state.sides.foe.team[i].pp, slot.moves.map((id) => data.moveById[id].pp));
  });
  // The shipped data too.
  const real = loadTestData();
  const s2 = createBattle(real, team(real, 1), 1);
  for (const f of [...s2.sides.player.team, ...s2.sides.foe.team]) {
    assert.deepEqual(f.pp, f.moves.map((id) => real.moveById[id].pp), f.name);
  }
});

test('using a move costs 1 PP, and the "move" event says which slot and how much PP is left', () => {
  const state = createBattle(idle, [{ creature: 'sproutle', moves: ['scowl', 'bonk'] }], 4);
  const me = activeOf(state, 'player');
  for (let n = 1; n <= 3; n++) {
    const events = turn(state, { type: 'move', index: 1 });
    assert.deepEqual(moveEvents(events).find((e) => e.side === 'player'), { t: 'move', side: 'player', idx: 0, move: 'bonk', slot: 1, pp: 35 - n });
    assert.deepEqual(me.pp, [30, 35 - n]);
  }
  assert.deepEqual(me.maxPp, [30, 35], 'maxPp never changes');
  assert.equal(activeOf(state, 'foe').pp[0], 10 - 3, 'the champion pays PP too');
});

test('a move that misses still costs PP, and so does one with no target', () => {
  const shaky = { ...data.moveById['bonk'], id: 'bonk-shaky', accuracy: 1 };
  const state = createBattle(withMove(idle, shaky), [{ creature: 'sproutle', moves: ['bonk-shaky'] }], 21);
  const events = turn(state, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes('It missed!'));
  assert.equal(activeOf(state, 'player').pp[0], 34);
});

test('a turn lost to flinching, paralysis or sleep costs no PP', () => {
  const fast = withMove(withChampion([{ creature: 'sparkit', moves: ['test-flinch'] }]), flinchMove);
  let state = createBattle(fast, [{ creature: 'pebblet', moves: ['bonk'] }], 2);
  let events = turn(state, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes("Your Pebblet flinched and couldn't move!"));
  assert.equal(activeOf(state, 'player').pp[0], 35);

  const stuck = withBattle(idle, { paralysisSkipChancePercent: 100 });
  state = createBattle(stuck, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  activeOf(state, 'player').status = 'paralysis';
  events = turn(state, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes("Your Sproutle is paralysed! It can't move!"));
  assert.equal(activeOf(state, 'player').pp[0], 35);

  state = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  Object.assign(activeOf(state, 'player'), { status: 'sleep', sleepTurns: 2 });
  events = turn(state, { type: 'move', index: 0 });
  assert.ok(msgs(events).includes('Your Sproutle is fast asleep.'));
  assert.equal(activeOf(state, 'player').pp[0], 35);

  // A creature that faints before its turn comes also pays nothing.
  state = createBattle(withChampion([{ creature: 'sparkit', moves: ['volt-pulse'] }]), [{ creature: 'puddlefin', moves: ['tide-pulse'] }], 3);
  activeOf(state, 'player').hp = 1;
  turn(state, { type: 'move', index: 0 });
  assert.equal(activeOf(state, 'player').hp, 0);
  assert.equal(activeOf(state, 'player').pp[0], 20);
});

test('a move with no PP left is refused, and a refused turn changes nothing', () => {
  const state = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk', 'scowl'] }], 6);
  const me = activeOf(state, 'player');
  me.pp[0] = 0;
  const before = JSON.stringify({ sides: state.sides, turn: state.turn });
  assert.throws(() => turn(state, { type: 'move', index: 0 }), /Sproutle's Bonk has no PP left/);
  // The champion's empty move is refused the same way.
  activeOf(state, 'foe').pp[0] = 0;
  assert.throws(() => turn(state, { type: 'move', index: 1 }), /Copyclay's Mimic Dance has no PP left/);
  activeOf(state, 'foe').pp[0] = 10;
  assert.equal(JSON.stringify({ sides: state.sides, turn: state.turn }), before);
  assert.equal(state.rng.next(), makeRng(6).next(), 'no random numbers were drawn');
  // The fallback attack is refused while any move still has PP, and unknown actions are refused.
  assert.throws(() => turn(createBattle(idle, [{ creature: 'sproutle', moves: ['bonk', 'scowl'] }], 6), { type: 'fallback' }), /still has moves with PP left/);
  assert.throws(() => turn(createBattle(idle, [{ creature: 'sproutle', moves: ['bonk'] }], 6), { type: 'pass' }), /Unknown action type "pass"/);
  // Other moves still work.
  const s2 = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk', 'scowl'] }], 6);
  activeOf(s2, 'player').pp[0] = 0;
  assert.doesNotThrow(() => turn(s2, { type: 'move', index: 1 }));
  assert.deepEqual(usableMoves(activeOf(s2, 'player')), [1]);
});

test('PP left belongs to the creature and is kept when it switches out and back in', () => {
  const state = createBattle(idle, [{ creature: 'sproutle', moves: ['scowl'] }, { creature: 'pebblet', moves: ['scowl'] }], 8);
  turn(state, { type: 'move', index: 0 });
  turn(state, { type: 'move', index: 0 });
  turn(state, { type: 'switch', index: 1 });
  turn(state, { type: 'move', index: 0 });
  turn(state, { type: 'switch', index: 0 });
  assert.equal(state.sides.player.team[0].pp[0], 28);
  assert.equal(state.sides.player.team[1].pp[0], 29);
  turn(state, { type: 'move', index: 0 });
  assert.equal(state.sides.player.team[0].pp[0], 27);
});

test('the fallback attack: typeless physical damage that never misses, then the user loses a share of its max HP', () => {
  const b = data.settings.battle;
  // Normal-type moves cannot touch Wispling (ghost); the typeless fallback can.
  const ghost = withChampion([{ creature: 'wispling', moves: ['mimic-dance'] }]);
  for (let seed = 0; seed < 30; seed++) {
    const state = createBattle(ghost, [{ creature: 'sproutle', moves: ['bonk', 'scowl'] }], seed);
    const me = activeOf(state, 'player');
    const foe = activeOf(state, 'foe');
    drain(me);
    assert.equal(outOfMoves(me), true);
    const events = turn(state, { type: 'fallback' });
    const text = msgs(events);
    const fb = events.find((e) => e.t === 'fallback');
    assert.deepEqual(fb, { t: 'fallback', side: 'player', idx: 0 });
    assert.ok(!moveEvents(events).some((e) => e.side === 'player'), 'no "move" event for the fallback');
    const at = events.indexOf(fb);
    assert.equal(events[at + 1].text, 'Your Sproutle has no moves left!');
    assert.equal(events[at + 2].text, 'Your Sproutle lashes out in desperation!');
    assert.ok(!text.includes('It missed!') && !text.some((t) => /effective|doesn't affect/.test(t)), text.join(' / '));
    // Damage through the normal formula with power fallbackPower, no type bonus.
    const move = fallbackMove(data);
    assert.deepEqual([move.name, move.type, move.category, move.power, move.accuracy], [b.fallbackName, null, 'physical', b.fallbackPower, null]);
    const dealt = foe.maxHp - foe.hp;
    const low = calcDamage(state, me, foe, move, { crit: false, roll: b.randomMinPercent / 100 }).damage;
    const high = calcDamage(state, me, foe, move, { crit: true, roll: 1 }).damage;
    assert.ok(dealt >= low && dealt <= high, `seed ${seed}: dealt ${dealt}, expected ${low}-${high}`);
    // Then the user loses fallbackSelfDamagePercent of its max HP.
    const self = Math.max(1, Math.floor((me.maxHp * b.fallbackSelfDamagePercent) / 100));
    assert.equal(me.hp, me.maxHp - self);
    assert.ok(text.includes('Your Sproutle was hurt by the strain!'));
    assert.deepEqual(me.pp, [0, 0], 'no PP goes below 0');
  }
});

test('fallback self-damage follows the settings, is at least 1 HP, and can make the user faint', () => {
  // A higher setting.
  let state = createBattle(withBattle(idle, { fallbackSelfDamagePercent: 50 }), [{ creature: 'sproutle', moves: ['bonk'] }], 2);
  let me = activeOf(state, 'player');
  drain(me);
  turn(state, { type: 'fallback' });
  assert.equal(me.hp, me.maxHp - Math.floor(me.maxHp / 2));

  // 0% hurts nothing; a tiny percent still costs 1 HP.
  state = createBattle(withBattle(idle, { fallbackSelfDamagePercent: 0 }), [{ creature: 'sproutle', moves: ['bonk'] }], 2);
  me = activeOf(state, 'player');
  drain(me);
  let events = turn(state, { type: 'fallback' });
  assert.equal(me.hp, me.maxHp);
  assert.ok(!msgs(events).some((t) => t.includes('strain')));
  state = createBattle(withBattle(idle, { fallbackSelfDamagePercent: 0.01 }), [{ creature: 'sproutle', moves: ['bonk'] }], 2);
  me = activeOf(state, 'player');
  drain(me);
  turn(state, { type: 'fallback' });
  assert.equal(me.hp, me.maxHp - 1);

  // The self-damage can knock out the user; with no one left, the champion wins.
  state = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk'] }], 2);
  me = activeOf(state, 'player');
  drain(me);
  me.hp = 3;
  events = turn(state, { type: 'fallback' });
  assert.equal(me.hp, 0);
  const text = msgs(events);
  assert.ok(text.indexOf('Your Sproutle was hurt by the strain!') < text.indexOf('Your Sproutle fainted!'));
  assert.equal(state.winner, 'foe');
  assert.equal(events.at(-1).t, 'over');

  // With a creature in reserve, the player is asked to send one in.
  state = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk'] }, { creature: 'pebblet', moves: ['bonk'] }], 2);
  me = activeOf(state, 'player');
  drain(me);
  me.hp = 1;
  turn(state, { type: 'fallback' });
  assert.equal(state.phase, 'forceSwitch');
});

test('a skipped turn stops the fallback attack too, and it hurts nothing', () => {
  const stuck = withBattle(idle, { paralysisSkipChancePercent: 100 });
  const state = createBattle(stuck, [{ creature: 'sproutle', moves: ['bonk'] }], 3);
  const me = activeOf(state, 'player');
  drain(me);
  me.status = 'paralysis';
  const events = turn(state, { type: 'fallback' });
  assert.ok(!events.some((e) => e.t === 'fallback'));
  assert.equal(me.hp, me.maxHp);
  assert.equal(activeOf(state, 'foe').hp, activeOf(state, 'foe').maxHp);
});

test('the AI never picks a move with no PP left, and uses the fallback attack when all are empty', () => {
  for (let seed = 0; seed < 50; seed++) {
    const d = withChampion([{ creature: 'duoduck', moves: ['mimic-dance', 'bonk', 'goad'] }]);
    const state = createBattle(d, [{ creature: 'sproutle', moves: ['bonk'] }], seed);
    const champ = activeOf(state, 'foe');
    assert.equal(chooseAction(state).index, 1, `seed ${seed}: Bonk is its best move`);
    champ.pp[1] = 0;
    const pick = chooseAction(state);
    assert.notEqual(pick.index, 1, `seed ${seed}: picked an empty move`);
    assert.equal(pick.type, 'move');
    champ.pp = [0, 0, 1];
    assert.deepEqual(chooseAction(state), { type: 'move', index: 2 }, `seed ${seed}: the only move left`);
    champ.pp = [0, 0, 0];
    assert.deepEqual(chooseAction(state), { type: 'fallback' });
    // And the engine accepts what it chose.
    assert.doesNotThrow(() => runTurn(state, { type: 'move', index: 0 }, chooseAction(state)));
  }
  // The player-side pilot (balance report) uses the same function.
  const state = createBattle(idle, [{ creature: 'sproutle', moves: ['bonk'] }], 1);
  drain(activeOf(state, 'player'));
  assert.deepEqual(chooseAction(state, 'player'), { type: 'fallback' });
});

// Every move with 1 PP, so creatures run dry within a few turns and use the fallback attack a lot.
const scarce = (d) => {
  const moveById = Object.fromEntries(Object.entries(d.moveById).map(([id, m]) => [id, { ...m, pp: 1 }]));
  return { ...d, moveById, moves: d.moves.map((m) => moveById[m.id]) };
};

test('battles where PP runs out finish, stay consistent and repeat exactly for a seed', () => {
  for (const d of [scarce(data), scarce(loadTestData())]) {
    playRandomBattles(d, 60);
    const run = (seed) => {
      const s = createBattle(d, team(d, seed), seed);
      const log = [];
      let fallbacks = 0;
      while (s.phase !== 'over') {
        if (s.phase === 'forceSwitch') { forceSwitch(s, chooseSwitch(s, 'player')); continue; }
        const events = runTurn(s, chooseAction(s, 'player'), chooseAction(s), chooseSwitch);
        fallbacks += events.filter((e) => e.t === 'fallback').length;
        log.push(events);
        for (const side of ['player', 'foe']) for (const f of s.sides[side].team) assert.ok(f.pp.every((n) => Number.isInteger(n) && n >= 0));
      }
      return { log: JSON.stringify(log), next: s.rng.next(), fallbacks };
    };
    let total = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const a = run(seed);
      assert.deepEqual(run(seed), a, `seed ${seed}`);
      total += a.fallbacks;
    }
    assert.ok(total > 0, 'the fallback attack was used');
  }
});
