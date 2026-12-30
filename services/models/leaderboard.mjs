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
export const DIAL = 10; // models on the dial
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

// The models worth a ring on the dial: the two top scorers, the two quickest that score at least half the top, then the best value
// (score and log cost weighed equally). Each features today's picks, or else its best-value level.
export function curate(settings, picked, size = DIAL) {
  const timed = settings.filter((s) => s.frontier && s.time !== null), models = Map.groupBy(timed, (s) => s.model); if (!timed.length) return [];
  const scale = (value) => { const all = timed.map(value), low = Math.min(...all), span = Math.max(...all) - low || 1; return (s) => (value(s) - low) / span; };
  const score = scale((s) => s.frontier.score), cost = scale((s) => -Math.log(s.frontier.cost)), worth = (s) => score(s) + cost(s), half = Math.max(...timed.map((s) => s.frontier.score)) / 2;
  const rank = (value) => [...models].map(([model, levels]) => [model, Math.max(...levels.map(value))]).filter(([, v]) => v > -Infinity).sort((a, b) => b[1] - a[1]).map(([model]) => model);
  const value = rank(worth), chosen = new Set([...rank((s) => s.frontier.score).slice(0, 2), ...rank((s) => (s.frontier.score >= half ? -s.time : -Infinity)).slice(0, 2), ...value]);
  const kept = new Set([...chosen].slice(0, size));
  return value.filter((model) => kept.has(model)).map((model) => {
    const levels = models.get(model), today = levels.filter((s) => picked.includes(s.id));
    return { model, featured: (today.length ? today : [levels.reduce((a, b) => (worth(b) > worth(a) ? b : a))]).map((s) => s.id) };
  });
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

  const models = new Map(), all = new Map();
  for (const bench of Object.keys(BENCHMARKS)) for (const { name, maker, level, score, cost, tokens } of sources[bench]) {
    const model = plain(name), id = `${model}_${level}`, by = maker ?? about.get(model)?.maker, date = about.get(model)?.date;
    // GameBench lists hundreds of models, so on its own it only counts for ones with a known recent date.
    if (!by || (date ? now - date > RECENT : bench === 'game' && !models.has(model))) continue;
    if (!models.has(model)) models.set(model, { id: model, name, maker: by });
    const third = live.get(id);
    if (!all.has(id)) all.set(id, { id, model, level, frontier: null, cursor: null, game: null, arc: second.has(id) ? mean(second.get(id)) : null, live: third?.score ?? null, minutes: third?.minutes ?? null });
    all.get(id)[bench] ??= { score, cost, tokens };
  }
  const newest = new Map();
  for (const m of models.values()) { const f = family(m.name); if (!newest.has(f) || newer(m.name, newest.get(f).name)) newest.set(f, m); }
  const current = [...newest.values()], shown = new Set(current.map((m) => m.id)), settings = [...all.values()].filter((s) => shown.has(s.model));

  const benchmarks = Object.entries(BENCHMARKS).map(([bench, name]) => {
    const tested = settings.filter((s) => s[bench]).map((s) => ({ id: s.id, model: s.model, arc: s.arc, ...s[bench] })), per = Map.groupBy(tested, (s) => s.model);
    const makers = new Set(current.filter((m) => per.has(m.id)).map((m) => m.maker));
    if (tested.length < 15 || ALWAYS.filter((m) => makers.has(m)).length < 3 || [...per.values()].filter((l) => l.length > 2).length < per.size / 2) throw new Error(`${name} has too few usable results (${tested.length}).`);
    const { contenders, picks } = choose(tested);
    for (const s of tested) Object.assign(all.get(s.id)[bench], { score: round(s.score, 1), cost: round(s.cost, 4), beatenBy: tested.filter((o) => beats(o, s)).sort((a, b) => b.score - a.score).map((o) => o.id), contender: contenders.has(s.id) });
    return { key: bench, name, picks, per };
  });
  const kept = current.filter((m) => ALWAYS.includes(m.maker) || settings.some((s) => s.model === m.id && benchmarks.some((b) => s[b.key]?.contender)));
  const peak = (m, bench) => Math.max(...settings.filter((s) => s.model === m.id).map((s) => s[bench]?.score ?? -1));
  kept.sort((a, b) => peak(b, 'frontier') - peak(a, 'frontier') || peak(b, 'game') - peak(a, 'game'));
  // LiveBench times one level per model; a model's time per token barely changes between levels, so tokens scale it to the others.
  for (const s of settings) {
    const timed = settings.find((o) => o.model === s.model && o.minutes !== null && o.frontier?.tokens);
    s.time = s.minutes ?? (timed && s.frontier?.tokens ? timed.minutes * s.frontier.tokens / timed.frontier.tokens : null);
  }
  const without = (has) => kept.filter((m) => !has(m)).map((m) => m.name).sort();
  return {
    checkedAt: now.toISOString(), release: release.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), within: WITHIN, models: kept,
    benchmarks: benchmarks.map(({ per, ...b }) => ({ ...b, missing: without((m) => per.has(m.id)) })),
    untested: without((m) => settings.some((s) => s.model === m.id && s.arc !== null)),
    dial: curate(settings.filter((s) => kept.some((m) => m.id === s.model)), benchmarks[0].picks.map((p) => p.id)),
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
