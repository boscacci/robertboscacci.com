const $ = (id) => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (parent, tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; parent.append(e); return e; };
const money = (v) => `$${v.toFixed(v < .1 ? 3 : 2)}`, one = (v) => v.toFixed(1);
const MAKERS = ['Anthropic', 'Google', 'OpenAI', 'xAI'], colour = (m) => `var(--${MAKERS.includes(m.maker) ? m.maker : 'other'})`;
const dot = (m) => { const i = el('i', undefined, 'dot'); i.style.background = colour(m); return i; };
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let data, picks, lap, clock, frame = 0;

const row = (m, extra, cls) => { const tr = el('tr', undefined, cls), first = el('td'); first.append(dot(m), m.name); if (extra.small) first.append(el('small', extra.small)); tr.append(first, ...[one(m.score), money(m.cost), one(m.minutes)].map((v) => el('td', v))); if (extra.by) tr.append(el('td', extra.by, 'by')); return tr; };
const day = (iso, zone) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });

function words() {
  const best = picks.find((m) => m.roles.includes('Best balance')), top = picks.find((m) => m.roles.includes('Top score'));
  const b = (t) => el('b', t);
  $('lede').replaceChildren(b(best.name), ' is the best balance: a score of ', b(one(best.score)), ' for ', b(money(best.cost)), ' and ', b(one(best.minutes)), ' minutes a task.',
    ...(top === best ? [' It also has the top score.'] : [' The top scorer, ', b(top.name), `, gets ${one(top.score)} for ${money(top.cost)} and ${one(top.minutes)} minutes.`]));
  $('picks').replaceChildren(...picks.map((m) => row(m, { small: m.roles.map((r, i) => (i ? r[0].toLowerCase() + r.slice(1) : r)).join(', ') })));
  const shown = [...new Set(data.models.map((m) => (MAKERS.includes(m.maker) ? m.maker : 'Others')))].sort((x, y) => (x === 'Others') - (y === 'Others') || x.localeCompare(y));
  $('legend').replaceChildren(...shown.map((maker) => { const li = el('li'); li.append(dot({ maker }), maker); return li; }));
  $('how').textContent = `One lap is ${lap} minutes. Each arc ends when that model finishes an average task, and the coin’s area is what the task cost. Picks come from models within ${data.within} points of the top score; best balance weighs score, cost and time equally.`;
  $('intro').textContent = `Anthropic, Google, OpenAI and xAI models, plus any other within ${data.within} points of the top. Each ran at its highest effort setting unless LiveBench chose another. A hollow dot is beaten: some tested model is at least as good on score, cost and time. The cost and time scales are logarithmic.`;
  $('all').replaceChildren(...data.models.map((m) => row(m, { by: m.beatenBy.length ? m.beatenBy[0] + (m.beatenBy.length > 1 ? ` and ${m.beatenBy.length - 1} more` : '') : 'Nothing' }, picks.some((p) => p.id === m.id) ? 'pick' : '')));
  const stale = Date.now() - new Date(data.checkedAt) > 50 * 3600e3;
  $('fresh').textContent = `${stale ? 'Updates have stopped; these are the last good numbers. ' : ''}Checked ${day(data.checkedAt, 'America/Los_Angeles')}, using LiveBench’s ${day(data.release, 'UTC')} release. Cost and minutes average the same five kinds of agent task; minutes count only time spent in model calls.`;
}

function dial() {
  const root = $('dial').querySelector('svg'), W = $('dial').clientWidth, C = W / 2, small = W < 460, rim = C - 20, outer = C - 52, pitch = Math.min(40, (outer - C * .4) / Math.max(1, picks.length - 1));
  root.replaceChildren(); root.setAttribute('viewBox', `${-C} ${-C} ${W} ${W}`); root.setAttribute('aria-label', 'Dial showing how long each pick takes and what it costs. The table lists the same values.');
  const at = (r, m) => { const a = m / lap * Math.PI * 2; return [r * Math.sin(a), -r * Math.cos(a)]; };
  svg(root, 'circle', { r: C - 1, class: 'face' });
  const step = lap / 6;
  for (let i = 0; i < 36; i++) { if (i % 6) { const [a, b] = [at(rim - 4, i * lap / 36), at(rim + 4, i * lap / 36)]; svg(root, 'line', { class: 'tick', x1: a[0], y1: a[1], x2: b[0], y2: b[1] }); } }
  for (let i = 1; i <= 6; i++) { const [x, y] = at(rim, i * step); svg(root, 'text', { class: 'num', x, y }, +(i * step).toFixed(1)); }
  const coin = Math.min(24, pitch * .62) / Math.sqrt(Math.max(...picks.map((m) => m.cost)));
  const rings = picks.map((m, i) => {
    const r = outer - i * pitch; svg(root, 'circle', { r, class: 'track' });
    const path = svg(root, 'path', { class: 'arc', 'stroke-width': 9 }); path.style.stroke = colour(m);
    return { m, r, path };
  });
  for (const g of rings) { // names sit over the end of the lap, which no arc reaches
    const label = svg(root, 'text', { class: 'name', x: -9, y: -g.r }, `${small ? g.m.name.replace(/^(Claude|Gemini( \d+)?) /, '') : g.m.name}  ${one(g.m.score)}`), box = label.getBBox();
    const back = svg(root, 'rect', { x: box.x - 5, y: box.y - 2, width: box.width + 10, height: box.height + 4, class: 'face', stroke: 'none' }); back.style.stroke = 'none'; root.insertBefore(back, label);
    g.coin = svg(root, 'circle', { r: Math.max(4, coin * Math.sqrt(g.m.cost)) }); g.coin.style.fill = colour(g.m);
    g.price = svg(root, 'text', { class: 'price' }, small ? '' : money(g.m.cost)); // the table right below has them on phones
  }
  const hand = svg(root, 'line', { class: 'hand' });
  clock = (t) => {
    for (const { m, r, path, coin: c, price } of rings) {
      const end = Math.max(.01, Math.min(t, m.minutes)), [x, y] = at(r, end), done = t >= m.minutes;
      path.setAttribute('d', `M0,${-r}A${r},${r} 0 ${end > lap / 2 ? 1 : 0} 1 ${x},${y}`);
      c.setAttribute('cx', x); c.setAttribute('cy', y); c.setAttribute('opacity', done ? 1 : 0); price.setAttribute('opacity', done ? 1 : 0);
      const [px, py] = at(r, m.minutes + (Number(c.getAttribute('r')) + 20) / r / Math.PI / 2 * lap); price.setAttribute('x', px); price.setAttribute('y', py);
    }
    const [a, b] = [at(outer - pitch * (picks.length - 1) - 14, t), at(rim - 12, t)]; for (const [k, v] of [['x1', a[0]], ['y1', a[1]], ['x2', b[0]], ['y2', b[1]]]) hand.setAttribute(k, v);
    const rest = t >= lap, count = picks.filter((m) => m.minutes <= t).length;
    $('read-top').textContent = rest ? 'All picks done in' : `${count} of ${picks.length} picks done`; $('read-big').textContent = one(rest ? Math.max(...picks.map((m) => m.minutes)) : t); $('read-unit').textContent = 'minutes';
  };
}
function run(ms) {
  cancelAnimationFrame(frame); const from = performance.now();
  const tick = (now) => { const t = Math.min(lap, Math.max(0, now - from) / ms * lap); clock(t); if (t < lap) frame = requestAnimationFrame(tick); };
  frame = requestAnimationFrame(tick);
}

function map(box) {
  const key = box.dataset.axis, W = box.clientWidth, H = box.clientHeight, L = 30, B = 28, values = data.models.map((m) => m[key]);
  box.replaceChildren(); const root = svg(box, 'svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Score against ${key} per task. The table below lists every value.` });
  const lo = Math.log(Math.min(...values) / 1.35), hi = Math.log(Math.max(...values) * 1.35), x = (v) => L + 8 + (Math.log(v) - lo) / (hi - lo) * (W - L - 20);
  const scores = data.models.map((m) => m.score), y0 = Math.floor(Math.min(...scores) / 5) * 5 - 2, y1 = Math.max(...scores) + 3, y = (v) => H - B - (v - y0) / (y1 - y0) * (H - B - 10);
  for (let v = Math.ceil(y0 / 10) * 10; v < y1; v += 10) { svg(root, 'line', { class: 'grid', x1: L, x2: W, y1: y(v), y2: y(v) }); svg(root, 'text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end' }, v); }
  for (const p of [.01, .1, 1, 10, 100]) for (const k of [1, 2, 5]) { const v = p * k; if (Math.log(v) > lo && Math.log(v) < hi) { svg(root, 'line', { class: 'grid', x1: x(v), x2: x(v), y1: 8, y2: H - B }); svg(root, 'text', { x: x(v), y: H - 8, 'text-anchor': 'middle' }, key === 'cost' ? `$${+v.toFixed(2)}` : `${+v.toFixed(2)} min`); } }
  const taken = data.models.map((m) => [x(m[key]) - 8, y(m.score) - 8, x(m[key]) + 8, y(m.score) + 8]);
  for (const m of data.models) { const c = svg(root, 'circle', { cx: x(m[key]), cy: y(m.score), r: picks.some((p) => p.id === m.id) ? 7 : 5, 'stroke-width': 2 }); c.style.stroke = colour(m); c.style.fill = m.beatenBy.length ? 'var(--bg)' : colour(m); }
  const order = [...data.models].sort((a, b) => picks.some((p) => p.id === b.id) - picks.some((p) => p.id === a.id));
  for (const m of order) { // a name goes wherever it fits; the tooltip and table cover the rest
    const text = svg(root, 'text', { class: 'label' }, m.name), w = text.getComputedTextLength(), cx = x(m[key]), cy = y(m.score);
    const spot = [[cx + 11, cy + 4], [cx - 11 - w, cy + 4], [cx - w / 2, cy - 12], [cx - w / 2, cy + 21]].find(([a, b]) => a >= L && a + w <= W && b > 12 && b < H - B && !taken.some(([p, q, r, s]) => a < r && a + w > p && b - 11 < s && b + 3 > q));
    if (!spot) { text.remove(); continue; }
    text.setAttribute('x', spot[0]); text.setAttribute('y', spot[1]); taken.push([spot[0], spot[1] - 11, spot[0] + w, spot[1] + 3]);
  }
  const tip = el('div', undefined, 'tip'); tip.hidden = true; box.append(tip);
  const show = (e) => {
    const b = box.getBoundingClientRect(), far = (m) => Math.hypot(x(m[key]) - e.clientX + b.left, y(m.score) - e.clientY + b.top), m = data.models.reduce((p, q) => (far(q) < far(p) ? q : p));
    tip.hidden = far(m) > 24; if (tip.hidden) return;
    tip.replaceChildren(el('b', m.name), el('span', `Score ${one(m.score)}${m.effort ? `, ${m.effort} effort` : ''}`), el('span', `${money(m.cost)} and ${one(m.minutes)} minutes a task`), el('span', m.beatenBy.length ? `Beaten by ${m.beatenBy[0]}` : 'Nothing beats it on all three'));
    const w = tip.offsetWidth, px = x(m[key]) + 14; tip.style.transform = `translate(${Math.max(0, px + w > W ? px - w - 28 : px)}px,${Math.min(H - tip.offsetHeight, y(m.score) + 14)}px)`;
  };
  box.onpointermove = show; box.onclick = show; box.onpointerleave = () => { tip.hidden = true; };
}

try {
  const response = await fetch('data.json'); if (!response.ok) throw new Error(String(response.status));
  data = await response.json();
  const by = new Map(data.models.map((m) => [m.id, m])); picks = data.picks.map((p) => ({ ...by.get(p.id), roles: p.roles })).sort((a, b) => b.score - a.score);
  const need = Math.max(...picks.map((m) => m.minutes)) / .75; lap = [6, 12, 18, 24, 30, 36, 48, 60, 90, 120, 180, 240, 360, 600].find((v) => v >= need) ?? Math.ceil(need / 60) * 60;
  words();
  // draw once the stylesheet has given the dial a size, and again whenever that size changes
  let width = 0;
  new ResizeObserver(() => {
    const now = $('dial').clientWidth, first = !width; if (now < 100 || now === width) return;
    width = now; cancelAnimationFrame(frame); dial(); clock(lap); document.querySelectorAll('.map').forEach(map);
    if (first && !calm.matches) { $('start').hidden = false; $('start').onclick = () => run(6000); run(3500); }
  }).observe($('dial'));
} catch (error) { console.error(error); $('lede').textContent = 'Today’s numbers didn’t load. Refresh the page to try again.'; }
