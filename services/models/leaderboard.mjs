// Combines per-level benchmark results from several sites and works out the picks.
import { inflateRawSync } from 'node:zlib';

export const EPOCH = 'https://epoch.ai/data/benchmark_data.zip';
export const LIVEBENCH = 'https://livebench.ai';
export const FRONTIER = 'https://cognition.com/frontiercode';
export const GAMEBENCH = 'https://huggingface.co/datasets/DuelLab/gamebench-2-results/resolve/main/leaderboard/reasoning-variants.json';
export const LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const ALWAYS = ['Anthropic', 'Google', 'OpenAI', 'xAI'];
export const WITHIN = 10; // a contender is within this many points of the top, on ARC-AGI-2 too where tested
const BENCHMARKS = { frontier: 'FrontierCode', cursor: 'CursorBench', game: 'GameBench 2' };
const AVERAGED = ['frontier', 'cursor']; // the coding-agent benchmarks behind the main score and cost
export const DIAL = 10; // models on the dial
export const LIMIT = 35; // minutes; slower levels are left off the dial
const RECENT = 180 * 86400e3; // older models are left out
const FILES = { cursor: 'cursorbench_external.csv', arc: 'arc_agi_2_external.csv', names: 'model_metadata.csv' };
const SUITES = ['design', 'research', 'browser', 'coding', 'long_agentic']; // LiveBench averages time over these
const MAKERS = { 'Google DeepMind': 'Google', 'Meta AI': 'Meta' };

export function unzip(buffer, wanted) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  if (end < 0) throw new Error('Not a zip file.');
  const found = {};
  for (let i = 0, at = buffer.readUInt32LE(end + 16); i < buffer.readUInt16LE(end + 10); i++) {
    const [method, size, name, extra, comment, start] = [buffer.readUInt16LE(at + 10), buffer.readUInt32LE(at + 20), buffer.readUInt16LE(at + 28), buffer.readUInt16LE(at + 30), buffer.readUInt16LE(at + 32), buffer.readUInt32LE(at + 42)];
    const path = buffer.toString('utf8', at + 46, at + 46 + name);
    if (wanted.includes(path)) {
      const from = start + 30 + buffer.readUInt16LE(start + 26) + buffer.readUInt16LE(start + 28), body = buffer.subarray(from, from + size);
      found[path] = (method ? inflateRawSync(body, { maxOutputLength: 20e6 }) : body).toString('utf8');
    }
    at += 46 + name + extra + comment;
  }
  for (const path of wanted) if (!(path in found)) throw new Error(`${path} is missing from the download.`);
  return found;
}
export function parseCsv(text) {
  const rows = [[]]; let cell = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c !== '"') cell += c; else if (text[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === ',') { rows.at(-1).push(cell); cell = ''; }
    else if (c === '\n') { rows.at(-1).push(cell); cell = ''; rows.push([]); }
    else if (c !== '\r') cell += c;
  }
  if (cell || rows.at(-1).length) rows.at(-1).push(cell); else rows.pop();
  const [head, ...body] = rows;
  return body.map((cells) => {
    if (cells.length !== head.length) throw new Error(`Malformed row: ${cells[0]}`);
    return Object.fromEntries(head.map((key, i) => [key, cells[i]]));
  });
}
const table = (text, ...columns) => {
  const rows = parseCsv(text);
  for (const c of columns) if (!rows.length || !(c in rows[0])) throw new Error(`Column ${c} is missing.`);
  return rows;
};
const number = (value) => (value === undefined || value.trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
const round = (v, n) => (v === null ? null : Number(v.toFixed(n)));
const split = (id) => { const at = id.lastIndexOf('_'), level = id.slice(at + 1); return LEVELS.includes(level) ? { model: id.slice(0, at), level } : null; };
const plain = (id) => id.toLowerCase().replace(/[. ]/g, '-'); // the sites write "Opus 5.6", "opus-5.6" and "opus-5-6" for the same model
const makerOf = (name) => ({ claude: 'Anthropic', gemini: 'Google', gpt: 'OpenAI', grok: 'xAI' })[name.match(/^[a-z]+/i)?.[0].toLowerCase()] ?? null;
const VERSION = /\bv?\d+(\.\d+)*\b/gi, family = (name) => name.replace(VERSION, '').replace(/[\s-]+/g, ' ').trim();
const newer = (a, b) => { // compares "6.10" and "6.2" part by part
  const [x, y] = [a, b].map((n) => (n.match(VERSION) ?? []).flatMap((v) => v.match(/\d+/g).map(Number)));
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) > (y[i] ?? 0);
  return false;
};

export function latestRelease(bundle) {
  const dates = [...bundle.matchAll(/\[("20\d{6}"(?:,"20\d{6}")*)\]/g)].flatMap((m) => m[1].match(/\d{8}/g));
  if (!dates.length) throw new Error('No LiveBench release found.');
  return dates.sort().at(-1);
}
// LiveBench tests each model at one level: its overall score and minutes per task, keyed by model and level.
export function liveBench({ table: scores, categories, time, bundle }) {
  const { _overall_weights: weights = {}, ...groups } = categories;
  const times = new Map(table(time, 'model', ...SUITES).map((r) => [r.model, r])), results = new Map();
  for (const row of table(scores, 'model')) {
    const at = bundle.indexOf(`"${row.model}":{displayName:`), level = at < 0 ? null : bundle.slice(at, at + 600).split('}')[0].match(/[{,]effort:"([^"]*)"/)?.[1];
    const seconds = SUITES.map((s) => number(times.get(row.model)?.[s]));
    const parts = Object.entries(groups).flatMap(([group, columns]) => {
      const values = columns.map((k) => number(row[k])).filter((v) => v !== null);
      return values.length ? [[mean(values), weights[group] ?? 1]] : [];
    });
    if (!level || !parts.length || seconds.includes(null)) continue;
    results.set(`${plain(row.model)}_${level}`, { score: parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0), minutes: mean(seconds) / 60 });
  }
  if (!results.size) throw new Error('No usable LiveBench results.');
  return results;
}

// The JSON object starting at `at`, found by matching braces outside strings.
function objectAt(text, at) {
  for (let i = at, depth = 0, quoted = false; i < text.length; i++) {
    const c = text[i];
    if (quoted) { if (c === '\\') i++; else if (c === '"') quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return JSON.parse(text.slice(at, i + 1));
  }
  return {};
}
// FrontierCode's page embeds its whole table, every model at every level, in the scripts that build it.
export function frontierCode(html) {
  const text = [...html.matchAll(/self\.__next_f\.push\(\[1,(".*?")\]\)<\/script>/gs)].map((m) => JSON.parse(m[1])).join(''), results = [];
  for (const { index } of text.matchAll(/"data":\{/g)) {
    for (const [name, byLevel] of Object.entries(objectAt(text, index + 7))) for (const [level, { main } = {}] of Object.entries(byLevel ?? {})) {
      if (LEVELS.includes(level) && Number.isFinite(main?.new_score) && main.cost > 0) results.push({ name, level, maker: makerOf(name), score: main.new_score * 100, cost: main.cost, tokens: main.tokens ?? null });
    }
    if (results.length) return results;
  }
  throw new Error('No FrontierCode results found.');
}
export function gameBench(text) {
  const results = JSON.parse(text).rows.flatMap((r) => {
    const level = r.evaluated_setting_identity?.effective_request_value, cost = r.codegen_cost_usd?.mean;
    return r.ranking_status === 'ranked' && LEVELS.includes(level) && Number.isFinite(r.score) && cost > 0 ? [{ name: r.model_display_name, level, maker: makerOf(r.model_display_name) ?? r.provider, score: r.score, cost, tokens: null }] : [];
  });
  if (!results.length) throw new Error('No GameBench 2 results found.');
  return results;
}

export const beats = (a, b) => a.score >= b.score && a.cost <= b.cost && (a.score > b.score || a.cost < b.cost);

export function choose(settings) {
  const highest = (key) => Math.max(...settings.map((s) => s[key] ?? -Infinity));
  const near = (key) => { const floor = highest(key) - WITHIN - 1e-6; return (s) => s[key] >= floor; }, held = near('arc');
  const pool = settings.filter(near('score')).filter((s) => s.arc === null || held(s));
  if (!pool.length) throw new Error('No setting holds up on both benchmarks.');
  const best = (list, value) => list.reduce((a, b) => (value(b) > value(a) || (value(b) === value(a) && b.score > a.score) ? b : a));
  const fair = pool.filter((s) => !pool.some((o) => beats(o, s))); // beaten settings must not stretch the scales
  const place = (value) => { const all = fair.map(value), low = Math.min(...all), span = Math.max(...all) - low; return (s) => (span ? (value(s) - low) / span : 1); };
  const score = place((s) => s.score), cost = place((s) => -Math.log(s.cost)), top = best(pool, (s) => s.score);
  const half = pool.filter((s) => s.cost <= top.cost / 2), picks = new Map();
  for (const [role, s] of [
    ['Best balance', best(fair, (s) => score(s) + cost(s))],
    ['Cheapest', best(pool, (s) => -s.cost)],
    ...(half.length ? [['Best for half the top scorer’s cost', best(half, (s) => s.score)]] : []),
    ['Top score', top],
  ]) picks.set(s.id, [...(picks.get(s.id) ?? []), role]);
  return { contenders: new Set(pool.map((s) => s.id)), picks: [...picks].map(([id, roles]) => ({ id, roles })) };
}

// Three groups to show off, each with the best setting from up to three makers. Every cut-off is relative, so they keep up as models change.
const middle = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
export function showcase(settings, makers, size = DIAL) {
  const tested = settings.filter((s) => s.average).map((s) => ({ ...s, ...s.average })), top = Math.max(...tested.map((s) => s.score));
  const pool = tested.filter((s) => s.score >= top / 3), timed = pool.filter((s) => s.time !== null); // anything weaker isn't worth showing at any price
  const cost = middle(pool.map((s) => s.cost)), time = middle(timed.map((s) => s.time));
  const scale = (value) => { const all = pool.map(value), low = Math.min(...all), span = Math.max(...all) - low || 1; return (s) => (value(s) - low) / span; };
  const smart = scale((s) => s.score), cheap = scale((s) => -Math.log(s.cost)), worth = (s) => smart(s) + cheap(s), used = new Set();
  const tiers = [
    ['plan', (s) => s.score >= top * .6, (s) => s.score], // the highest score at any price
    ['work', (s) => s.score >= top * .6 && s.cost <= cost, worth], // the best value among strong settings that cost no more than most
    ['quick', (s) => s.cost <= cost / 5 && s.time !== null && !s.rough && s.time <= time, (s) => -Math.log(s.cost * s.time), .2], // the least cost and time, in a far cheaper class with a lower bar for score
  ].map(([key, fits, value, least]) => {
    const best = new Map();
    const ranked = (least ? tested.filter((s) => s.score >= top * least) : pool).filter(fits).sort((a, b) => value(b) - value(a));
    for (const s of ranked) if (!used.has(s.id)) if (!best.has(makers.get(s.model))) best.set(makers.get(s.model), s.id);
    const ids = [...best.values()].slice(0, 3); for (const id of ids) used.add(id);
    const seen = new Set(ranked.filter((s) => ids.includes(s.id)).map((s) => s.model)), more = []; // the next best models from any maker, for whoever opens the group
    for (const s of ranked) if (ids.length + more.length < 5 && !seen.has(s.model)) { seen.add(s.model); more.push(s.id); }
    return { key, ids, more };
  });
  const models = [...Map.groupBy(tested.filter((s) => s.time !== null && s.time <= LIMIT && (s.score >= top / 3 || used.has(s.id))), (s) => s.model)].map(([model, levels]) => ({ model, best: levels.reduce((a, b) => (worth(b) > worth(a) ? b : a)), featured: levels.filter((s) => used.has(s.id)).map((s) => s.id) }));
  models.sort((a, b) => !!b.featured.length - !!a.featured.length || worth(b.best) - worth(a.best));
  return { tiers, dial: models.slice(0, size).map(({ model, best, featured }) => ({ model, featured: featured.length ? featured : [best.id] })) };
}

// FrontierCode and CursorBench run on different scales, so CursorBench's scores are shifted and stretched, and its costs multiplied,
// until both agree on average across the settings they share. Without that, a model only one of them has tested would look better or worse than it is.
function average(settings) {
  const both = settings.filter((s) => s.frontier && s.cursor), of = (bench, value) => both.map((s) => value(s[bench]));
  if (both.length < 10) throw new Error(`FrontierCode and CursorBench share too few settings to average (${both.length}).`);
  const spread = (list) => Math.sqrt(mean(list.map((v) => (v - mean(list)) ** 2))), [x, y] = AVERAGED.map((b) => of(b, (r) => r.score)), stretch = spread(x) / (spread(y) || 1);
  const pricier = mean(of('cursor', (r) => Math.log(r.cost))) - mean(of('frontier', (r) => Math.log(r.cost)));
  const score = { frontier: (v) => v, cursor: (v) => Math.max(0, mean(x) + (v - mean(y)) * stretch) }, cost = { frontier: Math.log, cursor: (v) => Math.log(v) - pricier };
  for (const s of settings) {
    const sources = AVERAGED.filter((b) => s[b]);
    s.average = sources.length ? { score: mean(sources.map((b) => score[b](s[b].score))), cost: Math.exp(mean(sources.map((b) => cost[b](s[b].cost)))), parts: Object.fromEntries(sources.map((b) => [b, round(score[b](s[b].score), 1)])) } : null;
  }
}
export function build({ cursor, arc, names }, { frontier, game }, live, release, now) {
  const about = new Map(), second = new Map(), key = (id) => { const p = split(id); return p && `${plain(p.model)}_${p.level}`; };
  for (const r of table(names, 'model_version', 'display_name', 'organization', 'date')) {
    const id = plain(split(r.model_version)?.model ?? r.model_version);
    if (!about.has(id)) about.set(id, { name: r.display_name.replace(/ \([^)]*\)$/, ''), maker: MAKERS[r.organization] ?? r.organization, date: Date.parse(r.date) });
  }
  for (const r of table(arc, 'Model version', 'Score')) if (key(r['Model version']) && number(r.Score) !== null) second.set(key(r['Model version']), [...(second.get(key(r['Model version'])) ?? []), number(r.Score) * 100]);
  const sources = { frontier, game, cursor: table(cursor, 'Model version', 'Score', 'Cost per task', 'Tokens per task').flatMap((r) => {
    const parts = split(r['Model version']), info = parts && about.get(plain(parts.model)), [score, cost] = [number(r.Score), number(r['Cost per task'])];
    return info && score !== null && cost > 0 ? [{ ...info, level: parts.level, score: score * 100, cost, tokens: number(r['Tokens per task']) }] : [];
  }) };

  const brands = new Map(); // family to maker, from whichever source knows it, so a new version isn't missed
  for (const { name, maker } of [...about.values(), ...Object.values(sources).flat()]) if (maker && !brands.has(family(name))) brands.set(family(name), maker);
  const models = new Map(), all = new Map();
  for (const bench of Object.keys(BENCHMARKS)) for (const { name, maker, level, score, cost, tokens } of sources[bench]) {
    const model = plain(name), id = `${model}_${level}`, by = maker ?? about.get(model)?.maker ?? brands.get(family(name)) ?? name.split(/[\s-]/)[0], date = about.get(model)?.date;
    // GameBench lists hundreds of models, so on its own it only counts for ones with a known recent date.
    if (date ? now - date > RECENT : bench === 'game' && !models.has(model)) continue;
    if (!models.has(model)) models.set(model, { id: model, name, maker: by });
    const third = live.get(id);
    if (!all.has(id)) all.set(id, { id, model, level, average: null, frontier: null, cursor: null, game: null, arc: second.has(id) ? mean(second.get(id)) : null, live: third?.score ?? null, minutes: third?.minutes ?? null });
    all.get(id)[bench] ??= { score, cost, tokens };
  }
  const newest = new Map();
  const proven = new Set([...all.values()].filter((s) => AVERAGED.some((b) => s[b])).map((s) => s.model)); // a new version waits for one of the main benchmarks before it replaces the old one
  for (const m of models.values()) { const f = family(m.name), old = newest.get(f); if (!old || (proven.has(m.id) === proven.has(old.id) ? newer(m.name, old.name) : proven.has(m.id))) newest.set(f, m); }
  const current = [...newest.values()].map((m) => ({ ...m, name: m.name.replace(/ \d{4}$/, '') })), shown = new Set(current.map((m) => m.id)), settings = [...all.values()].filter((s) => shown.has(s.model));

  average(settings);
  const benchmarks = Object.entries({ average: 'Average', ...BENCHMARKS }).map(([bench, name]) => {
    const tested = settings.filter((s) => s[bench]).map((s) => ({ id: s.id, model: s.model, arc: s.arc, ...s[bench] })), per = Map.groupBy(tested, (s) => s.model);
    const makers = new Set(current.filter((m) => per.has(m.id)).map((m) => m.maker));
    if (tested.length < 15 || ALWAYS.filter((m) => makers.has(m)).length < 3 || [...per.values()].filter((l) => l.length > 2).length < per.size / 2) throw new Error(`${name} has too few usable results (${tested.length}).`);
    const { contenders, picks } = choose(tested);
    for (const s of tested) Object.assign(all.get(s.id)[bench], { score: round(s.score, 1), cost: round(s.cost, 4), beatenBy: tested.filter((o) => beats(o, s)).sort((a, b) => b.score - a.score).map((o) => o.id), contender: contenders.has(s.id) });
    return { key: bench, name, picks, per };
  });
  // LiveBench times one level per model. Time per token barely changes between levels, so the tokens each level uses, relative
  // to the timed one, scale it to the others, averaged over both benchmarks where possible. A model LiveBench hasn't timed yet
  // gets a rough time from its maker's usual minutes per token.
  const timed = new Map(settings.filter((s) => s.minutes !== null).map((s) => [s.model, s])), usual = new Map(), maker = new Map(current.map((m) => [m.id, m.maker]));
  for (const s of timed.values()) if (s.frontier?.tokens) usual.set(maker.get(s.model), [...(usual.get(maker.get(s.model)) ?? []), s.minutes / s.frontier.tokens]);
  for (const s of settings) {
    const base = timed.get(s.model), ratios = AVERAGED.filter((b) => s[b]?.tokens && base?.[b]?.tokens).map((b) => Math.log(s[b].tokens / base[b].tokens)), rates = usual.get(maker.get(s.model));
    s.time = s.minutes ?? (ratios.length ? base.minutes * Math.exp(mean(ratios)) : !base && rates && s.frontier?.tokens ? middle(rates) * s.frontier.tokens : null); s.rough = s.time !== null && !base;
  }
  const { tiers, dial } = showcase(settings, maker), showcased = new Set([...tiers.flatMap((t) => [...t.ids, ...t.more].map((id) => all.get(id).model)), ...dial.map((d) => d.model)]);
  const kept = current.filter((m) => showcased.has(m.id) || ALWAYS.includes(m.maker) || settings.some((s) => s.model === m.id && benchmarks.some((b) => s[b.key]?.contender)));
  const peak = (m, bench) => Math.max(...settings.filter((s) => s.model === m.id).map((s) => s[bench]?.score ?? -1));
  kept.sort((a, b) => peak(b, 'average') - peak(a, 'average') || peak(b, 'game') - peak(a, 'game'));
  const without = (has) => kept.filter((m) => !has(m)).map((m) => m.name).sort();
  return {
    checkedAt: now.toISOString(), release: release.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), within: WITHIN, models: kept,
    benchmarks: benchmarks.map(({ per, ...b }) => ({ ...b, missing: without((m) => per.has(m.id)) })),
    untested: without((m) => settings.some((s) => s.model === m.id && s.arc !== null)),
    tiers, dial, limit: LIMIT,
    settings: settings.filter((s) => kept.some((m) => m.id === s.model)).sort((a, b) => a.model.localeCompare(b.model) || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
      .map((s) => ({ ...s, arc: round(s.arc, 1), live: round(s.live, 1), minutes: round(s.minutes, 1), time: round(s.time, 1) })),
  };
}

export async function collect(fetcher = fetch, now = new Date()) {
  const get = async (url) => {
    const response = await fetcher(url, { headers: { 'user-agent': 'model-leaderboard/1.0' }, signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`${url} returned ${response.status}`);
    return response;
  };
  const text = async (path) => (await get(`${LIVEBENCH}${path}`)).text();
  const readLive = async () => {
    const script = (await text('/')).match(/static\/js\/main\.[\w-]+\.js/)?.[0];
    if (!script) throw new Error('LiveBench’s page script was not found.');
    const bundle = await text(`/${script}`), release = latestRelease(bundle);
    const [scores, categories, time] = await Promise.all(['table.csv', 'categories.json', 'llm_time.csv'].map((f) => text(`/data/${release}/${f}`)));
    return { release, results: liveBench({ table: scores, categories: JSON.parse(categories), time, bundle }) };
  };
  const [archive, live, frontier, game] = await Promise.all([
    get(EPOCH).then((r) => r.arrayBuffer()), readLive(),
    get(FRONTIER).then((r) => r.text()).then(frontierCode), get(GAMEBENCH).then((r) => r.text()).then(gameBench),
  ]);
  const found = unzip(Buffer.from(archive), Object.values(FILES));
  return build(Object.fromEntries(Object.entries(FILES).map(([key, path]) => [key, found[path]])), { frontier, game }, live.results, live.release, now);
}
