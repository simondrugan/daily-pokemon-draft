// Not a test: prints how often different play styles beat the champion.
// Run with `npm run balance` after changing data files to see the effect.
import { loadTestData } from './helpers.js';
import { createBattle, runTurn, forceSwitch, living } from '../public/js/engine.js';
import { chooseAction, chooseSwitch } from '../public/js/ai.js';
import { generateDraft, teamCoverage } from '../public/js/draft.js';
import { makeRng } from '../public/js/rng.js';

const data = loadTestData();
const N = 1000;

// chooseAction never picks a move with no PP left and returns { type: 'fallback' } once all are
// empty, so both sides follow the PP rules. Also counts how often PP runs out (ticket #2).
function play(team, seed) {
  const state = createBattle(data, team, seed);
  const fallbacks = { player: 0, foe: 0 };
  while (state.phase !== 'over') {
    if (state.phase === 'forceSwitch') forceSwitch(state, chooseSwitch(state, 'player'));
    else {
      const events = runTurn(state, chooseAction(state, 'player'), chooseAction(state, 'foe'), chooseSwitch);
      for (const e of events) if (e.t === 'fallback') fallbacks[e.side]++;
    }
  }
  const emptied = (side) => state.sides[side].team.some((f) => f.pp.some((n) => n === 0));
  return { won: state.winner === 'player', turns: state.turn, emptied: { player: emptied('player'), foe: emptied('foe') }, fallbacks };
}

const drafters = {
  'random picks': (round, _team, rng) => rng.pick(round),
  'highest stat total': (round) =>
    round.slice().sort((a, b) => total(b) - total(a))[0],
  'fewest shared weaknesses': (round, team) =>
    round.slice().sort((a, b) => badness([...team, a]) - badness([...team, b]) || total(b) - total(a))[0],
};
const total = (o) => Object.values(data.creatureById[o.creature].stats).reduce((x, y) => x + y, 0);
const badness = (team) => teamCoverage(data, team).reduce((s, c) => s + Math.max(0, c.weak - c.resist) ** 2 + (c.canHit ? 0 : 1), 0);

const pct = (n) => `${(n / N * 100).toFixed(1)}%`.padStart(6);
const pp = [];
for (const [name, pickFn] of Object.entries(drafters)) {
  let wins = 0;
  const t = { turns: 0, anyEmpty: 0, playerEmpty: 0, foeEmpty: 0, anyFallback: 0, playerFallback: 0, foeFallback: 0 };
  for (let seed = 0; seed < N; seed++) {
    const rng = makeRng(seed);
    const team = [];
    for (const round of generateDraft(data, seed)) team.push(pickFn(round, team, rng));
    const r = play(team, seed);
    if (r.won) wins++;
    t.turns += r.turns;
    t.anyEmpty += r.emptied.player || r.emptied.foe;
    t.playerEmpty += r.emptied.player;
    t.foeEmpty += r.emptied.foe;
    t.anyFallback += r.fallbacks.player + r.fallbacks.foe > 0;
    t.playerFallback += r.fallbacks.player > 0;
    t.foeFallback += r.fallbacks.foe > 0;
  }
  console.log(`${name.padEnd(26)} ${(wins / N * 100).toFixed(1)}% wins (computer piloting both sides)`);
  pp.push(`${name.padEnd(26)} ${(t.turns / N).toFixed(1).padStart(5)} turns | a move ran out of PP: ${pct(t.anyEmpty)} (you ${pct(t.playerEmpty)}, champion ${pct(t.foeEmpty)})`
    + ` | fallback attack used: ${pct(t.anyFallback)} (you ${pct(t.playerFallback)}, champion ${pct(t.foeFallback)})`);
}
console.log('\nPP (share of battles):');
for (const line of pp) console.log(line);
