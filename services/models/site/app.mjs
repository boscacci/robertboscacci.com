const $ = (id) => document.getElementById(id), NS = 'http://www.w3.org/2000/svg';
const el = (tag, text, cls) => { const e = document.createElement(tag); if (text !== undefined) e.textContent = text; if (cls) e.className = cls; return e; };
const svg = (parent, tag, attrs = {}, text) => { const e = document.createElementNS(NS, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); if (text !== undefined) e.textContent = text; parent.append(e); return e; };
const money = (v) => `$${v.toFixed(v < .01 ? 3 : 2)}`, one = (v) => v.toFixed(1), short = (v) => (v < 1000 ? String(v) : `${Math.round(v / 1000)}k`);
const span = (v, s) => `${s.minutes === null ? '~' : ''}${v < 10 ? one(v) : Math.round(v)}`; // a tilde marks an estimate
const LEVELS = { none: 'None', minimal: 'Minimal', low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max' };
const MAKERS = ['Anthropic', 'Google', 'OpenAI', 'xAI'], colour = (maker) => `var(--${MAKERS.includes(maker) ? maker : 'other'})`;
const dot = (maker) => { const i = el('i', undefined, 'dot'); i.style.background = colour(maker); return i; };
const MAIN = 'average'; // of FrontierCode and CursorBench; supplies the dial, the groups, the chart and the first two tabs
const PAIR = { frontier: 'FrontierCode', cursor: 'CursorBench' };
const of = (bench, key = 'score') => (s) => s[bench]?.[key] ?? null;
const MEASURES = { // label, value, format, note, and the benchmark whose picks and underlines apply
  score: ['Score', of(MAIN), one, 'Average of FrontierCode and CursorBench, out of 100. Higher is better.', MAIN],
  cost: ['Cost', of(MAIN, 'cost'), money, 'Average cost per task on FrontierCode and CursorBench. Lower is better.', MAIN],
  tokens: ['Tokens', of('frontier', 'tokens'), short, 'Average tokens written per FrontierCode task. Fewer is usually cheaper and faster.'],
  time: ['Time', (s) => s.time, span, 'Average minutes per LiveBench task. LiveBench times one level per model. Values marked ~ are estimated from the tokens other levels use.'],
  frontier: ['FrontierCode', of('frontier'), one, 'Tests whether a project’s maintainers would accept the code. Score out of 100, with cost per task.', 'frontier'],
  cursor: ['CursorBench', of('cursor'), one, 'Tests coding agents on real tasks. Original score out of 100, before adjusting, with cost per task.', 'cursor'],
  game: ['GameBench 2', of('game'), one, 'Models write programs that play strategy games against each other. Score out of 100, relative to the other models, with cost per program.', 'game'],
  arc: ['ARC-AGI-2', (s) => s.arc, one, 'Abstract puzzles, not coding. Score out of 100.'],
};
let data, model, by, picked, runs, lap, limit, measure = 'score', focus = null, level = null, card = null, now = 0, frame = 0, paint = () => {}, listed = []; // listed: each row in the groups with its minutes
const title = (s) => `${model.get(s.model).name} ${LEVELS[s.level]}`;
const day = (iso, zone) => new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: zone });

const bench = (key) => data.benchmarks.find((b) => b.key === key);
const list = (names) => new Intl.ListFormat('en').format(names);

const TIERS = { // heading, and what it's for
  plan: ['Planning only', 'The highest scores, at any price'], work: ['Everyday work', 'Strong scores at a moderate price'], quick: ['Quick and cheap', 'The lowest prices, for simple jobs'],
};
const hearts = new Set((() => { try { return JSON.parse(sessionStorage.getItem('hearts')) ?? []; } catch { return []; } })()); // kept in this tab only
function heart(id) { // every row for the same model and level changes together
  const b = el('button', undefined, 'heart'); b.type = 'button'; b.dataset.id = id; b.setAttribute('aria-label', `Heart ${title(by.get(id))}`); b.setAttribute('aria-pressed', hearts.has(id));
  b.onclick = (e) => {
    e.stopPropagation(); if (!hearts.delete(id)) hearts.add(id);
    for (const x of document.querySelectorAll('.heart')) x.setAttribute('aria-pressed', hearts.has(x.dataset.id));
    try { sessionStorage.setItem('hearts', JSON.stringify([...hearts])); } catch { /* storage is blocked, so hearts last until a reload */ }
  };
  return b;
}
function words() {
  const tiers = data.tiers.filter((t) => t.ids.length); listed = [];
  $('lede').hidden = true;
  $('picks').replaceChildren(...tiers.flatMap((t) => {
    const head = el('tr', undefined, 'tier'), th = el('th'), more = t.more ?? [], open = el(more.length ? 'button' : 'span', TIERS[t.key][0]); th.colSpan = 5; th.scope = 'rowgroup'; th.append(open, el('small', TIERS[t.key][1])); head.append(th);
    const rows = [...t.ids, ...more].map((id) => {
      const s = by.get(id), tr = el('tr'); listed.push([tr, s.time]); const first = el('td'), on = runs.some((r) => r.id === s.model), name = el(on ? 'button' : 'span'); name.append(dot(model.get(s.model).maker), title(s)); first.append(name); const from = Object.keys(s[MAIN].parts); if (from.length < 2) first.append(el('small', `Tested by ${PAIR[from[0]]} only`)); if (!on) first.append(el('small', 'Not on the clock'));
      if (on) { name.type = 'button'; tr.className = 'go'; tr.onclick = () => { show(id); $('dial').scrollIntoView({ block: 'nearest', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); }; }
      tr.append(first, el('td', one(s[MAIN].score)), el('td', money(s[MAIN].cost)), el('td', s.time === null ? '–' : span(s.time, s))); if (s.time !== null) tr.lastChild.append(el('span', ' min', 'wide')); const last = el('td'); last.append(heart(id)); tr.append(last); return tr;
    }), extra = rows.slice(t.ids.length);
    if (more.length) { // the caret opens the rest of the top five
      const count = el('span', undefined, 'count'), set = (on) => { open.setAttribute('aria-expanded', on); const kept = more.map((id) => on || hearts.has(id)), left = kept.filter((k) => !k).length; extra.forEach((r, i) => { r.hidden = !kept[i]; }); count.textContent = on ? 'Show less' : left ? `${left} more` : ''; }; // hearted ones stay in view
      open.type = 'button'; open.append(count); open.onclick = () => set(open.getAttribute('aria-expanded') !== 'true'); set(false);
    }
    return [head, ...rows];
  }));
  $('legend').replaceChildren(...[...new Set(data.models.map((m) => m.maker))].sort().map((maker) => { const li = el('li'); li.append(dot(maker), maker); return li; }));
  const rough = runs.filter((r) => r.levels.some((s) => s.rough)).map((r) => model.get(r.id).name);
  const far = runs.flatMap((r) => r.levels).filter((s) => s.time > limit).map((s) => `${title(s)} (${span(s.time, s)} min)`);
  $('timing').replaceChildren(...[
    ['Models shown:', 'today’s picks, then the best value.'],
    ['White rings', 'mark today’s picks, or a model’s best-value level if it has none.'],
    ['Price tags', 'are on the top two picks in each group.'],
    ...(rough.length ? [['Rough times:', `LiveBench hasn’t timed ${list(rough)}, so those are guesses from the same company’s other models.`]] : []),
    ...(far.length ? [[`Over ${limit} minutes:`, `${list(far)}. Not on the clock, but in the panel.`]] : []),
  ].map(([term, text]) => { const li = el('li'); li.append(el('b', term), ` ${text}`); return li; }));
  $('fresh').textContent = `${Date.now() - new Date(data.checkedAt) > 50 * 3600e3 ? 'Updates have stopped; these are the last good numbers. ' : ''}Updated ${day(data.checkedAt, 'America/Los_Angeles')}. LiveBench’s results are from ${day(data.release, 'UTC')}.`;
}

function grid() {
  const [name, value, show, note, key] = MEASURES[measure], has = data.settings.filter((s) => value(s) !== null), levels = Object.keys(LEVELS).filter((l) => has.some((s) => s.level === l));
  const chosen = key === MAIN ? picked : new Set(key ? bench(key).picks.map((p) => p.id) : []), rows = data.models.filter((m) => has.some((s) => s.model === m.id)), absent = data.models.filter((m) => !rows.includes(m)).map((m) => m.name);
  const peak = (m) => Math.max(...has.filter((s) => s.model === m.id).map(value)); if (['frontier', 'cursor', 'game', 'arc'].includes(measure)) rows.sort((a, b) => peak(b) - peak(a));
  $('tabs').replaceChildren(...Object.entries(MEASURES).map(([k, [label]]) => { const b = el('button', label); b.type = 'button'; b.setAttribute('aria-pressed', k === measure); b.onclick = () => { measure = k; grid(); $('tabs').querySelector('[aria-pressed=true]').focus(); }; return b; }));
  $('head').replaceChildren(el('th', 'Model'), ...levels.map((l) => el('th', LEVELS[l])), el('th', 'LiveBench'));
  $('grid').replaceChildren(...rows.map((m) => {
    const mine = data.settings.filter((s) => s.model === m.id), tr = el('tr'), first = el('td'); first.append(dot(m.maker), m.name);
    const third = mine.find((s) => s.live !== null), last = el('td', third ? one(third.live) : '–'); if (third) last.append(el('small', `${LEVELS[third.level]}, ${Math.round(third.minutes)} min`));
    tr.append(first, ...levels.map((l) => {
      const s = has.find((x) => x.model === m.id && x.level === l); if (!s) return el('td', '–');
      const td = el('td', undefined, chosen.has(s.id) ? 'pick' : undefined); td.append(el('span', show(value(s), s), key && !s[key].beatenBy.length ? 'free' : undefined));
      if (key && key !== MAIN) td.append(el('small', money(s[key].cost)));
      return td;
    }), last);
    tr.onpointerenter = () => light(m.id); tr.onpointerleave = () => light(null); return tr;
  }));
  $('note').textContent = `${note}${chosen.size ? ` Shaded: ${key === MAIN ? 'today’s picks' : `${name}’s standouts, from the cheapest strong score to the highest`}.` : ''}${absent.length ? ` No results yet: ${list(absent)}.` : ''}`;
}

const light = (id, at = null) => { if (focus === id && level === at) return; focus = id; level = at; paint(); for (const g of document.querySelectorAll('.map g[data-model]')) { g.classList.toggle('dim', focus !== null && g.dataset.model !== focus); g.classList.toggle('lit', g.dataset.model === focus); } };
// The dial: a hand sweeps one lap, and a coin lands on a model's ring as each of its reasoning levels finishes a task.
const brief = (n) => n.replace(/^(Claude|Gemini( \d+)?) /, '');
const fit = (text, width) => { let t = text.textContent; while (t.length > 4 && text.getComputedTextLength() > width) { t = t.slice(0, -1).replace(/[\s.]+$/, ''); text.textContent = `${t}…`; } };
function dial() {
  const box = $('dial'), W = box.clientWidth, C = W / 2, small = W < 460, canvas = box.querySelector('canvas'), root = box.querySelector('svg'), g = canvas.getContext('2d'), scale = Math.min(3, devicePixelRatio || 1);
  const rim = C - (small ? 11 : 20), outer = rim - (small ? 17 : 24), pitch = Math.min(34, (outer - (small ? 44 : 98)) / Math.max(1, runs.length - 1)), css = getComputedStyle(box), ink = (name) => css.getPropertyValue(name).trim();
  const wide = pitch * .3, type = small ? 10.5 : 12, font = `600 ${type}px system-ui, sans-serif`, priced = new Set(data.tiers.flatMap((t) => t.ids.slice(0, 2)));
  const coin = pitch * .5 / Math.sqrt(Math.max(...runs.flatMap((r) => r.levels).filter((s) => s.time <= limit).map((s) => s[MAIN].cost)));
  canvas.width = canvas.height = Math.round(W * scale); root.replaceChildren(); root.setAttribute('viewBox', `${-C} ${-C} ${W} ${W}`); g.font = font;
  const turn = (m) => m / lap * Math.PI * 2, at = (r, m) => [r * Math.sin(turn(m)), -r * Math.cos(turn(m))];
  for (let m = 5; m <= lap; m += 5) { const [x, y] = at(rim, m); svg(root, 'text', { class: 'num', x, y }, m); }
  const rings = runs.map(({ id, levels, featured }, i) => {
    const r = outer - i * pitch, { maker, name } = model.get(id), beads = levels.filter((s) => s.time <= limit).sort((a, b) => a.time - b.time).map((s) => ({ s, stop: s.time, star: featured.includes(s.id), size: Math.max(small ? 2.4 : 3, coin * Math.sqrt(s[MAIN].cost)) }));
    const ring = { id, r, beads, main: Math.max(...beads.filter((b) => b.star).map((b) => b.stop)), end: beads.at(-1).stop, hue: ink(`--${MAKERS.includes(maker) ? maker : 'other'}`) };
    ring.name = svg(root, 'text', { class: 'name', x: small ? -6 : -10, y: -r }, brief(name)); ring.name.style.fontSize = `${Math.min(12, pitch * .85)}px`; fit(ring.name, Math.sqrt(rim ** 2 - r ** 2) - 14);
    return ring;
  });
  const beads = rings.flatMap((r) => r.beads.map((b) => Object.assign(b, { hue: r.hue, model: r.id, at: at(r.r, b.stop) }))), hole = rings.at(-1).r - pitch * .8;
  const tags = []; // prices sit on their coins, or just above or below one when two would overlap
  for (const b of beads.filter((b) => priced.has(b.s.id))) {
    const text = money(b.s[MAIN].cost), w = g.measureText(text).width + type, h = type * 1.55, clear = small && Math.abs(b.at[1]) < 32 ? w / 2 + 27 : 0, x = b.at[0] >= 0 ? Math.max(b.at[0], w / 2 + 2, clear) : Math.min(b.at[0], -clear); // off the names and the play button
    const y = [0, -1, 1, -2, 2].map((n) => b.at[1] + n * (h + 1)).find((y) => !tags.some((t) => Math.abs(t.x - x) < (t.w + w) / 2 + 1 && Math.abs(t.y - y) < h + 1)) ?? b.at[1];
    tags.push({ b, text, w, h, x, y });
  }
  const arc = (r, from, to) => { g.beginPath(); g.arc(0, 0, r, from - Math.PI / 2, to - Math.PI / 2); };
  paint = () => {
    const t = now, rest = t >= limit, chosen = rings.find((r) => r.id === focus);
    g.setTransform(scale, 0, 0, scale, C * scale, C * scale); g.clearRect(-C, -C, W, W); g.globalAlpha = 1;
    const face = g.createRadialGradient(0, -C * .3, C * .1, 0, 0, C); face.addColorStop(0, ink('--glass')); face.addColorStop(1, ink('--face')); g.fillStyle = face; g.beginPath(); g.arc(0, 0, C - 1, 0, 7); g.fill();
    g.lineCap = 'butt'; g.lineWidth = 1; g.strokeStyle = ink('--line');
    for (let i = 0; i < lap; i++) if (i % 5) { const a = at(rim + 4, i), b = at(rim - 1, i); g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); }
    if (!rest) { // the light the hand leaves behind it
      const tail = Math.max(.001, Math.min(turn(t), .9)), glow = g.createConicGradient(turn(t) - Math.PI / 2 - tail, 0, 0); glow.addColorStop(0, '#ffffff00'); glow.addColorStop(tail / Math.PI / 2, '#ffffff24'); glow.addColorStop(Math.min(1, tail / Math.PI / 2 + .0001), '#ffffff00');
      g.fillStyle = glow; g.beginPath(); g.arc(0, 0, rim - 10, 0, 7); g.arc(0, 0, hole, 7, 0, true); g.fill('evenodd');
    }
    for (const { r, hue, name, id, main, end, beads: coins } of rings) {
      const faded = chosen && chosen.id !== id;
      g.globalAlpha = 1; g.lineWidth = 1; g.strokeStyle = ink('--line'); arc(r, 0, turn(limit)); g.stroke();
      g.globalAlpha = faded ? .08 : .3; g.lineWidth = wide; g.strokeStyle = hue; arc(r, 0, turn(rest ? end : Math.min(t, end))); g.stroke(); // every level, dim
      const bright = Math.max(.001, turn(rest ? main : Math.min(t, main))), fade = g.createConicGradient(-Math.PI / 2, 0, 0); fade.addColorStop(0, `${hue}30`); fade.addColorStop(Math.min(.999, bright / Math.PI / 2), hue);
      g.globalAlpha = faded ? .12 : .8; g.strokeStyle = fade; arc(r, 0, bright); g.stroke(); // up to the featured level
      for (const b of [...coins].sort((p, q) => p.star - q.star)) { // featured coins on top
        if (!rest && t < b.stop) continue;
        const here = b.s.id === card, since = (t - b.stop) / lap * 14, pop = rest || since >= 1 ? 1 : 1 + Math.sin(since * Math.PI) * .7, size = b.size * pop * (here ? 1.25 : 1); // coins land with a small bounce
        g.globalAlpha = faded ? .25 : 1; g.fillStyle = here ? '#fff' : hue; g.beginPath(); g.arc(...b.at, size, 0, 7); g.fill();
        g.lineWidth = b.star || here ? 1.5 : 1; g.strokeStyle = b.star || here ? '#fff' : ink('--face'); g.beginPath(); g.arc(...b.at, size + (b.star || here ? 1.5 : .5), 0, 7); g.stroke();
      }
      name?.setAttribute('opacity', faded || (!rest && !coins.some((b) => t >= b.stop)) ? .3 : 1);
    }
    g.globalAlpha = 1; { // the hand, with a knob to grab
      const a = at(hole, t), b = at(rim - 10, t), k = at(rim, t); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.shadowColor = '#fff'; g.shadowBlur = (rest ? 0 : 10) * scale; g.globalAlpha = rest ? .45 : 1; g.beginPath(); g.moveTo(...a); g.lineTo(...b); g.stroke(); g.shadowBlur = 0;
      g.globalAlpha = 1; g.fillStyle = '#fff'; g.beginPath(); g.arc(...k, small ? 8 : 9, 0, 7); g.fill();
    }
    for (const { b, text, w, h, x, y } of tags) if (rest || t >= b.stop) {
      const here = b.s.id === card; g.globalAlpha = chosen && chosen.id !== b.model ? .25 : 1;
      g.shadowColor = '#000000b0'; g.shadowBlur = 5 * scale; g.fillStyle = here ? '#fff' : b.hue; g.beginPath(); g.roundRect(x - w / 2, y - h / 2, w, h, h / 2); g.fill(); g.shadowBlur = 0;
      g.fillStyle = '#101012'; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, x, y + type * .06);
    }
    g.globalAlpha = 1;
    for (const [tr, time] of listed) tr.classList.toggle('late', !rest && time > t); // slower than the hand, so greyed out
    const s = chosen && by.get(level ?? chosen.beads.find((b) => b.star).s.id), done = rest ? beads.length : beads.filter((b) => t >= b.stop).length;
    $('read-top').textContent = s ? brief(title(s)) : rest ? `${runs.length} models` : `${done} of ${beads.length} levels`;
    $('read-big').textContent = small ? `${Math.round(t)} min` : s ? span(s.time, s) : rest ? String(beads.length) : one(t); $('read-unit').textContent = s || !rest ? 'minutes' : 'reasoning levels';
    $('read-more').textContent = s ? `Scores ${one(s[MAIN].score)} for ${money(s[MAIN].cost)}` : '';
    canvas.setAttribute('aria-valuenow', Math.round(t)); canvas.setAttribute('aria-valuetext', `${Math.round(t)} minutes, ${done} of ${beads.length} levels finished`);
  };
  canvas.setAttribute('aria-valuemax', limit);
  // Drag anywhere to move the hand; the panel follows the last coin it passed. A tap picks the nearest coin, so a thumb doesn't have to hit one exactly.
  const move = (to) => { play(false); now = Math.max(0, Math.min(limit, to)); const last = beads.filter((b) => b.stop <= now).sort((a, b) => b.stop - a.stop)[0]; if (last && now < limit) show(last.s.id); paint(); };
  const place = (e) => { const b = box.getBoundingClientRect(); return [e.clientX - b.left - C, e.clientY - b.top - C]; };
  const pick = ([x, y]) => { const price = tags.find((t) => Math.abs(t.x - x) < t.w / 2 && Math.abs(t.y - y) < t.h / 2); if (price) return price.b; const gap = (b) => Math.hypot(b.at[0] - x, b.at[1] - y), near = beads.reduce((p, q) => (gap(q) < gap(p) ? q : p)); return Math.hypot(x, y) < hole || gap(near) > 44 ? null : near; };
  let start = null, dragged = false, wait = 0, aim, spot = null; const calm = () => { clearTimeout(wait); aim = undefined; };
  box.onpointerdown = (e) => { if (e.button || e.target.closest('button')) return; calm(); start = [e.clientX, e.clientY]; dragged = false; box.setPointerCapture(e.pointerId); };
  box.onpointermove = (e) => {
    const [x, y] = place(e);
    if (!start) { if (e.pointerType !== 'mouse') return; const near = pick([x, y]), still = !spot || (spot[0] === e.screenX && spot[1] === e.screenY); spot = [e.screenX, e.screenY]; light(near?.model ?? null, near?.s.id);
      if (!still && near?.s.id !== aim) { clearTimeout(wait); aim = near?.s.id; if (near) wait = setTimeout(show, 300, aim); } return; } // the panel changes only when the mouse settles on a dot, not when it passes over or the page scrolls under it
    const first = !dragged; if (first && Math.hypot(e.clientX - start[0], e.clientY - start[1]) < 7) return;
    if (first) { dragged = true; light(null); box.classList.add('drag'); }
    if (Math.hypot(x, y) < 12) return; // too close to the centre to have a direction
    const to = ((Math.atan2(x, -y) / Math.PI / 2 + 1) % 1) * lap;
    move(to > limit || (!first && Math.abs(to - now) > lap / 2) ? (first || now > limit / 2 ? limit : 0) : to); // the hand stops at each end instead of jumping across the top
  };
  box.onpointerup = (e) => { if (start && !dragged) { const near = pick(place(e)); if (near) show(near.s.id); } start = null; box.classList.remove('drag'); };
  box.onpointercancel = () => { start = null; box.classList.remove('drag'); };
  box.onpointerleave = (e) => { if (e.pointerType === 'mouse' && !start) { calm(); spot = null; light(null); } };
  canvas.onkeydown = (e) => { const to = { ArrowRight: now + 1, ArrowUp: now + 1, ArrowLeft: now - 1, ArrowDown: now - 1, Home: 0, End: limit }[e.key]; if (to !== undefined) { e.preventDefault(); move(to); } };
  paint();
}
// The panel under the dial: one model at one level, with large buttons to change either.
function show(id) {
  if (card === id) return; card = id; const s = by.get(id), run = runs.find((r) => r.id === s.model), i = runs.indexOf(run);
  const go = show, step = (n) => () => { const to = runs[(i + n + runs.length) % runs.length]; go(to.levels.find((l) => to.featured.includes(l.id)).id); };
  $('card').hidden = false; $('card-name').replaceChildren(dot(model.get(s.model).maker), model.get(s.model).name); $('prev').onclick = step(-1); $('next').onclick = step(1);
  $('card-levels').replaceChildren(...run.levels.map((l) => { const b = el('button', LEVELS[l.level]); b.type = 'button'; b.setAttribute('aria-pressed', l.id === id); b.onclick = () => { go(l.id); $('card-levels').querySelector('[aria-pressed=true]').focus({ preventScroll: true }); }; return b; }));
  $('card-score').textContent = one(s[MAIN].score); $('card-cost').textContent = money(s[MAIN].cost); $('card-time').replaceChildren(span(s.time, s), el('small', ' min'));
  const { frontier, cursor } = s[MAIN].parts;
  $('card-from').textContent = frontier === undefined || cursor === undefined ? `Tested by ${PAIR[cursor === undefined ? 'frontier' : 'cursor']} only` : `Average of FrontierCode ${one(frontier)} and CursorBench ${one(cursor)} (adjusted)`; paint();
}
function play(on, ms = 9000) { // from where the hand is, or from the top if it has finished
  cancelAnimationFrame(frame); $('play').classList.toggle('on', on); $('play').setAttribute('aria-label', on ? 'Pause' : 'Play'); if (!on) return;
  if (now >= limit) now = 0; let last;
  const tick = (time) => { now = Math.min(limit, now + (time - (last ?? time)) / ms * limit); last = time; paint(); if (now < limit) frame = requestAnimationFrame(tick); else play(false); };
  frame = requestAnimationFrame(tick);
}

// Each chart sets two of these against each other, with the better end of both at the top right. Cost and time use log scales.
const AXES = {
  score: { name: 'score', better: 1, ticks: [10, 20, 30, 40, 50, 60, 70, 80, 90], show: String },
  cost: { name: 'cost per task', better: -1, ticks: [.01, .1, 1, 10, 100], more: [.02, .05, .2, .5, 2, 5, 20, 50], show: (v) => `$${v}` },
  time: { name: 'time per task', better: -1, ticks: [1, 10, 100], more: [2, 5, 20, 50, 200], show: (v) => `${v} min` },
};
function map(box) {
  const W = box.clientWidth, H = box.clientHeight, L = 42, B = 28, keys = [box.dataset.x, box.dataset.y], all = data.settings.filter((s) => s[MAIN]).map((s) => ({ ...s, ...s[MAIN] })).filter((s) => keys.every((k) => s[k] !== null)); box.replaceChildren();
  const root = svg(box, 'svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Models by ${keys.map((k) => AXES[k].name).join(' and ')}, with one line per model joining its reasoning levels. The table below lists every value.` });
  const place = keys.map((k) => { // 0 at the worse end, 1 at the better
    const values = all.map((s) => s[k]), low = Math.min(...values), high = Math.max(...values), f = k === 'score' ? (v) => v : Math.log, [from, to] = k === 'score' ? [low - 3, high + 4] : [f(low / 1.3), f(high * 1.3)];
    return (v) => { const p = (f(v) - from) / (to - from); return AXES[k].better > 0 ? p : 1 - p; };
  });
  const X = (v) => L + 8 + place[0](v) * (W - L - 20), Y = (v) => H - B - place[1](v) * (H - B - 10), x = (s) => X(s[keys[0]]), y = (s) => Y(s[keys[1]]);
  const ticks = (i, all) => { const { ticks, more = [] } = AXES[keys[i]]; return [...ticks, ...(all ? more : [])].filter((v) => place[i](v) > 0 && place[i](v) < 1); };
  for (const v of ticks(1, true)) { svg(root, 'line', { class: 'rule', x1: L, x2: W, y1: Y(v), y2: Y(v) }); svg(root, 'text', { class: 'ytick', x: L - 6, y: Y(v) + 4, 'text-anchor': 'end' }, AXES[keys[1]].show(v)); }
  for (const v of ticks(0, W >= 460)) { svg(root, 'line', { class: 'rule', x1: X(v), x2: X(v), y1: 8, y2: H - B }); svg(root, 'text', { class: 'xtick', x: Math.min(X(v), W - 20), y: H - 8, 'text-anchor': 'middle' }, AXES[keys[0]].show(v)); }
  const ahead = (o, s) => { const gaps = keys.map((k) => (o[k] - s[k]) * AXES[k].better); return Math.min(...gaps) >= 0 && Math.max(...gaps) > 0; };
  const beaters = new Map(all.map((s) => [s.id, keys.includes('time') ? all.filter((o) => ahead(o, s)).sort((a, b) => b.score - a.score).map((o) => o.id) : s.beatenBy])); // score and cost use the list that also counts models not shown here
  const size = (s) => (picked.has(s.id) ? 7 : 4);
  const groups = data.models.filter((m) => all.some((s) => s.model === m.id)).map((m) => {
    const mine = all.filter((s) => s.model === m.id), g = svg(root, 'g', { 'data-model': m.id });
    const line = svg(g, 'polyline', { points: mine.map((s) => `${x(s)},${y(s)}`).join(' ') }); line.style.stroke = colour(m.maker);
    for (const s of [...mine].sort((a, b) => size(b) - size(a))) { // small dots go over big ones, and a thin gap keeps overlapping dots apart
      if (all.some((o) => o !== s && Math.hypot(x(o) - x(s), y(o) - y(s)) < size(o) + size(s) + 3)) svg(g, 'ellipse', { class: 'gap', cx: x(s), cy: y(s), rx: size(s) + 2.2, ry: size(s) + 2.2 });
      const c = svg(g, 'circle', { cx: x(s), cy: y(s), r: size(s) }); c.style.stroke = colour(m.maker); c.style.fill = beaters.get(s.id).length ? 'var(--bg)' : colour(m.maker);
    }
    return { m, mine, g };
  });
  const taken = all.map((s) => [x(s) - 6, y(s) - 6, x(s) + 6, y(s) + 6]);
  const spare = [];
  for (const { m, mine, g } of [...groups].sort((a, b) => b.mine.some((s) => picked.has(s.id)) - a.mine.some((s) => picked.has(s.id)))) { // names go where they fit; the rest appear on hover
    const text = svg(g, 'text', { class: 'label' }, m.name), w = text.getComputedTextLength();
    const spot = [...mine].reverse().flatMap((s) => { const [cx, cy] = [x(s), y(s)]; return [[cx - 11 - w, cy + 4], [cx - w / 2, cy - 12], [cx + 11, cy + 4], [cx - w / 2, cy + 21]]; }).find(([a, b]) => a >= L && a + w <= W && b > 12 && b < H - B && !taken.some(([p, q, r, t]) => a < r && a + w > p && b - 11 < t && b + 3 > q));
    if (!spot) { text.remove(); spare.push(m.name); continue; }
    text.setAttribute('x', spot[0]); text.setAttribute('y', spot[1]); taken.push([spot[0], spot[1] - 11, spot[0] + w, spot[1] + 3]);
  }
  const tip = el('div', undefined, 'tip'); tip.hidden = true; box.append(tip);
  const show = (e) => {
    const b = box.getBoundingClientRect(), far = (s) => Math.hypot(x(s) - e.clientX + b.left, y(s) - e.clientY + b.top), s = all.reduce((p, q) => (far(q) < far(p) ? q : p));
    tip.hidden = far(s) > 24; light(tip.hidden ? null : s.model); if (tip.hidden) return;
    const better = beaters.get(s.id), winner = by.get(better.find((id) => by.has(id)));
    tip.replaceChildren(el('b', title(s)), el('span', `Score ${one(s.score)}, ${money(s.cost)}${s.time === null ? '' : `, ${span(s.time, s)} min`}`), ...[['FrontierCode', s.frontier?.score], ['CursorBench', s.cursor?.score], ['GameBench 2', s.game?.score], ['ARC-AGI-2', s.arc]].filter(([, v]) => v != null).map(([k, v]) => el('span', `${k}: ${one(v)}`)), el('span', winner ? `Beaten by ${title(winner)}` : better.length ? 'Beaten by a model not shown' : 'Nothing beats it here'));
    const w = tip.offsetWidth, px = x(s) + 14; tip.style.transform = `translate(${Math.max(0, px + w > W ? px - w - 28 : px)}px,${Math.min(H - tip.offsetHeight, y(s) + 14)}px)`;
  };
  box.onpointermove = show; box.onclick = show; box.onpointerleave = () => { tip.hidden = true; light(null); };
}

try {
  const response = await fetch('data.json'); if (!response.ok) throw new Error(String(response.status));
  data = await response.json(); model = new Map(data.models.map((m) => [m.id, m])); by = new Map(data.settings.map((s) => [s.id, s])); picked = new Set(data.tiers.flatMap((t) => t.ids));
  runs = data.dial.map((d) => ({ id: d.model, featured: d.featured, levels: data.settings.filter((s) => s.model === d.model && s.time !== null && s[MAIN]) }));
  const reach = (r) => Math.max(...r.levels.filter((s) => r.featured.includes(s.id)).map((s) => s.time)); runs.sort((a, z) => reach(a) - reach(z)); // quickest outside, where close finishes have room
  limit = data.limit ?? 35; lap = limit + 10; now = limit; // the names sit in the ten minutes left over
  words(); grid();
  if (runs.length) show((runs.flatMap((r) => r.levels).find((s) => s.id === data.tiers.find((t) => t.key === 'work').ids[0]) ?? runs[0].levels[0]).id);
  const watch = (box, draw) => { let width = 0; new ResizeObserver(() => { const w = box.clientWidth; if (w > 99 && w !== width) { const first = !width; width = w; draw(first); } }).observe(box); };
  for (const box of document.querySelectorAll('.map')) watch(box, () => map(box));
  if (runs.length) watch($('dial'), (first) => { dial(); if (first) { $('play').onclick = () => play(!$('play').classList.contains('on')); if (!matchMedia('(prefers-reduced-motion: reduce)').matches) play(true, 5000); } });
  else $('dial').parentElement.hidden = true;
} catch (error) { console.error(error); $('lede').textContent = 'Today’s numbers didn’t load. Refresh the page to try again.'; }
