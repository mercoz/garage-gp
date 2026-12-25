// Grand Prix rules. Plain data in, plain data out: no page or Bluetooth code here.

export const ROUNDS = [
  { type: 'speed', name: 'Top speed', rule: 'Fastest single run wins.', runs: 3 },
  { type: 'target', name: 'Bullseye', rule: 'Get closest to the target speed.', runs: 3 },
  { type: 'slow', name: 'Slow race', rule: 'Slowest run that makes it all the way round wins.', runs: 3 },
  { type: 'steady', name: 'Steady hands', rule: 'Make all your runs the same speed. Smallest gap wins.', runs: 3 },
  { type: 'speed', name: 'Grand final', rule: 'One run. Fastest wins. Double points.', runs: 1, double: true },
];
const POINTS = [10, 8, 6, 5, 4, 3, 2];
export const COLORS = ['#ff7a1a', '#4db8ff', '#ffd23f', '#5fd38d', '#ff7bb0', '#b79bff', '#5ee0d8', '#ff8f8f', '#c4d65b', '#d9dee3'];
export const MAX_RACERS = COLORS.length;

export const newGame = (racers = [], record = null) => ({ v: 1, phase: 'setup', racers, rounds: [], record, flash: null });

export function addRacer(g, name) {
  name = name.trim().slice(0, 16);
  if (!name || g.racers.length >= MAX_RACERS) return null;
  const id = Math.max(0, ...g.racers.map((r) => r.id)) + 1;
  const color = COLORS.find((c) => !g.racers.some((r) => r.color === c));
  const racer = { id, name, color, uid: '', car: '' };
  g.racers.push(racer);
  return racer;
}

// Returns the racer who already has this car, or null when it was assigned.
export function setCar(g, id, uid, car) {
  const owner = g.racers.find((r) => r.uid === uid && r.id !== id);
  if (owner) return owner;
  const r = g.racers.find((x) => x.id === id);
  if (r.uid !== uid) { r.uid = uid; r.car = ''; }
  if (car) r.car = car;
  return null;
}

export const ready = (g) => g.racers.length > 1 && g.racers.every((r) => r.uid);
export const current = (g) => g.rounds[g.rounds.length - 1];
export const info = (g, round = current(g)) => ROUNDS[g.rounds.indexOf(round)];
export const runsOf = (round, id) => round.runs.filter((r) => r.id === id).map((r) => r.mph);

// In the slow race someone has to say whether each run got round: ok is
// undefined until then, true if it did and false if it did not.
export const pending = (g) => g.phase === 'race' && info(g).type === 'slow' ? current(g).runs.find((r) => r.ok === undefined) ?? null : null;
export const marks = (g, round, id, digits = 0) => round.runs.filter((r) => r.id === id).map((r) =>
  info(g, round).type !== 'slow' || r.ok ? r.mph.toFixed(digits) : r.ok === false ? '✗' : `${r.mph.toFixed(digits)}?`);

// Settles the waiting run. With none waiting, "no" uses up the next racer's run,
// for a car that never reached the portal.
export function judge(g, ok) {
  let run = pending(g);
  if (!run) {
    const next = !ok && g.phase === 'race' && info(g).type === 'slow' && upNext(g);
    if (!next) return null;
    current(g).runs.push(run = { id: next.id, mph: 0 });
  }
  run.ok = ok;
  const r = g.racers.find((x) => x.id === run.id);
  return flash(g, { kind: ok ? 'run' : 'miss', id: r.id, title: r.name, car: r.car, mph: ok ? run.mph : 0, cine: ok ? 'loop' : 'fall', note: ok ? 'Made it round!' : 'Did not make it' });
}

export function startRound(g, random = Math.random) {
  if (g.rounds.length >= ROUNDS.length) return;
  const round = { runs: [] };
  if (ROUNDS[g.rounds.length].type === 'target') {
    // Aim inside the speeds these cars really reached, so every target is possible.
    const seen = g.rounds.flatMap((r) => r.runs.map((x) => x.mph)).sort((a, b) => a - b);
    const lo = seen[Math.floor(seen.length * 0.2)] ?? 90, hi = seen[Math.floor(seen.length * 0.8)] ?? 150;
    round.target = Math.round((lo + random() * (hi - lo)) / 5) * 5;
  }
  g.rounds.push(round);
  g.phase = 'race';
  g.flash = null;
}

const flash = (g, f) => { g.flash = { seq: (g.seq = (g.seq ?? 0) + 1), ...f }; return g.flash; };

// The track is a circuit: the same car back at the portal this soon is on
// another lap of its run, not a new push. Closer than MIN_LAP is a double read.
export const LAP_WINDOW = 8000, MIN_LAP = 700;

export function addPass(g, uid, mph, now = Date.now()) {
  if (g.phase !== 'race') return null;
  const r = g.racers.find((x) => x.uid === uid);
  if (!r) return flash(g, { kind: 'unknown', title: 'Unknown car', note: 'This car is not in the race' });
  const base = { id: r.id, title: r.name, car: r.car };
  const round = current(g);
  const waiting = pending(g), mine = round.runs.findLast((x) => x.id === r.id);
  const gap = now - (mine?.at ?? -Infinity);
  if (gap >= 0 && gap < LAP_WINDOW) {
    if (gap < MIN_LAP) return null;
    mine.at = now; mine.laps = (mine.laps ?? 0) + 1;
    return waiting === mine ? judge(g, true) : { kind: 'lap', ...base, laps: mine.laps };
  }
  if (waiting?.id === r.id) return null;
  if (waiting) return flash(g, { kind: 'miss', ...base, note: `Wait: did ${g.racers.find((x) => x.id === waiting.id).name} make it?` });
  if (runsOf(round, r.id).length >= info(g).runs) return flash(g, { kind: 'extra', ...base, note: 'No runs left this round' });
  if (!(mph > 0)) return flash(g, { kind: 'miss', ...base, note: 'No time. Go again!' });
  round.runs.push({ id: r.id, mph, at: now });
  const isRecord = mph > (g.record?.mph ?? 0);
  if (isRecord) { round.runs.at(-1).beat = g.record; g.record = { mph, name: r.name, car: r.car }; }
  return flash(g, { kind: 'run', ...base, mph, cine: pending(g) ? 'tease' : 'full', note: isRecord ? 'New track record!' : pending(g) ? 'Will it make it?' : '' });
}

export function undo(g) {
  const run = current(g)?.runs.pop();
  if (run && 'beat' in run) g.record = run.beat;
  g.flash = null;
}

// Who should go next: fewest runs so far, then line-up order.
export function upNext(g) {
  const round = current(g), max = info(g).runs;
  const left = g.racers.map((r) => ({ r, n: runsOf(round, r.id).length })).filter((x) => x.n < max);
  return left.sort((a, b) => a.n - b.n)[0]?.r ?? null;
}

// Rows in finishing order. score is null for anyone without a valid result.
export function results(g, round = current(g)) {
  const def = info(g, round);
  const score = (runs) => {
    if (!runs.length) return null;
    if (def.type === 'speed') return -Math.max(...runs);
    if (def.type === 'slow') return Math.min(...runs);
    if (def.type === 'target') return Math.min(...runs.map((m) => Math.abs(m - round.target)));
    return runs.length < def.runs ? null : Math.max(...runs) - Math.min(...runs);
  };
  const label = (s) => s === null ? '' : def.type === 'speed' || def.type === 'slow' ? `${Math.abs(s).toFixed(1)} mph` : `${s.toFixed(1)} off`;
  const rows = g.racers.map((racer) => {
    const runs = runsOf(round, racer.id);
    const s = score(def.type === 'slow' ? round.runs.filter((r) => r.id === racer.id && r.ok).map((r) => r.mph) : runs);
    return { racer, runs, score: s, label: def.type === 'steady' && s !== null ? `${s.toFixed(1)} gap` : label(s) };
  }).sort((a, b) => (a.score ?? Infinity) - (b.score ?? Infinity) || 0);
  for (const row of rows) {
    row.place = row.score === null ? null : rows.findIndex((x) => x.score === row.score) + 1;
    row.points = row.place ? (POINTS[row.place - 1] ?? 1) * (def.double ? 2 : 1) : 0;
  }
  return rows;
}

export function standings(g) {
  const done = g.phase === 'race' ? g.rounds.slice(0, -1) : g.rounds;
  const all = done.map((round) => results(g, round));
  const rows = g.racers.map((racer) => {
    const mine = all.map((rows) => rows.find((x) => x.racer.id === racer.id));
    return { racer, points: mine.reduce((n, x) => n + x.points, 0), wins: mine.filter((x) => x.place === 1).length };
  }).sort((a, b) => b.points - a.points || b.wins - a.wins);
  for (const r of rows) r.place = rows.findIndex((x) => x.points === r.points && x.wins === r.wins) + 1;
  return rows;
}

export function finishRound(g) {
  g.phase = g.rounds.length === ROUNDS.length ? 'finished' : 'roundEnd';
  g.flash = null;
}
