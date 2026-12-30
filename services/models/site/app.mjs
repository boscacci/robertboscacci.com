const $ = (id) => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (parent, tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; parent.append(e); return e; };
const money = (v) => `$${v.toFixed(2)}`, one = (v) => v.toFixed(1), short = (v) => (v < 1000 ? String(v) : `${Math.round(v / 1000)}k`);
const LEVELS = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const MAKERS = ['Anthropic', 'Google', 'OpenAI', 'xAI'], colour = (maker) => `var(--${MAKERS.includes(maker) ? maker : 'other'})`;
const dot = (maker) => { const i = el('i', undefined, 'dot'); i.style.background = colour(maker); return i; };
const MEASURES = {
  score: ['CursorBench score', one, 'CursorBench’s score on coding-agent tasks, out of 100. Higher is better.'],
  cost: ['Cost', money, 'Average dollars per CursorBench task. Lower is better.'],
  tokens: ['Tokens', short, 'Average tokens per CursorBench task. No source publishes time at every level, and more tokens usually means a longer wait from the same model.'],
  arc: ['ARC-AGI-2 score', one, 'ARC-AGI-2 tests abstract puzzles, so it checks whether a level holds up outside coding. Out of 100; higher is better.'],
};
let data, model, by, picked, measure = 'score', focus = null;
const title = (s) => `${model.get(s.model).name} ${LEVELS[s.level]}`;
const day = (iso, zone) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });

function words() {
  const role = (name) => by.get(data.picks.find((p) => p.roles.includes(name)).id), best = role('Best balance'), top = role('Top score'), b = (t) => el('b', t);
  $('lede').replaceChildren(b(title(best)), ' is the best balance: a score of ', b(one(best.score)), ' for ', b(money(best.cost)), ' a task.',
    ...(top === best ? [' It also has the top score.'] : [' The top scorer, ', b(title(top)), `, gets ${one(top.score)} for ${money(top.cost)}.`]));
  $('picks').replaceChildren(...data.picks.map((p) => ({ s: by.get(p.id), roles: p.roles })).sort((a, z) => z.s.score - a.s.score).map(({ s, roles }) => {
    const tr = el('tr'), first = el('td'); first.append(dot(model.get(s.model).maker), title(s), el('small', roles.map((r, i) => (i ? r[0].toLowerCase() + r.slice(1) : r)).join(', ')));
    tr.append(first, el('td', one(s.score)), el('td', money(s.cost))); return tr;
  }));
  $('legend').replaceChildren(...[...new Set(data.models.map((m) => m.maker))].sort().map((maker) => { const li = el('li'); li.append(dot(maker), maker); return li; }));
  $('how').textContent = `Scores and costs are from CursorBench. A pick must be within ${data.within} points of the top score there and on ARC-AGI-2. Best balance weighs score and cost equally among picks no other setting beats.`;
  $('intro').textContent = 'Each model at each level it offers. An underlined value is a level that nothing beats: no other setting scores as high for less. The last column is a third opinion from LiveBench, which tests each model at one level only.';
  $('fresh').textContent = `${Date.now() - new Date(data.checkedAt) > 50 * 3600e3 ? 'Updates have stopped; these are the last good numbers. ' : ''}Checked ${day(data.checkedAt, 'America/Los_Angeles')}, with LiveBench’s ${day(data.release, 'UTC')} release.${data.missing.length ? ` Not yet in the CursorBench data used here: ${data.missing.join(', ')}.` : ''}`;
}

function grid() {
  const levels = Object.keys(LEVELS).filter((l) => data.settings.some((s) => s.level === l)), [, show, note] = MEASURES[measure];
  $('tabs').replaceChildren(...Object.entries(MEASURES).map(([key, [label]]) => { const b = el('button', label); b.type = 'button'; b.setAttribute('aria-pressed', key === measure); b.onclick = () => { measure = key; grid(); $('tabs').querySelector('[aria-pressed=true]').focus(); }; return b; }));
  $('head').replaceChildren(el('th', 'Model'), ...levels.map((l) => el('th', LEVELS[l])), el('th', 'LiveBench'));
  $('grid').replaceChildren(...data.models.map((m) => {
    const mine = data.settings.filter((s) => s.model === m.id), tr = el('tr'), first = el('td'); first.append(dot(m.maker), m.name);
    const third = mine.find((s) => s.live !== null), last = el('td', third ? one(third.live) : '–'); if (third) last.append(el('small', `${LEVELS[third.level]}, ${Math.round(third.minutes)} min`));
    tr.append(first, ...levels.map((l) => {
      const s = mine.find((x) => x.level === l), td = el('td', s && s[measure] !== null ? undefined : '–');
      if (td.textContent) return td;
      td.append(el('span', show(s[measure]), s.beatenBy.length ? undefined : 'free')); if (picked.has(s.id)) td.className = 'pick';
      return td;
    }), last);
    tr.onpointerenter = () => light(m.id); tr.onpointerleave = () => light(null); return tr;
  }));
  $('note').textContent = `${note} Shaded cells are today’s picks.`;
}

const light = (id) => { focus = id; for (const g of $('map').querySelectorAll('g[data-model]')) { g.classList.toggle('dim', focus !== null && g.dataset.model !== focus); g.classList.toggle('lit', g.dataset.model === focus); } };
function map() {
  const box = $('map'), W = box.clientWidth, H = box.clientHeight, L = 30, B = 28, all = data.settings; box.replaceChildren();
  const root = svg(box, 'svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': 'Score against cost per task, with one line per model joining its reasoning levels. The table below lists every value.' });
  const costs = all.map((s) => s.cost), lo = Math.log(Math.min(...costs) / 1.3), hi = Math.log(Math.max(...costs) * 1.3), x = (v) => L + 8 + (Math.log(v) - lo) / (hi - lo) * (W - L - 20);
  const scores = all.map((s) => s.score), y0 = Math.min(...scores) - 3, y1 = Math.max(...scores) + 4, y = (v) => H - B - (v - y0) / (y1 - y0) * (H - B - 10);
  for (let v = Math.ceil(y0 / 10) * 10; v < y1; v += 10) { svg(root, 'line', { class: 'rule', x1: L, x2: W, y1: y(v), y2: y(v) }); svg(root, 'text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, v); }
  for (const v of W < 460 ? [.1, 1, 10] : [.1, .2, .5, 1, 2, 5, 10, 20, 50]) if (Math.log(v) > lo && Math.log(v) < hi) { svg(root, 'line', { class: 'rule', x1: x(v), x2: x(v), y1: 8, y2: H - B }); svg(root, 'text', { x: x(v), y: H - 8, 'text-anchor': 'middle' }, `$${v}`); }
  const groups = data.models.map((m) => {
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
    tip.replaceChildren(el('b', title(s)), el('span', `Score ${one(s.score)} for ${money(s.cost)} a task`), ...(s.arc === null ? [] : [el('span', `ARC-AGI-2: ${one(s.arc)}`)]), el('span', winner ? `Beaten by ${title(winner)}` : s.beatenBy.length ? 'Beaten by a model not shown' : 'Nothing scores as high for less'));
    const w = tip.offsetWidth, px = x(s.cost) + 14; tip.style.transform = `translate(${Math.max(0, px + w > W ? px - w - 28 : px)}px,${Math.min(H - tip.offsetHeight, y(s.score) + 14)}px)`;
  };
  box.onpointermove = show; box.onclick = show; box.onpointerleave = () => { tip.hidden = true; light(null); };
}

try {
  const response = await fetch('data.json'); if (!response.ok) throw new Error(String(response.status));
  data = await response.json(); model = new Map(data.models.map((m) => [m.id, m])); by = new Map(data.settings.map((s) => [s.id, s])); picked = new Set(data.picks.map((p) => p.id));
  words(); grid(); let width = 0;
  new ResizeObserver(() => { const now = $('map').clientWidth; if (now > 99 && now !== width) { width = now; map(); } }).observe($('map'));
} catch (error) { console.error(error); $('lede').textContent = 'Today’s numbers didn’t load. Refresh the page to try again.'; }
