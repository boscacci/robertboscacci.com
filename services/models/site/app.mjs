const $ = (id) => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (parent, tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; parent.append(e); return e; };
const money = (v) => `$${v.toFixed(v < .1 ? 3 : 2)}`, one = (v) => v.toFixed(1), short = (v) => (v < 1000 ? String(v) : `${Math.round(v / 1000)}k`);
const LEVELS = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const MAKERS = ['Anthropic', 'Google', 'OpenAI', 'xAI'], colour = (maker) => `var(--${MAKERS.includes(maker) ? maker : 'other'})`;
const dot = (maker) => { const i = el('i', undefined, 'dot'); i.style.background = colour(maker); return i; };
const MAIN = 'frontier'; // supplies the chart, the picks and the first three tabs
const of = (bench, key = 'score') => (s) => s[bench]?.[key] ?? null;
const MEASURES = { // label, value, format, note, and the benchmark whose picks and underlines apply
  score: ['Score', of(MAIN), one, 'FrontierCode’s score, out of 100, for code a maintainer would merge. Higher is better.', MAIN],
  cost: ['Cost', of(MAIN, 'cost'), money, 'Average dollars per FrontierCode task. Lower is better.', MAIN],
  tokens: ['Tokens', of(MAIN, 'tokens'), short, 'Average output tokens per FrontierCode task. No source publishes time at every level, and more tokens usually means a longer wait from the same model.', MAIN],
  cursor: ['CursorBench', of('cursor'), one, 'CursorBench’s score on coding-agent tasks, out of 100, with its cost per task.', 'cursor'],
  game: ['GameBench 2', of('game'), one, 'GameBench 2 has models write programs that play strategy games against each other. Its score is relative to the field, out of 100, with the cost per program. It tests up to three levels per model.', 'game'],
  arc: ['ARC-AGI-2', (s) => s.arc, one, 'ARC-AGI-2 tests abstract puzzles, so it checks whether a level holds up outside coding. Out of 100; higher is better.'],
};
let data, model, by, picked, runs, lap, measure = 'score', focus = null, now = 0, frame = 0, paint = () => {};
const title = (s) => `${model.get(s.model).name} ${LEVELS[s.level]}`;
const day = (iso, zone) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });

const bench = (key) => data.benchmarks.find((b) => b.key === key), role = (key, name) => by.get(bench(key).picks.find((p) => p.roles.includes(name)).id);
const list = (names) => new Intl.ListFormat('en').format(names);

function words() {
  const best = role(MAIN, 'Best balance'), top = role(MAIN, 'Top score'), b = (t) => el('b', t);
  $('lede').replaceChildren(b(title(best)), ' is the best balance on FrontierCode: a score of ', b(one(best[MAIN].score)), ' for ', b(money(best[MAIN].cost)), ' a task.',
    ...(top === best ? [' It also has the top score there.'] : [' The top scorer, ', b(title(top)), `, gets ${one(top[MAIN].score)} for ${money(top[MAIN].cost)}.`]),
    ...(runs.length ? [' The quickest is ', b(model.get(runs.at(-1).model).name), `, at ${Math.round(runs.at(-1).minutes)} minutes a task on LiveBench.`] : []),
    ` The best balance on CursorBench is ${title(role('cursor', 'Best balance'))}, and on GameBench 2 it’s ${title(role('game', 'Best balance'))}.`);
  $('picks').replaceChildren(...bench(MAIN).picks.map((p) => ({ s: by.get(p.id), roles: p.roles })).sort((a, z) => z.s[MAIN].score - a.s[MAIN].score).map(({ s, roles }) => {
    const tr = el('tr'), first = el('td'); first.append(dot(model.get(s.model).maker), title(s), el('small', roles.map((r, i) => (i ? r[0].toLowerCase() + r.slice(1) : r)).join(', ')));
    tr.append(first, el('td', one(s[MAIN].score)), el('td', money(s[MAIN].cost))); return tr;
  }));
  $('legend').replaceChildren(...[...new Set(data.models.map((m) => m.maker))].sort().map((maker) => { const li = el('li'); li.append(dot(maker), maker); return li; }));
  $('how').textContent = `Scores and costs are from FrontierCode, which covers every level of the newest models. A pick must be within ${data.within} points of the top score there, and on ARC-AGI-2 if it has been tested${data.untested.length ? ` (${list(data.untested)} ${data.untested.length > 1 ? 'haven’t' : 'hasn’t'} been)` : ''}. Best balance weighs score and cost equally among picks no other setting beats.`;
  const untimed = data.models.filter((m) => data.settings.some((s) => s.model === m.id && s[MAIN]) && !runs.some((s) => s.model === m.id)).map((m) => m.name);
  $('timing').textContent = `One lap is ${lap} minutes. Each arc stops when that model finishes an average LiveBench task, at the one level LiveBench runs it. A bigger coin means a dearer FrontierCode task at that level. Tap or point at a ring for its numbers.${untimed.length ? ` Not timed yet: ${list(untimed)}.` : ''}`;
  $('intro').textContent = 'The newest version of each model, at each level it offers. An underlined value is a level that nothing beats: no other setting scores as high for less on that benchmark. The last column is LiveBench, which tests each model at one level only.';
  $('fresh').textContent = `${Date.now() - new Date(data.checkedAt) > 50 * 3600e3 ? 'Updates have stopped; these are the last good numbers. ' : ''}Checked ${day(data.checkedAt, 'America/Los_Angeles')}, with LiveBench’s ${day(data.release, 'UTC')} release.`;
}

function grid() {
  const [name, value, show, note, key] = MEASURES[measure], has = data.settings.filter((s) => value(s) !== null), levels = Object.keys(LEVELS).filter((l) => has.some((s) => s.level === l));
  const chosen = new Set(key ? bench(key).picks.map((p) => p.id) : []), rows = data.models.filter((m) => has.some((s) => s.model === m.id)), absent = data.models.filter((m) => !rows.includes(m)).map((m) => m.name);
  const peak = (m) => Math.max(...has.filter((s) => s.model === m.id).map(value)); if (['cursor', 'game', 'arc'].includes(measure)) rows.sort((a, b) => peak(b) - peak(a));
  $('tabs').replaceChildren(...Object.entries(MEASURES).map(([k, [label]]) => { const b = el('button', label); b.type = 'button'; b.setAttribute('aria-pressed', k === measure); b.onclick = () => { measure = k; grid(); $('tabs').querySelector('[aria-pressed=true]').focus(); }; return b; }));
  $('head').replaceChildren(el('th', 'Model'), ...levels.map((l) => el('th', LEVELS[l])), el('th', 'LiveBench'));
  $('grid').replaceChildren(...rows.map((m) => {
    const mine = data.settings.filter((s) => s.model === m.id), tr = el('tr'), first = el('td'); first.append(dot(m.maker), m.name);
    const third = mine.find((s) => s.live !== null), last = el('td', third ? one(third.live) : '–'); if (third) last.append(el('small', `${LEVELS[third.level]}, ${Math.round(third.minutes)} min`));
    tr.append(first, ...levels.map((l) => {
      const s = has.find((x) => x.model === m.id && x.level === l); if (!s) return el('td', '–');
      const td = el('td', undefined, chosen.has(s.id) ? 'pick' : undefined); td.append(el('span', show(value(s)), key && !s[key].beatenBy.length ? 'free' : undefined));
      if (key && key !== MAIN) td.append(el('small', money(s[key].cost)));
      return td;
    }), last);
    tr.onpointerenter = () => light(m.id); tr.onpointerleave = () => light(null); return tr;
  }));
  $('note').textContent = `${note}${chosen.size ? ` Shaded cells are ${key === MAIN ? 'today’s picks' : `the picks on ${name}`}.` : ''}${absent.length ? ` No results yet: ${list(absent)}.` : ''}`;
}

const light = (id) => { if (focus === id) return; focus = id; paint(); for (const g of $('map').querySelectorAll('g[data-model]')) { g.classList.toggle('dim', focus !== null && g.dataset.model !== focus); g.classList.toggle('lit', g.dataset.model === focus); } };
// The dial: a hand sweeps one lap, and each model's arc stops when it finishes a task.
function dial() {
  const box = $('dial'), W = box.clientWidth, C = W / 2, small = W < 460, canvas = box.querySelector('canvas'), root = box.querySelector('svg'), g = canvas.getContext('2d'), scale = Math.min(3, devicePixelRatio || 1);
  const rim = C - (small ? 14 : 20), outer = rim - (small ? 16 : 24), pitch = Math.min(34, (outer - (small ? 60 : 92)) / Math.max(1, runs.length - 1)), wide = pitch * .56, css = getComputedStyle(box), ink = (name) => css.getPropertyValue(name).trim();
  canvas.width = canvas.height = Math.round(W * scale); root.replaceChildren(); root.setAttribute('viewBox', `${-C} ${-C} ${W} ${W}`);
  root.setAttribute('aria-label', `Dial of minutes per task. ${runs.map((s) => `${title(s)}: ${Math.round(s.minutes)}`).join(', ')}.`);
  const turn = (m) => m / lap * Math.PI * 2, at = (r, m) => [r * Math.sin(turn(m)), -r * Math.cos(turn(m))];
  for (let i = 1; i <= 6; i++) { const [x, y] = at(rim, i * lap / 6); svg(root, 'text', { class: 'num', x, y }, +(i * lap / 6).toFixed(1)); }
  const coin = Math.min(13, pitch * .8) / Math.sqrt(Math.max(...runs.map((s) => s[MAIN]?.cost ?? 0)) || 1);
  const rings = runs.map((s, i) => {
    const r = outer - i * pitch, maker = model.get(s.model).maker, ring = { s, r, hue: ink(`--${MAKERS.includes(maker) ? maker : 'other'}`), size: Math.max(wide * .62, coin * Math.sqrt(s[MAIN]?.cost ?? 0)) };
    if (!small) ring.name = svg(root, 'text', { class: 'name', x: -10, y: -r }, model.get(s.model).name); // over the last quarter lap, which no arc reaches
    return ring;
  });
  const arc = (r, from, to) => { g.beginPath(); g.arc(0, 0, r, from - Math.PI / 2, to - Math.PI / 2); };
  paint = () => {
    const t = now, rest = t >= lap, chosen = rings.find((r) => r.s.model === focus);
    g.setTransform(scale, 0, 0, scale, C * scale, C * scale); g.clearRect(-C, -C, W, W);
    const face = g.createRadialGradient(0, -C * .3, C * .1, 0, 0, C); face.addColorStop(0, ink('--glass')); face.addColorStop(1, ink('--face')); g.fillStyle = face; g.beginPath(); g.arc(0, 0, C - 1, 0, 7); g.fill();
    const ticks = lap <= 120 ? lap : 60; g.lineCap = 'butt';
    for (let i = 0; i < ticks; i++) if (i % (ticks / 6) && (small || i / ticks < .92 || i / ticks > .97)) { // clear of the longest name
      const major = !(i % 5), a = at(rim + 4, i * lap / ticks), b = at(rim - (major ? 5 : 1), i * lap / ticks); g.strokeStyle = ink(major ? '--muted' : '--line'); g.lineWidth = 1; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
    if (!rest) { // the light the hand leaves behind it
      const tail = Math.min(turn(t), .9), glow = g.createConicGradient(turn(t) - Math.PI / 2 - tail, 0, 0); glow.addColorStop(0, '#ffffff00'); glow.addColorStop(tail / Math.PI / 2, '#ffffff24'); glow.addColorStop(Math.min(1, tail / Math.PI / 2 + .0001), '#ffffff00');
      g.fillStyle = glow; g.beginPath(); g.arc(0, 0, rim - 10, 0, 7); g.arc(0, 0, rings.at(-1).r - pitch, 7, 0, true); g.fill('evenodd');
    }
    for (const { s, r, hue, size, name } of rings) {
      const end = Math.max(.001, turn(Math.min(t, s.minutes))), done = t >= s.minutes, faded = chosen && chosen.s !== s, [x, y] = at(r, Math.min(t, s.minutes));
      g.globalAlpha = 1; g.lineWidth = 1; g.strokeStyle = ink('--line'); arc(r, 0, Math.PI * 1.5); g.stroke();
      g.globalAlpha = faded ? .16 : 1; g.lineWidth = wide;
      const fade = g.createConicGradient(-Math.PI / 2, 0, 0); fade.addColorStop(0, `${hue}14`); fade.addColorStop(Math.min(.999, end / Math.PI / 2), hue); g.strokeStyle = fade; arc(r, 0, end); g.stroke();
      g.shadowColor = hue; g.shadowBlur = (faded ? 0 : chosen ? 26 : 14) * scale; g.fillStyle = hue;
      const since = (t - s.minutes) / lap * 14, pop = rest || since >= 1 ? 1 : 1 + Math.sin(since * Math.PI) * .7; // the coin lands with a small bounce
      g.beginPath(); g.arc(x, y, done ? size * pop : wide / 2, 0, 7); g.fill(); g.shadowBlur = 0;
      if (done) { g.fillStyle = '#ffffffd9'; g.beginPath(); g.arc(x, y, Math.max(1.2, size * .28), 0, 7); g.fill(); }
      name?.setAttribute('opacity', faded ? .3 : 1);
    }
    g.globalAlpha = 1;
    if (!rest) { const a = at(rings.at(-1).r - pitch, t), b = at(rim - 10, t); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.shadowColor = '#fff'; g.shadowBlur = 10 * scale; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.shadowBlur = 0; }
    const s = chosen?.s, brief = (n) => (small ? n.replace(/^(Claude|Gemini( \d+)?) /, '') : n);
    $('read-top').textContent = s ? brief(model.get(s.model).name) : rest ? 'All done in' : `${runs.filter((o) => o.minutes <= t).length} of ${runs.length} done`;
    $('read-big').textContent = s ? one(s.minutes) : one(rest ? runs[0].minutes : t); $('read-unit').textContent = s ? `min at ${LEVELS[s.level].toLowerCase()}` : 'minutes';
    $('read-more').textContent = s?.[MAIN] ? `${small ? '' : 'Scores '}${one(s[MAIN].score)} for ${money(s[MAIN].cost)}` : '';
  };
  box.onpointermove = box.onclick = (e) => { const b = box.getBoundingClientRect(), far = Math.hypot(e.clientX - b.left - C, e.clientY - b.top - C), ring = rings.reduce((p, q) => (Math.abs(q.r - far) < Math.abs(p.r - far) ? q : p)); light(Math.abs(ring.r - far) <= pitch * .6 ? ring.s.model : null); };
  box.onpointerleave = () => light(null); paint();
}
function sweep(ms) {
  cancelAnimationFrame(frame); let from;
  const tick = (time) => { from ??= time; now = Math.min(lap, (time - from) / ms * lap); paint(); if (now < lap) frame = requestAnimationFrame(tick); };
  frame = requestAnimationFrame(tick);
}

function map() {
  const box = $('map'), W = box.clientWidth, H = box.clientHeight, L = 30, B = 28, all = data.settings.filter((s) => s[MAIN]).map((s) => ({ ...s, ...s[MAIN] })); box.replaceChildren();
  const root = svg(box, 'svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Score against cost per task, with one line per model joining its reasoning levels. The table below lists every value.' });
  const costs = all.map((s) => s.cost), lo = Math.log(Math.min(...costs) / 1.3), hi = Math.log(Math.max(...costs) * 1.3), x = (v) => L + 8 + (Math.log(v) - lo) / (hi - lo) * (W - L - 20);
  const scores = all.map((s) => s.score), y0 = Math.min(...scores) - 3, y1 = Math.max(...scores) + 4, y = (v) => H - B - (v - y0) / (y1 - y0) * (H - B - 10);
  for (let v = Math.ceil(y0 / 10) * 10; v < y1; v += 10) { svg(root, 'line', { class: 'rule', x1: L, x2: W, y1: y(v), y2: y(v) }); svg(root, 'text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, v); }
  for (const v of W < 460 ? [.1, 1, 10] : [.1, .2, .5, 1, 2, 5, 10, 20, 50]) if (Math.log(v) > lo && Math.log(v) < hi) { svg(root, 'line', { class: 'rule', x1: x(v), x2: x(v), y1: 8, y2: H - B }); svg(root, 'text', { x: x(v), y: H - 8, 'text-anchor': 'middle' }, `$${v}`); }
  const groups = data.models.filter((m) => all.some((s) => s.model === m.id)).map((m) => {
    const mine = all.filter((s) => s.model === m.id), g = svg(root, 'g', { 'data-model': m.id });
    const line = svg(g, 'polyline', { points: mine.map((s) => `${x(s.cost)},${y(s.score)}`).join(' ') }); line.style.stroke = colour(m.maker);
    for (const s of mine) { const c = svg(g, 'circle', { cx: x(s.cost), cy: y(s.score), r: picked.has(s.id) ? 7 : 4 }); c.style.stroke = colour(m.maker); c.style.fill = s.beatenBy.length ? 'var(--bg)' : colour(m.maker); }
    return { m, mine, g };
  });
  const taken = all.map((s) => [x(s.cost) - 6, y(s.score) - 6, x(s.cost) + 6, y(s.score) + 6]);
  const spare = [];
  for (const { m, mine, g } of [...groups].sort((a, b) => b.mine.some((s) => picked.has(s.id)) - a.mine.some((s) => picked.has(s.id)))) { // names go where they fit; the rest appear on hover
    const text = svg(g, 'text', { class: 'label' }, m.name), w = text.getComputedTextLength();
    const spot = [...mine].reverse().flatMap((s) => { const [cx, cy] = [x(s.cost), y(s.score)]; return [[cx + 11, cy + 4], [cx - w / 2, cy - 12], [cx - 11 - w, cy + 4], [cx - w / 2, cy + 21]]; }).find(([a, b]) => a >= L && a + w <= W && b > 12 && b < H - B && !taken.some(([p, q, r, t]) => a < r && a + w > p && b - 11 < t && b + 3 > q));
    if (!spot) { text.remove(); spare.push(m.name); continue; }
    text.setAttribute('x', spot[0]); text.setAttribute('y', spot[1]); taken.push([spot[0], spot[1] - 11, spot[0] + w, spot[1] + 3]);
  }
  const tip = el('div', undefined, 'tip'); tip.hidden = true; box.append(tip);
  const show = (e) => {
    const b = box.getBoundingClientRect(), far = (s) => Math.hypot(x(s.cost) - e.clientX + b.left, y(s.score) - e.clientY + b.top), s = all.reduce((p, q) => (far(q) < far(p) ? q : p));
    tip.hidden = far(s) > 24; light(tip.hidden ? null : s.model); if (tip.hidden) return;
    const winner = s.beatenBy.length && by.get(s.beatenBy.find((id) => by.has(id)));
    tip.replaceChildren(el('b', title(s)), el('span', `Score ${one(s.score)} for ${money(s.cost)} a task`), ...[['CursorBench', s.cursor?.score], ['GameBench 2', s.game?.score], ['ARC-AGI-2', s.arc]].filter(([, v]) => v != null).map(([k, v]) => el('span', `${k}: ${one(v)}`)), el('span', winner ? `Beaten by ${title(winner)}` : s.beatenBy.length ? 'Beaten by a model not shown' : 'Nothing scores as high for less'));
    const w = tip.offsetWidth, px = x(s.cost) + 14; tip.style.transform = `translate(${Math.max(0, px + w > W ? px - w - 28 : px)}px,${Math.min(H - tip.offsetHeight, y(s.score) + 14)}px)`;
  };
  box.onpointermove = show; box.onclick = show; box.onpointerleave = () => { tip.hidden = true; light(null); };
}

try {
  const response = await fetch('data.json'); if (!response.ok) throw new Error(String(response.status));
  data = await response.json(); model = new Map(data.models.map((m) => [m.id, m])); by = new Map(data.settings.map((s) => [s.id, s])); picked = new Set(bench(MAIN).picks.map((p) => p.id));
  runs = data.settings.filter((s) => s.minutes > 0).sort((a, z) => z.minutes - a.minutes); // longest outside, so the arcs spiral in
  const need = Math.max(0, ...runs.map((s) => s.minutes)) / .75; lap = [6, 12, 18, 24, 30, 36, 48, 60, 90, 120, 180, 240, 360, 600].find((v) => v >= need) ?? Math.ceil(need / 60) * 60; now = lap;
  words(); grid();
  const watch = (box, draw) => { let width = 0; new ResizeObserver(() => { const w = box.clientWidth; if (w > 99 && w !== width) { const first = !width; width = w; draw(first); } }).observe(box); };
  watch($('map'), map);
  if (runs.length) watch($('dial'), (first) => { dial(); if (first && !matchMedia('(prefers-reduced-motion: reduce)').matches) { $('start').hidden = false; $('start').onclick = (e) => { e.stopPropagation(); sweep(7000); }; sweep(4500); } });
  else $('dial').parentElement.hidden = true;
} catch (error) { console.error(error); $('lede').textContent = 'Today’s numbers didn’t load. Refresh the page to try again.'; }
