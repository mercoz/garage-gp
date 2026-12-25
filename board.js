// The scoreboard. Used by the TV page and by the phone's full-screen view.
import { COLORS, ROUNDS, current, info, marks, pending, results, standings, upNext } from './gp.js?v=5';
import { createScene } from './scene.js?v=5';

function el(tag, cls, ...kids) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  n.append(...kids.filter((k) => k !== null && k !== undefined));
  return n;
}
const tint = (n, color) => { n.style.setProperty('--c', color); return n; };
const racer = (r, big) => el('span', 'who', el('b', '', r.name), big ? el('small', '', r.car || 'No car yet') : null);
const list = (cls, rows) => { const n = el('ol', cls, ...rows); n.style.setProperty('--n', Math.max(rows.length, 5)); return n; };
const row = (r, ...cells) => { const n = tint(el('li', '', ...cells), r.color); n.dataset.id = r.id; return n; };

function tower(g) {
  const def = info(g), next = g.phase === 'race' && !pending(g) ? upNext(g) : null;
  return list('tower', results(g).map((x) => {
    const m = marks(g, current(g), x.racer.id);
    const n = row(x.racer, el('i', 'pos', x.place ?? '–'), racer(x.racer, true),
      el('span', 'runs', ...Array.from({ length: def.runs }, (_, i) => el('span', m[i] === undefined ? 'todo' : m[i] === '✗' ? 'out' : '', m[i] ?? '·'))),
      el('strong', '', g.phase === 'race' ? x.label : `+${x.points}`));
    if (next?.id === x.racer.id) n.classList.add('up');
    return n;
  }));
}
const strip = (g) => list('strip', standings(g).map((x) => row(x.racer, el('i', 'pos', x.place), racer(x.racer), el('strong', '', x.points))));
const topbar = (g, title, sub) => el('header', '', g.title ? el('p', 'venue', g.title) : null, el('h1', '', title), el('p', 'sub', sub));

function card(g) {
  if (g.phase === 'roundEnd') {
    const won = results(g).filter((x) => x.place === 1);
    return won.length ? tint(el('div', 'card', el('span', '', won.length > 1 ? 'Round winners' : 'Round winner'), el('b', '', won.map((x) => x.racer.name).join(' and ')), el('small', '', won[0].label)), won[0].racer.color) : null;
  }
  const wait = pending(g), r = wait ? g.racers.find((x) => x.id === wait.id) : upNext(g);
  return r ? tint(el('div', `card${wait ? ' ask' : ''}`, el('span', '', wait ? 'Did it make it round?' : 'Up next'), el('b', '', r.name), el('small', '', r.car)), r.color)
    : el('div', 'card', el('span', '', 'Round complete'), el('b', '', 'All runs done'));
}

function screen(g) {
  const record = g.record ? `Track record: ${g.record.mph.toFixed(1)} mph, ${g.record.name}` : '';
  if (g.phase === 'setup') {
    return [el('div', 'hero', el('h1', '', g.title || 'Garage Grand Prix'), el('p', '', g.racers.length ? 'Drivers, choose your cars' : 'Add racers on the phone'), record ? el('p', 'rec', record) : null),
      el('div', 'grid', ...g.racers.map((r) => row(r, racer(r, true))))];
  }
  if (g.phase === 'finished') {
    const s = standings(g);
    return [topbar(g, 'Final results', record), el('div', 'podium', ...[1, 0, 2].filter((i) => s[i]).map((i) =>
      tint(el('div', `step s${i + 1}`, racer(s[i].racer, true), el('div', 'block', el('b', '', s[i].place), el('span', '', `${s[i].points} pts`))), s[i].racer.color))),
    el('p', 'rest', s.slice(3).map((x) => `${x.place}. ${x.racer.name} ${x.points}`).join('     ')),
    el('div', 'confetti', ...Array.from({ length: 36 }, (_, i) => { const n = tint(el('i'), COLORS[i % COLORS.length]); n.style.cssText += `left:${(i * 37) % 100}%;animation-delay:${-((i * 0.71) % 5)}s;animation-duration:${4 + (i % 4) * 0.7}s`; return n; }))];
  }
  const def = info(g), target = current(g).target;
  return [topbar(g, def.name, g.phase === 'roundEnd' ? `Round ${g.rounds.length} of ${ROUNDS.length} results` : target ? `Target ${target} mph` : def.rule), tower(g), card(g), strip(g)];
}

// ---- persistent layers: 3D canvas, screen, featured run ----
const views = new WeakMap();
export function mount(root) {
  let v = views.get(root);
  if (v) return v;
  const canvas = el('canvas'), page = el('div', 'screen'), fx = el('div', 'fx');
  page.append(...root.childNodes); root.replaceChildren(canvas, page, fx); root.classList.add('board');
  v = { root, page, fx, scene: null, args: null };
  views.set(root, v);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || new URLSearchParams(location.search).has('lite')) root.dataset.flat = '';
  else document.fonts.load('italic 800 40px "Barlow Condensed"').catch(() => {})
    .then(() => createScene(canvas, { visible: () => !root.hidden, onSlow: () => { v.scene = null; root.dataset.flat = ''; } }))
    .then((s) => { v.scene = s; if (v.args) s.set(...v.args); }, () => (root.dataset.flat = ''));
  v.stage = (...args) => { v.args = args; v.scene?.set(...args); };
  return v;
}
export function attract(root) { mount(root).stage(COLORS.slice(0, 7).map((color, id) => ({ id, color })), '', [0, 0.12]); }

export function render(root, g) {
  const v = mount(root), before = v.g;
  const tops = new Map([...v.page.querySelectorAll('li[data-id]')].map((n) => [n.parentNode.className + n.dataset.id, n.getBoundingClientRect()]));
  root.dataset.phase = g.phase;
  v.page.replaceChildren(...screen(g).filter(Boolean));
  v.stage(g.racers, g.phase === 'finished' ? '' : g.title ?? '', // the sign would sit behind the podium names
    { setup: [0, 0.1], race: [0.23, -0.1, 1.22], roundEnd: [0.23, -0.1, 1.22], finished: [0, 0] }[g.phase]);
  // Rows slide from their old place to their new one.
  for (const n of v.page.querySelectorAll('li[data-id]')) {
    const was = tops.get(n.parentNode.className + n.dataset.id); if (!was) continue;
    const is = n.getBoundingClientRect(), x = was.left - is.left, y = was.top - is.top;
    if (Math.abs(x) + Math.abs(y) > 2) n.animate([{ transform: `translate(${x}px,${y}px)` }, { transform: 'none' }], { duration: 650, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  v.g = g;
  if (before && g.phase === 'race' && (before.phase !== 'race' || before.rounds.length !== g.rounds.length) && !g.flash) return intro(v, g);
  if (!g.flash) { if (v.flashing) clear(v); }
  else if (before && g.flash.seq !== before.flash?.seq) feature(v, g);
}

function clear(v) { clearTimeout(v.timer); cancelAnimationFrame(v.count); v.flashing = false; v.fx.replaceChildren(); delete v.root.dataset.cine; v.scene?.end(); }
function hold(v, ms) { v.flashing = true; v.timer = setTimeout(() => clear(v), ms); }

function intro(v, g) {
  clear(v);
  const def = info(g), target = current(g).target;
  v.root.dataset.cine = '';
  v.fx.append(el('div', 'intro', el('div', 'lights', ...Array.from({ length: 5 }, () => el('i'))), el('h2', '', def.name), el('p', '', target ? `Get closest to ${target} mph` : def.rule)));
  hold(v, 4600);
}
const HOLD = { full: 4800, tease: 3600, loop: 4200, fall: 3800 };
function feature(v, g) {
  clear(v);
  const f = g.flash, r = g.racers.find((x) => x.id === f.id), color = r?.color ?? '#d9dee3';
  if (!f.cine) { v.fx.append(tint(el('div', 'notice', el('b', '', f.title), el('span', '', f.note)), color)); return hold(v, 3000); }
  const num = el('span', '', '0'), bar = el('i');
  const speed = f.mph ? el('div', 'mph', num, el('small', '', 'mph'), el('div', 'bar', bar)) : null;
  v.root.dataset.cine = '';
  v.fx.append(tint(el('div', `lower ${f.cine}`, el('div', 'name', el('b', '', f.title), el('small', '', f.car)), speed), color));
  if (f.note) v.fx.append(tint(el('div', `call ${f.cine}${f.note.includes('record') ? ' record' : ''}`, f.note), color));
  v.scene?.play(f.cine, f.id);
  if (f.mph) {
    const top = Math.max(200, g.record?.mph ?? 0), t0 = performance.now();
    bar.style.setProperty('--v', Math.min(1, f.mph / top));
    const step = (now) => { const k = Math.min(1, Math.max(0, now - t0) / 1100), e = 1 - (1 - k) ** 3; num.textContent = (f.mph * e).toFixed(0); if (k < 1) v.count = requestAnimationFrame(step); };
    v.count = requestAnimationFrame(step);
  }
  hold(v, HOLD[f.cine]);
}
