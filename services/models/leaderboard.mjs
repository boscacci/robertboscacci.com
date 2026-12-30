// Combines per-level benchmark results from Epoch AI's hub and LiveBench, and works out the picks.
import { inflateRawSync } from 'node:zlib';

export const EPOCH = 'https://epoch.ai/data/benchmark_data.zip';
export const LIVEBENCH = 'https://livebench.ai';
export const LEVELS = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'];
export const ALWAYS = ['Anthropic', 'Google', 'OpenAI', 'xAI'];
export const WITHIN = 10; // a contender is within this many points of the top on both benchmarks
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
const plain = (id) => id.replaceAll('.', '-'); // the sites write 5.6 and 5-6 for the same model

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

export const beats = (a, b) => a.score >= b.score && a.cost <= b.cost && (a.score > b.score || a.cost < b.cost);

export function choose(settings) {
  const highest = (key) => Math.max(...settings.map((s) => s[key] ?? -Infinity));
  const near = (key) => { const floor = highest(key) - WITHIN - 1e-6; return (s) => s[key] !== null && s[key] >= floor; };
  const pool = settings.filter(near('score')).filter(near('arc'));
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

export function build({ cursor, arc, names }, live, release, now) {
  const about = new Map(table(names, 'model_version', 'display_name', 'organization').map((r) => [r.model_version, r]));
  const label = (r) => r.display_name.replace(/ \([^)]*\)$/, ''), second = new Map();
  for (const r of table(arc, 'Model version', 'Score')) if (number(r.Score) !== null) second.set(r['Model version'], [...(second.get(r['Model version']) ?? []), number(r.Score) * 100]);
  const all = new Map(), models = new Map();
  for (const r of table(cursor, 'Model version', 'Score', 'Cost per task', 'Tokens per task')) {
    const id = r['Model version'], parts = split(id), info = about.get(id), [score, cost] = [number(r.Score), number(r['Cost per task'])];
    if (!parts || !info || score === null || !(cost > 0)) continue;
    const third = live.get(`${plain(parts.model)}_${parts.level}`);
    all.set(id, { id, ...parts, score: score * 100, cost, tokens: number(r['Tokens per task']), arc: second.has(id) ? mean(second.get(id)) : null, live: third?.score ?? null, minutes: third?.minutes ?? null });
    models.set(parts.model, { id: parts.model, name: label(info), maker: MAKERS[info.organization] ?? info.organization });
  }
  const settings = [...all.values()];
  if (settings.length < 15) throw new Error(`Only ${settings.length} usable settings.`);
  const { contenders, picks } = choose(settings);
  const kept = [...models.values()].filter((m) => ALWAYS.includes(m.maker) || settings.some((s) => s.model === m.id && contenders.has(s.id)));
  if (ALWAYS.filter((maker) => kept.some((m) => m.maker === maker)).length < 3) throw new Error('Most tracked makers are missing.');
  if (kept.filter((m) => settings.filter((s) => s.model === m.id).length > 2).length < kept.length / 2) throw new Error('Most models are missing reasoning levels.');
  const peak = (m) => Math.max(...settings.filter((s) => s.model === m.id).map((s) => s.score));
  // tracked makers' models that LiveBench has tested but the per-level data does not cover yet
  const covered = new Set([...models.keys()].map(plain));
  const missing = [...new Set([...about].filter(([id, r]) => live.has(plain(id)) && !covered.has(plain(split(id)?.model ?? id)) && ALWAYS.includes(MAKERS[r.organization] ?? r.organization)).map(([, r]) => label(r)))].sort();
  return {
    checkedAt: now.toISOString(), release: release.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), within: WITHIN, picks, missing,
    models: kept.sort((a, b) => peak(b) - peak(a)),
    settings: settings.filter((s) => kept.some((m) => m.id === s.model)).sort((a, b) => a.model.localeCompare(b.model) || LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level))
      .map((s) => ({ ...s, score: round(s.score, 1), arc: round(s.arc, 1), live: round(s.live, 1), minutes: round(s.minutes, 1),
        beatenBy: settings.filter((o) => beats(o, s)).sort((a, b) => b.score - a.score).map((o) => o.id), contender: contenders.has(s.id) })),
  };
}

export async function collect(fetcher = fetch, now = new Date()) {
  const get = async (url) => {
    const response = await fetcher(url, { headers: { 'user-agent': 'models.robertboscacci.com daily updater' }, signal: AbortSignal.timeout(30000) });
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
  const [archive, live] = await Promise.all([get(EPOCH).then((r) => r.arrayBuffer()), readLive()]);
  const found = unzip(Buffer.from(archive), Object.values(FILES));
  return build(Object.fromEntries(Object.entries(FILES).map(([key, path]) => [key, found[path]])), live.results, live.release, now);
}
