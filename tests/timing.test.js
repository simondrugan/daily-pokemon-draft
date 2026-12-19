// Timing moves (ticket #11): Protect, two-turn moves and recharge moves.
// The fixture data gets a few test-only moves added in memory, so the rules are tested on
// moves whose numbers never change. Every battle here uses a fixed seed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFixtureRaw } from './helpers.js';
import { buildData } from '../public/js/data.js';
import { createBattle, runTurn, forceSwitch, activeOf, lockedAction, calcDamage } from '../public/js/engine.js';
import { chooseAction, chooseSwitch } from '../public/js/ai.js';
import { makeRng } from '../public/js/rng.js';

const TEST_MOVES = [
  { id: 'test-guard',      name: 'Test Guard',      type: 'normal', category: 'status',   power: 0,   accuracy: null, pp: 10, priority: 4, effects: [{ type: 'protect' }] },
  { id: 'test-slow-guard', name: 'Test Slow Guard', type: 'normal', category: 'status',   power: 0,   accuracy: null, pp: 10, effects: [{ type: 'protect' }] },
  { id: 'test-soar',       name: 'Test Soar',       type: 'normal', category: 'physical', power: 90,  accuracy: 90,   pp: 5,  effects: [{ type: 'twoTurn' }] },
  { id: 'test-last-soar',  name: 'Test Last Soar',  type: 'normal', category: 'physical', power: 90,  accuracy: 100,  pp: 1,  effects: [{ type: 'twoTurn' }] },
  { id: 'test-blast',      name: 'Test Blast',      type: 'normal', category: 'special',  power: 150, accuracy: 100,  pp: 5,  effects: [{ type: 'recharge' }] },
  { id: 'test-wild-blast', name: 'Test Wild Blast', type: 'normal', category: 'special',  power: 150, accuracy: 1,    pp: 5,  effects: [{ type: 'recharge' }] },
  { id: 'test-flinch',     name: 'Test Flinch',     type: 'normal', category: 'physical', power: 10,  accuracy: null, pp: 10, effects: [{ type: 'flinch' }] },
  { id: 'test-lull',       name: 'Test Lull',       type: 'normal', category: 'status',   power: 0,   accuracy: null, pp: 10, effects: [{ type: 'status', status: 'sleep' }] },
];

// The fixture data plus the test moves, run through the real validator. `battle` and `ai`
// override those settings and `foe` replaces the champion's team.
function setup({ battle = {}, ai = {}, foe } = {}) {
  const raw = readFixtureRaw();
  raw.moves.moves.push(...TEST_MOVES);
  Object.assign(raw.settings.battle, battle);
  Object.assign(raw.settings.ai, ai);
  if (foe) raw.champion.team = foe;
  return buildData(raw);
}

const msgs = (events) => events.filter((e) => e.t === 'msg').map((e) => e.text);
const ofType = (events, t) => events.filter((e) => e.t === t);
const move = (index) => ({ type: 'move', index });

test('Protect blocks attacks, foe-targeted status moves and the fallback attack, but not self-targeted moves', () => {
  const d = setup({ foe: [{ creature: 'pebblet', moves: ['bonk', 'sour-sap', 'shell-up'] }] });

  // An attack.
  let state = createBattle(d, [{ creature: 'sparkit', moves: ['test-guard', 'volt-pulse'] }], 1);
  const me = activeOf(state, 'player');
  let events = runTurn(state, move(0), move(0));
  assert.equal(me.hp, me.maxHp);
  assert.deepEqual(ofType(events, 'protect'), [{ t: 'protect', side: 'player', idx: 0 }]);
  assert.deepEqual(ofType(events, 'blocked'), [{ t: 'blocked', side: 'player', idx: 0 }]);
  let text = msgs(events);
  assert.deepEqual(text, ['Your Sparkit used Test Guard!', 'Your Sparkit protected itself!', "The foe's Pebblet used Bonk!", 'Your Sparkit protected itself!']);
  assert.ok(!events.some((e) => e.t === 'hp' || e.t === 'anim'));

  // A status move aimed at the protected side.
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-guard'] }], 2);
  runTurn(state, move(0), move(1));
  assert.equal(activeOf(state, 'player').status, null);

  // A move that only affects its user still works.
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-guard'] }], 3);
  events = runTurn(state, move(0), move(2));
  assert.equal(activeOf(state, 'foe').stages.def, 1);
  assert.equal(ofType(events, 'blocked').length, 0);

  // The fallback attack is blocked, and the user takes no strain from it.
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-guard'] }], 4);
  const foe = activeOf(state, 'foe');
  foe.pp = foe.pp.map(() => 0);
  events = runTurn(state, move(0), { type: 'fallback' });
  assert.equal(activeOf(state, 'player').hp, activeOf(state, 'player').maxHp);
  assert.equal(foe.hp, foe.maxHp);
  assert.equal(ofType(events, 'blocked').length, 1);

  // The shield only lasts one turn.
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-guard', 'volt-pulse'] }], 5);
  runTurn(state, move(0), move(0));
  runTurn(state, move(1), move(0));
  assert.ok(activeOf(state, 'player').hp < activeOf(state, 'player').maxHp);
});

test('Protect fails when the user moves second', () => {
  // Pebblet is slower than Sparkit and Test Slow Guard has no priority.
  const d = setup({ foe: [{ creature: 'sparkit', moves: ['bonk'] }] });
  const state = createBattle(d, [{ creature: 'pebblet', moves: ['test-slow-guard'] }], 6);
  const events = runTurn(state, move(0), move(0));
  const text = msgs(events);
  assert.equal(text[text.indexOf('Your Pebblet used Test Slow Guard!') + 1], 'But it failed!');
  assert.ok(activeOf(state, 'player').hp < activeOf(state, 'player').maxHp);
  assert.equal(activeOf(state, 'player').protectStreak, 0);
  assert.equal(ofType(events, 'protect').length, 0);
});

test('Protect used again in a row works with the chance in settings.json, and draws a random number only then', () => {
  const foe = [{ creature: 'pebblet', moves: ['shell-up'] }];
  const run = (pct, turns, seed = 11) => {
    const state = createBattle(setup({ battle: { protectRepeatChancePercent: pct }, foe }), [{ creature: 'sparkit', moves: ['test-guard', 'mimic-dance'] }], seed);
    return { state, results: turns.map((i) => msgs(runTurn(state, move(i), move(0)))[1]) };
  };
  const worked = 'Your Sparkit protected itself!';
  // 0: a repeat never works. After a failure (or another move) the next one works again.
  assert.deepEqual(run(0, [0, 0, 0, 0]).results, [worked, 'But it failed!', worked, 'But it failed!']);
  assert.deepEqual(run(0, [0, 1, 0]).results, [worked, 'But nothing happened!', worked]);
  // 100: a repeat always works.
  const always = run(100, [0, 0, 0, 0, 0]);
  assert.deepEqual(always.results, Array(5).fill(worked));
  assert.equal(activeOf(always.state, 'player').protectStreak, 5);

  // A first Protect draws no random number: only the two speed-tie rolls were used.
  const first = run(33, [0]).state;
  let rng = makeRng(11);
  rng.next(); rng.next();
  assert.equal(first.rng.next(), rng.next());
  // A repeat draws exactly one more.
  const second = run(33, [0, 0]).state;
  rng = makeRng(11);
  for (let i = 0; i < 5; i++) rng.next();
  assert.equal(second.rng.next(), rng.next());

  // With 33, a second Protect in a row works about 33% of the time, and a third one after that
  // about 0.33 ^ 2 = 11% of the time: three in a row about 0.33 * 0.11 = 3.6%.
  let twice = 0, thrice = 0;
  for (let seed = 0; seed < 600; seed++) {
    const r = run(33, [0, 0, 0], seed).results;
    if (r[1] === worked) twice++;
    if (r[1] === worked && r[2] === worked) thrice++;
  }
  assert.ok(twice > 600 * 0.25 && twice < 600 * 0.41, `second in a row worked ${twice} / 600`);
  assert.ok(thrice > 600 * 0.015 && thrice < 600 * 0.065, `three in a row worked ${thrice} / 600`);
});

test('a two-turn move charges on the first turn and hits on the second', () => {
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['mimic-dance'] }] });
  const state = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar', 'bonk'] }], 21);
  const foe = activeOf(state, 'foe');
  let events = runTurn(state, move(0), move(0));
  assert.equal(foe.hp, foe.maxHp);
  assert.deepEqual(ofType(events, 'charge'), [{ t: 'charge', side: 'player', idx: 0, move: 'test-soar', slot: 0 }]);
  assert.deepEqual(msgs(events).slice(0, 2), ['Your Duoduck used Test Soar!', 'Your Duoduck is gathering power!']);
  assert.ok(!events.some((e) => e.t === 'anim' || e.t === 'hp'));
  // No accuracy roll on the charge turn: only the two speed-tie rolls were drawn.
  const twin = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar', 'bonk'] }], 21);
  const rng = makeRng(21);
  rng.next(); rng.next();
  runTurn(twin, move(0), move(0));
  assert.equal(twin.rng.next(), rng.next());

  assert.deepEqual(lockedAction(state, 'player'), move(0));
  assert.throws(() => runTurn(state, move(1), move(0)), /Duoduck is charging Test Soar, so it must use that move this turn/);
  events = runTurn(state, move(0), move(0));
  assert.ok(foe.hp < foe.maxHp, 'the second turn hits');
  assert.equal(ofType(events, 'charge').length, 0);
  assert.ok(msgs(events).includes('Your Duoduck used Test Soar!'));
  assert.equal(lockedAction(state, 'player'), null);
});

test('a two-turn move costs PP once, on the charge turn', () => {
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['mimic-dance'] }] });
  const state = createBattle(d, [{ creature: 'duoduck', moves: ['test-last-soar', 'test-soar'] }], 22);
  const me = activeOf(state, 'player');
  let events = runTurn(state, move(0), move(0));
  assert.equal(me.pp[0], 0);
  assert.equal(ofType(events, 'move')[0].pp, 0);
  // The second turn is allowed with 0 PP left and costs nothing.
  events = runTurn(state, move(0), move(0));
  assert.equal(me.pp[0], 0);
  assert.equal(ofType(events, 'move').find((e) => e.side === 'player').pp, 0);
  assert.ok(activeOf(state, 'foe').hp < activeOf(state, 'foe').maxHp);
  // A 5 PP two-turn move used twice over four turns has 3 left.
  runTurn(state, move(1), move(0));
  runTurn(state, move(1), move(0));
  runTurn(state, move(1), move(0));
  runTurn(state, move(1), move(0));
  assert.equal(me.pp[1], 3);
});

test('falling asleep cancels a charge: the turn is lost and the move does not hit', () => {
  // Pebblet is slower than Cragmaw (with the champion's multiplier), so it is put to sleep on the
  // charge turn after charging, and stays asleep for at least the next turn.
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['test-lull', 'mimic-dance'] }] });
  const state = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar', 'bonk'] }], 23);
  const me = activeOf(state, 'player');
  runTurn(state, move(0), move(0));
  assert.equal(me.status, 'sleep');
  assert.equal(me.charging, 0);
  const events = runTurn(state, lockedAction(state, 'player'), move(1));
  assert.ok(msgs(events).includes('Your Duoduck is fast asleep.'));
  assert.equal(me.charging, null);
  assert.equal(lockedAction(state, 'player'), null);
  assert.equal(activeOf(state, 'foe').hp, activeOf(state, 'foe').maxHp);
  assert.equal(me.pp[0], 4, 'the cancelled move keeps the PP it spent on the charge turn');
});

test('a recharge move makes the user skip its next turn', () => {
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['bonk'] }] });
  const state = createBattle(d, [{ creature: 'sparkit', moves: ['test-blast', 'volt-pulse'] }, { creature: 'duoduck', moves: ['bonk'] }], 31);
  const foe = activeOf(state, 'foe');
  runTurn(state, move(0), move(0));
  assert.ok(foe.hp > 0 && foe.hp < foe.maxHp);
  assert.deepEqual(lockedAction(state, 'player'), { type: 'recharge' });
  const hpBefore = foe.hp;
  const events = runTurn(state, { type: 'recharge' }, move(0));
  assert.deepEqual(ofType(events, 'recharge'), [{ t: 'recharge', side: 'player', idx: 0 }]);
  assert.ok(msgs(events).includes('Your Sparkit must recharge!'));
  assert.equal(ofType(events, 'move').filter((e) => e.side === 'player').length, 0);
  assert.equal(foe.hp, hpBefore);
  assert.equal(activeOf(state, 'player').pp[0], 4, 'the recharge turn costs no PP');
  assert.equal(lockedAction(state, 'player'), null);
  // Free again: a recharge action is now refused.
  assert.throws(() => runTurn(state, { type: 'recharge' }, move(0)), /Sparkit has nothing to recharge from/);
});

test('no recharge after a miss, a blocked hit or no effect', () => {
  // A miss (Test Wild Blast has 1% accuracy).
  let d = setup({ foe: [{ creature: 'cragmaw', moves: ['mimic-dance'] }] });
  let state = createBattle(d, [{ creature: 'sparkit', moves: ['test-wild-blast'] }], 32);
  let events = runTurn(state, move(0), move(0));
  assert.ok(msgs(events).includes('It missed!'));
  assert.equal(lockedAction(state, 'player'), null);
  // Blocked by Protect.
  d = setup({ foe: [{ creature: 'cragmaw', moves: ['test-guard'] }] });
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-blast'] }], 33);
  events = runTurn(state, move(0), move(0));
  assert.equal(ofType(events, 'blocked').length, 1);
  assert.equal(lockedAction(state, 'player'), null);
  // A type that is immune to it.
  d = setup({ foe: [{ creature: 'wispling', moves: ['mimic-dance'] }] });
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-blast'] }], 34);
  runTurn(state, move(0), move(0));
  assert.equal(lockedAction(state, 'player'), null);
});

test('a charging or recharging side cannot switch or pick another action, and a refused turn changes nothing', () => {
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['mimic-dance'] }] });
  const team = [{ creature: 'sparkit', moves: ['test-soar', 'test-blast'] }, { creature: 'duoduck', moves: ['bonk'] }];
  const state = createBattle(d, team, 41);
  runTurn(state, move(0), move(0));
  const snap = JSON.stringify(state.sides) + state.turn;
  assert.throws(() => runTurn(state, { type: 'switch', index: 1 }, move(0)), /Sparkit is charging Test Soar, so it must use that move this turn/);
  assert.throws(() => runTurn(state, { type: 'recharge' }, move(0)), /charging/);
  assert.equal(JSON.stringify(state.sides) + state.turn, snap);
  runTurn(state, move(0), move(0));
  runTurn(state, move(1), move(0));
  assert.deepEqual(lockedAction(state, 'player'), { type: 'recharge' });
  for (const a of [{ type: 'switch', index: 1 }, move(0), move(1)]) {
    assert.throws(() => runTurn(state, a, move(0)), /Sparkit must recharge this turn, so it cannot do anything else/);
  }
  assert.doesNotThrow(() => runTurn(state, { type: 'recharge' }, move(0)));
  assert.doesNotThrow(() => runTurn(state, { type: 'switch', index: 1 }, move(0)));
});

test('a charge or recharge is forgotten when the creature faints', () => {
  // Pebblet (slow) charges, then Emberkit (faster) knocks it out before the second turn's hit.
  let d = setup({ foe: [{ creature: 'emberkit', moves: ['kiln-blast', 'mimic-dance'] }] });
  let state = createBattle(d, [{ creature: 'pebblet', moves: ['test-soar'] }, { creature: 'duoduck', moves: ['bonk'] }], 42);
  const pebblet = activeOf(state, 'player');
  runTurn(state, move(0), move(1));
  assert.equal(pebblet.charging, 0);
  pebblet.hp = 1;
  let events = runTurn(state, lockedAction(state, 'player'), move(0));
  assert.equal(pebblet.hp, 0);
  assert.equal(pebblet.charging, null);
  assert.ok(!msgs(events).includes('Your Pebblet used Test Soar!'));
  assert.equal(state.phase, 'forceSwitch');
  assert.equal(lockedAction(state, 'player'), null);
  forceSwitch(state, 1);
  assert.equal(lockedAction(state, 'player'), null);

  // Sparkit (fast) hits with a recharge move, then is knocked out by the slower foe.
  d = setup({ foe: [{ creature: 'cragmaw', moves: ['grit-lob'] }] });
  state = createBattle(d, [{ creature: 'sparkit', moves: ['test-blast'] }, { creature: 'duoduck', moves: ['bonk'] }], 43);
  const sparkit = activeOf(state, 'player');
  sparkit.hp = 1;
  events = runTurn(state, move(0), move(0));
  assert.ok(msgs(events).indexOf('Your Sparkit used Test Blast!') < msgs(events).indexOf('Your Sparkit fainted!'));
  assert.equal(sparkit.mustRecharge, false);
  forceSwitch(state, 1);
  assert.equal(lockedAction(state, 'player'), null);
  assert.doesNotThrow(() => runTurn(state, move(0), move(0)));
});

test('the AI returns the locked action without drawing random numbers or switching', () => {
  // The champion's creature is weak to the player's and could switch, but it is locked.
  const d = setup({ foe: [{ creature: 'emberkit', moves: ['test-soar', 'test-blast'] }, { creature: 'puddlefin', moves: ['tide-pulse'] }] });
  const make = () => {
    const s = createBattle(d, [{ creature: 'puddlefin', moves: ['mimic-dance'] }], 51);
    s.turn = 10; // well past the switch cooldown
    s.sides.foe.team[0].charging = 0;
    return s;
  };
  const a = make(), b = make();
  assert.deepEqual(chooseAction(a, 'foe'), move(0));
  assert.equal(a.rng.next(), b.rng.next(), 'no random numbers drawn');
  const c = make();
  c.sides.foe.team[0].charging = null;
  c.sides.foe.team[0].mustRecharge = true;
  assert.deepEqual(chooseAction(c, 'foe'), { type: 'recharge' });
  // The player side (used by the balance report) works the same way.
  const p = make();
  p.sides.player.team[0].mustRecharge = true;
  assert.deepEqual(chooseAction(p, 'player'), { type: 'recharge' });
  // A whole AI-vs-AI turn sequence never throws.
  const s = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar', 'test-blast'] }], 52);
  for (let i = 0; i < 12 && s.phase === 'choose'; i++) {
    runTurn(s, chooseAction(s, 'player'), chooseAction(s, 'foe'), chooseSwitch);
  }
});

test('the AI does not Protect twice in a row, and Protects against a charging foe', () => {
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['test-guard', 'grit-lob'] }] });
  for (let seed = 0; seed < 20; seed++) {
    const state = createBattle(d, [{ creature: 'duoduck', moves: ['bonk', 'test-soar'] }], 60 + seed);
    const foe = activeOf(state, 'foe');
    // A foe that is about to strike with a charged move: Protect is the best answer.
    activeOf(state, 'player').charging = 1;
    assert.deepEqual(chooseAction(state, 'foe'), move(0), `seed ${seed}: protects against the charged hit`);
    // Right after a Protect that worked, it attacks instead.
    foe.protectStreak = 1;
    assert.deepEqual(chooseAction(state, 'foe'), move(1), `seed ${seed}: no second Protect in a row`);
  }
  // Over a played battle, the champion never picks Protect on the turn after one worked.
  const state = createBattle(d, [{ creature: 'duoduck', moves: ['bonk', 'test-soar'] }], 70);
  let worked = false;
  while (state.phase === 'choose') {
    const a = chooseAction(state, 'foe');
    if (worked) assert.notDeepEqual(a, move(0));
    const events = runTurn(state, chooseAction(state, 'player'), a, chooseSwitch);
    worked = ofType(events, 'protect').some((e) => e.side === 'foe');
  }
});

test('battles with timing moves replay exactly for a seed', () => {
  const d = setup({ foe: [
    { creature: 'cragmaw', moves: ['test-guard', 'test-soar', 'test-blast', 'grit-lob'] },
    { creature: 'wispling', moves: ['fog-veil', 'gloom-touch', 'test-soar'] },
  ] });
  const team = [
    { creature: 'puddlefin', moves: ['test-guard', 'test-soar', 'tide-pulse', 'test-blast'] },
    { creature: 'sproutle', moves: ['test-lull', 'test-wild-blast', 'sap-bite', 'test-slow-guard'] },
  ];
  // The player cycles through its moves (so it Protects and charges often); the champion is the AI.
  const play = (seed) => {
    const s = createBattle(d, team, seed);
    const log = [];
    let i = 0;
    while (s.phase !== 'over' && i++ < 300) {
      if (s.phase === 'forceSwitch') { log.push(forceSwitch(s, chooseSwitch(s, 'player'))); continue; }
      const me = activeOf(s, 'player');
      const usable = me.moves.map((_, k) => k).filter((k) => me.pp[k] > 0);
      const mine = lockedAction(s, 'player') || (usable.length ? move(usable[i % usable.length]) : { type: 'fallback' });
      log.push(runTurn(s, mine, chooseAction(s, 'foe'), chooseSwitch));
    }
    return { log: JSON.stringify(log), winner: s.winner, next: s.rng.next() };
  };
  const kinds = new Set();
  for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
    const a = play(seed);
    assert.deepEqual(play(seed), a, `seed ${seed}`);
    assert.ok(a.winner, `seed ${seed} finished`);
    for (const t of ['protect', 'blocked', 'charge', 'recharge']) if (a.log.includes(`"t":"${t}"`)) kinds.add(t);
  }
  assert.deepEqual([...kinds].sort(), ['blocked', 'charge', 'protect', 'recharge'], 'every timing event happened');
});

// The strike turn of a charged move, interrupted. Duoduck charges on turn 1 while the foe idles
// (its slot 0); `between` may change the state before turn 2, when the foe uses its slot 1.
// Checks the charge is cancelled and returns the strike-turn events.
function interruptedStrike({ battle, foeCreature, foeMove, seed, between = () => {} }) {
  const d = setup({ battle, foe: [{ creature: foeCreature, moves: ['mimic-dance', foeMove] }] });
  const state = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar', 'bonk'] }], seed);
  runTurn(state, move(0), move(0));
  assert.equal(activeOf(state, 'player').charging, 0);
  between(state);
  const foeHp = activeOf(state, 'foe').hp;
  const events = runTurn(state, lockedAction(state, 'player'), move(1));
  const me = activeOf(state, 'player');
  assert.equal(me.charging, null, 'the charge is cancelled');
  assert.equal(lockedAction(state, 'player'), null);
  assert.equal(me.pp[0], 4, 'the PP spent on the charge turn is not given back');
  assert.ok(!msgs(events).includes('Your Duoduck used Test Soar!'), 'the move does not strike');
  assert.equal(activeOf(state, 'foe').hp, foeHp);
  return events;
}

test('paralysis cancels a charge on the strike turn', () => {
  // A 100% skip chance makes the lost turn certain.
  const events = interruptedStrike({
    battle: { paralysisSkipChancePercent: 100 }, foeCreature: 'cragmaw', foeMove: 'shell-up', seed: 81,
    between: (state) => { activeOf(state, 'player').status = 'paralysis'; },
  });
  assert.ok(msgs(events).includes("Your Duoduck is paralysed! It can't move!"));
});

test('flinching cancels a charge on the strike turn', () => {
  // Sparkit is faster than Duoduck, and Test Flinch always makes the foe flinch.
  const events = interruptedStrike({ foeCreature: 'sparkit', foeMove: 'test-flinch', seed: 82 });
  assert.ok(msgs(events).includes("Your Duoduck flinched and couldn't move!"));
});

test('Protect blocks the strike turn of a two-turn move', () => {
  const d = setup({ foe: [{ creature: 'cragmaw', moves: ['mimic-dance', 'test-guard'] }] });
  const state = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar', 'bonk'] }], 83);
  runTurn(state, move(0), move(0));
  const foe = activeOf(state, 'foe');
  const events = runTurn(state, lockedAction(state, 'player'), move(1));
  assert.deepEqual(msgs(events), ["The foe's Cragmaw used Test Guard!", "The foe's Cragmaw protected itself!", 'Your Duoduck used Test Soar!', "The foe's Cragmaw protected itself!"]);
  assert.deepEqual(ofType(events, 'blocked'), [{ t: 'blocked', side: 'foe', idx: 0 }]);
  assert.equal(foe.hp, foe.maxHp);
  assert.equal(activeOf(state, 'player').charging, null, 'the charge is used up');
  assert.equal(activeOf(state, 'player').pp[0], 4);
  assert.equal(lockedAction(state, 'player'), null);
});

test('a recharge move that knocks out the foe still costs the next turn against the replacement', () => {
  const d = setup({ foe: [{ creature: 'copyclay', moves: ['mimic-dance'] }, { creature: 'cragmaw', moves: ['grit-lob'] }] });
  const state = createBattle(d, [{ creature: 'sparkit', moves: ['test-blast', 'volt-pulse'] }], 84);
  let events = runTurn(state, move(0), move(0), chooseSwitch);
  assert.ok(msgs(events).includes("The foe's Copyclay fainted!"));
  assert.equal(state.sides.foe.active, 1, 'the replacement is in');
  assert.deepEqual(lockedAction(state, 'player'), { type: 'recharge' });
  const me = activeOf(state, 'player');
  const hp = me.hp;
  events = runTurn(state, { type: 'recharge' }, move(0), chooseSwitch);
  assert.deepEqual(msgs(events).slice(0, 2), ['Your Sparkit must recharge!', "The foe's Cragmaw used Grit Lob!"]);
  assert.ok(me.hp < hp, 'the replacement gets a free hit');
  assert.equal(activeOf(state, 'foe').hp, activeOf(state, 'foe').maxHp);
});

// AI weights from settings.json "ai". Each test changes one weight and shows the champion's
// choice follows it; the other weights keep their shipped values.
test('the recharge penalty (rechargeScoreFactor) applies only when the hit will not knock the foe out', () => {
  // Duoduck: Test Blast (150, recharge) or Bonk (40). Both normal, against Cragmaw.
  const d = setup({ ai: { rechargeScoreFactor: 0.2 }, foe: [{ creature: 'duoduck', moves: ['test-blast', 'bonk'] }] });
  for (let seed = 0; seed < 20; seed++) {
    const state = createBattle(d, [{ creature: 'cragmaw', moves: ['mimic-dance'] }], 90 + seed);
    const me = activeOf(state, 'foe'), target = activeOf(state, 'player');
    const blast = calcDamage(state, me, target, d.moveById['test-blast'], { crit: false, roll: 0.92 }).damage;
    const bonk = calcDamage(state, me, target, d.moveById['bonk'], { crit: false, roll: 0.92 }).damage;
    assert.ok(blast * 0.2 < bonk * 0.9 && bonk < blast);
    // Full HP: the blast would not knock out, so its score is cut to a fifth and Bonk wins.
    assert.deepEqual(chooseAction(state, 'foe'), move(1), `seed ${seed}: full HP`);
    // HP between the two hits: only the blast knocks out, so it is not penalised.
    target.hp = Math.floor((blast + bonk) / 2);
    assert.deepEqual(chooseAction(state, 'foe'), move(0), `seed ${seed}: the blast knocks out`);
  }
  // With 1 the lost turn is ignored and the bigger hit wins at full HP.
  const free = setup({ ai: { rechargeScoreFactor: 1 }, foe: [{ creature: 'duoduck', moves: ['test-blast', 'bonk'] }] });
  assert.deepEqual(chooseAction(createBattle(free, [{ creature: 'cragmaw', moves: ['mimic-dance'] }], 90), 'foe'), move(0));
});

test('twoTurnScoreFactor sets how much the AI values a two-turn move', () => {
  // Test Soar (90 power, 90% accuracy, two turns) against Bonk (40).
  const pick = (twoTurnScoreFactor, seed) => {
    const d = setup({ ai: { twoTurnScoreFactor }, foe: [{ creature: 'duoduck', moves: ['test-soar', 'bonk'] }] });
    return chooseAction(createBattle(d, [{ creature: 'cragmaw', moves: ['mimic-dance'] }], seed), 'foe');
  };
  for (let seed = 0; seed < 20; seed++) {
    assert.deepEqual(pick(1, seed), move(0), `seed ${seed}: valued like a normal attack`);
    assert.deepEqual(pick(0.25, seed), move(1), `seed ${seed}: worth less than Bonk`);
  }
});

test('protectBaseScore and protectVsChargeScore set when the AI Protects', () => {
  const pick = (ai, charging, seed) => {
    const d = setup({ ai, foe: [{ creature: 'cragmaw', moves: ['mimic-dance', 'test-guard', 'grit-lob'] }] });
    const state = createBattle(d, [{ creature: 'duoduck', moves: ['test-soar'] }], seed);
    if (charging) activeOf(state, 'player').charging = 0;
    return chooseAction(state, 'foe');
  };
  for (let seed = 0; seed < 20; seed++) {
    // A base score of 0 makes Protect worth no more than doing nothing (the first slot wins ties);
    // above 0 it beats doing nothing but not an attack.
    const d = setup({ ai: { protectBaseScore: 0 }, foe: [{ creature: 'cragmaw', moves: ['mimic-dance', 'test-guard'] }] });
    assert.deepEqual(chooseAction(createBattle(d, [{ creature: 'duoduck', moves: ['bonk'] }], seed), 'foe'), move(0), `seed ${seed}`);
    const e = setup({ ai: { protectBaseScore: 0.05 }, foe: [{ creature: 'cragmaw', moves: ['mimic-dance', 'test-guard'] }] });
    assert.deepEqual(chooseAction(createBattle(e, [{ creature: 'duoduck', moves: ['bonk'] }], seed), 'foe'), move(1), `seed ${seed}`);
    assert.deepEqual(pick({}, false, seed), move(2), `seed ${seed}: attacks when nothing is coming`);
    // Against a charged hit: Protect with the shipped 0.6, attack with 0.
    assert.deepEqual(pick({}, true, seed), move(1), `seed ${seed}: protects against the charged hit`);
    assert.deepEqual(pick({ protectVsChargeScore: 0 }, true, seed), move(2), `seed ${seed}: 0 never protects for it`);
  }
});
