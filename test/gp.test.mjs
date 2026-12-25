import test from 'node:test';
import assert from 'node:assert/strict';
import * as gp from '../gp.js';

function game(n = 3) {
  const g = gp.newGame();
  for (let i = 1; i <= n; i++) gp.setCar(g, gp.addRacer(g, `R${i}`).id, `U${i}`, 'Car');
  return g;
}
let clock = 0;
const run = (g, i, ...mph) => mph.forEach((m) => gp.addPass(g, `U${i}`, m, (clock += 10000)));
const order = (g) => gp.results(g).map((x) => [x.racer.name, x.place, x.points]);

test('two people cannot take the same car', () => {
  const g = game(2);
  assert.equal(gp.setCar(g, 1, 'U2').name, 'R2');
  assert.equal(g.racers[0].uid, 'U1');
});
test('top speed uses the best run; ties share points; no runs scores nothing', () => {
  const g = game(4); gp.startRound(g);
  run(g, 1, 100, 140); run(g, 2, 150); run(g, 3, 140);
  assert.deepEqual(order(g), [['R2', 1, 10], ['R1', 2, 8], ['R3', 2, 8], ['R4', null, 0]]);
});
test('misses, extra runs and unknown cars do not count', () => {
  const g = game(2); gp.startRound(g);
  assert.equal(gp.addPass(g, 'U1', 0).kind, 'miss');
  run(g, 1, 90, 91, 92);
  assert.equal(gp.addPass(g, 'U1', 300, (clock += 10000)).kind, 'extra');
  assert.equal(gp.addPass(g, 'nope', 300).kind, 'unknown');
  assert.deepEqual(gp.runsOf(gp.current(g), 1), [90, 91, 92]);
});
test('turn order, undo and track record', () => {
  const g = game(2); gp.startRound(g);
  assert.equal(gp.upNext(g).name, 'R1');
  run(g, 1, 100); assert.equal(gp.upNext(g).name, 'R2');
  run(g, 2, 120); assert.equal(g.record.mph, 120);
  gp.undo(g); assert.equal(g.record.mph, 100); assert.equal(gp.upNext(g).name, 'R2');
});
test('laps are part of the same run', () => {
  const g = game(2); gp.startRound(g);
  const at = (i, m, t) => gp.addPass(g, `U${i}`, m, t);
  at(1, 100, 0);
  assert.equal(at(1, 100, 300), null);
  assert.equal(at(1, 170, 3000).laps, 1);
  assert.equal(at(1, 0, 6000).laps, 2);
  assert.equal(at(2, 90, 7000).kind, 'run');
  assert.equal(at(1, 80, 9000).laps, 3);
  assert.deepEqual(gp.runsOf(gp.current(g), 1), [100]); assert.equal(g.record.mph, 100);
  assert.equal(at(1, 110, 20000).kind, 'run');
});
test('slow race: coming back round counts as making it', () => {
  const g = game(2); g.rounds = [{ runs: [] }, { runs: [] }]; gp.startRound(g);
  gp.addPass(g, 'U1', 30, 0); assert.ok(gp.pending(g));
  assert.equal(gp.addPass(g, 'U1', 0, 4000).note, 'Made it round!');
  assert.equal(gp.pending(g), null); assert.deepEqual(order(g)[0], ['R1', 1, 10]);
});
test('slow race: only runs that get round count', () => {
  const g = game(3); g.rounds = [{ runs: [] }, { runs: [] }]; gp.startRound(g);
  run(g, 1, 20); assert.equal(gp.pending(g).id, 1); assert.equal(order(g)[0][1], null);
  assert.equal(gp.addPass(g, 'U1', 15, clock + 9000), null);
  assert.equal(gp.addPass(g, 'U2', 30).kind, 'miss');
  gp.judge(g, false); assert.equal(gp.upNext(g).name, 'R2');
  run(g, 2, 50); gp.judge(g, true);
  gp.judge(g, false); // R3 never reached the portal
  assert.deepEqual(order(g), [['R2', 1, 10], ['R1', null, 0], ['R3', null, 0]]);
  assert.deepEqual([1, 2, 3].map((id) => gp.marks(g, gp.current(g), id)[0]), ['✗', '50', '✗']);
  gp.undo(g); assert.equal(gp.upNext(g).name, 'R3');
});
test('a whole Grand Prix', () => {
  const g = game(3);
  gp.startRound(g); run(g, 1, 150); run(g, 2, 120); run(g, 3, 100); gp.finishRound(g);
  gp.startRound(g, () => 0.5);
  const t = gp.current(g).target; assert.ok(t >= 100 && t <= 150);
  run(g, 1, t + 20); run(g, 2, t - 1); run(g, 3, t + 5); assert.equal(order(g)[0][0], 'R2'); gp.finishRound(g);
  gp.startRound(g); for (const [i, m] of [[1, 80], [2, 60], [3, 20]]) { run(g, i, m); gp.judge(g, true); } assert.equal(order(g)[0][0], 'R3'); gp.finishRound(g);
  gp.startRound(g); run(g, 1, 100, 101, 102); run(g, 2, 100, 110, 100); run(g, 3, 100, 100);
  assert.deepEqual(order(g), [['R1', 1, 10], ['R2', 2, 8], ['R3', null, 0]]); gp.finishRound(g);
  assert.equal(g.phase, 'roundEnd');
  gp.startRound(g); run(g, 1, 90); run(g, 2, 95); run(g, 3, 99); assert.equal(order(g)[0][2], 20);
  assert.deepEqual(gp.standings(g).map((x) => x.points), [34, 32, 24]);
  gp.finishRound(g); assert.equal(g.phase, 'finished');
  assert.deepEqual(gp.standings(g).map((x) => [x.racer.name, x.points]), [['R2', 50], ['R1', 44], ['R3', 44]]);
});
