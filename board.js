// The scoreboard. Used by the TV page and by the phone's full-screen view.
import { ROUNDS, current, info, marks, pending, results, standings, upNext } from './gp.js?v=3';

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
}
const racer = (r, big) => {
  const n = el('span', 'who', el('b', '', r.name), big ? el('small', '', r.car || 'No car yet') : null);
  n.style.setProperty('--c', r.color);
  return n;
};
const list = (rows) => { const n = el('ol', 'rows', ...rows); n.style.setProperty('--n', Math.max(rows.length, 5)); return n; };
const row = (...cells) => el('li', '', ...cells);

function table(g) {
  const def = info(g);
  return list(results(g).map((x) => { const m = marks(g, current(g), x.racer.id); return row(el('i', 'pos', x.place ?? '–'), racer(x.racer, true),
    el('span', 'runs', ...Array.from({ length: def.runs }, (_, i) => el('span', m[i] === undefined ? 'todo' : '', m[i] ?? '·'))),
    el('strong', '', g.phase === 'race' ? x.label : `+${x.points}`)); }));
}
const points = (g) => list(standings(g).map((x) => row(el('i', 'pos', x.place), racer(x.racer), el('strong', '', x.points))));

export function render(root, g) {
  const head = (title, sub) => el('header', '', el('h1', '', title), el('p', '', sub));
  const cols = (a, at, b, bt) => el('div', 'cols', el('section', '', el('h2', '', at), a), el('section', '', el('h2', '', bt), b));
  const record = g.record ? `Track record: ${g.record.mph.toFixed(1)} mph, ${g.record.name}` : '';
  let body;
  if (g.phase === 'setup') {
    body = [head('Garage Grand Prix', g.record ? record : 'Choose your cars'), g.racers.length ? list(g.racers.map((r) => row(racer(r, true)))) : el('p', 'wait', 'Add racers on the phone')];
  } else if (g.phase === 'finished') {
    const s = standings(g);
    body = [head('Final results', record), el('div', 'podium', ...[1, 0, 2].filter((i) => s[i]).map((i) => {
      const n = el('div', `step s${s[i].place}`, racer(s[i].racer, true), el('div', 'block', el('b', '', s[i].place), el('span', '', `${s[i].points} pts`)));
      return n;
    })), el('p', 'rest', s.slice(3).map((x) => `${x.place}. ${x.racer.name} ${x.points}`).join('   '))];
  } else {
    const def = info(g), n = g.rounds.length, target = current(g).target;
    const next = g.phase === 'race' ? upNext(g) : null, waiting = pending(g);
    const sub = g.phase === 'roundEnd' ? `Round ${n} results` : target ? `Get closest to ${target} mph` : def.rule;
    body = [head(`${n}/${ROUNDS.length} ${def.name}`, sub),
      cols(table(g), g.phase === 'race' ? 'This round' : 'Points won', points(g), 'Championship'),
      waiting ? el('footer', '', 'Did it make it round? ', racer(g.racers.find((r) => r.id === waiting.id))) : el('footer', '', next ? el('span', '', 'Up next ') : g.phase === 'race' ? 'All runs done' : 'Get ready for the next round', next ? racer(next) : null)];
  }
  root.className = `board ${g.phase}`;
  root.replaceChildren(...body);
  showFlash(root, g.flash, g.racers);
}

const seen = new WeakMap();
function showFlash(root, f, racers) {
  const last = seen.get(root);
  const fresh = f && last && f.seq !== last.seq;
  const until = fresh ? Date.now() + 3500 : last?.until ?? 0;
  clearTimeout(last?.timer);
  const state = { seq: f?.seq ?? last?.seq ?? 0, until: f ? until : 0 };
  seen.set(root, state);
  if (!f || state.until <= Date.now()) return;
  const n = el('div', `flash ${f.kind}`, el('h2', '', f.title), f.car ? el('p', '', f.car) : null,
    f.mph ? el('div', 'mph', f.mph.toFixed(0), el('small', '', ' mph')) : null, f.note ? el('p', 'note', f.note) : null);
  n.style.setProperty('--c', racers.find((r) => r.id === f.id)?.color ?? '#d9dee3');
  root.append(n);
  state.timer = setTimeout(() => n.remove(), state.until - Date.now());
}
