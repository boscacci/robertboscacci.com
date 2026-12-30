// Reads LiveBench's published release files (CC BY 4.0) and works out the picks.
export const SOURCE = 'https://livebench.ai';
export const ALWAYS = ['Anthropic', 'Google', 'OpenAI', 'xAI'];
export const WITHIN = 10; // contenders score within this many points of the top
// LiveBench averages time per task over these five suites, so cost uses the same ones.
export const SUITES = ['design', 'research', 'browser', 'coding', 'long_agentic'];

export function parseCsv(text) {
  const [head, ...lines] = text.trim().split(/\r?\n/).map((line) => line.split(','));
  if (head[0] !== 'model') throw new Error('Unexpected CSV header.');
  return new Map(lines.map((cells) => {
    if (cells.length !== head.length) throw new Error(`Malformed row: ${cells[0]}`);
    return [cells[0], Object.fromEntries(head.map((key, i) => [key, cells[i]]))];
  }));
}
const number = (value) => (value === undefined || value.trim() === '' || !Number.isFinite(Number(value)) ? null : Number(value));
const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;

export function latestRelease(bundle) {
  const dates = [...bundle.matchAll(/\[("20\d{6}"(?:,"20\d{6}")*)\]/g)].flatMap((m) => m[1].match(/\d{8}/g));
  if (!dates.length) throw new Error('No LiveBench release found.');
  return dates.sort().at(-1);
}
export function describe(bundle, id) {
  const at = bundle.indexOf(`"${id}":{displayName:`);
  if (at < 0) return null;
  const entry = bundle.slice(at, at + 600);
  const field = (key) => entry.match(new RegExp(`[{,]${key}:"([^"]*)"`))?.[1];
  const [name, maker] = [field('displayName'), field('organization')];
  return name && maker ? { name: name.replace(/ \((?:low|medium|high|xhigh|max)\)$/, ''), maker, effort: field('effort') ?? null } : null;
}

export const beats = (a, b) => a.score >= b.score && a.cost <= b.cost && a.minutes <= b.minutes
  && (a.score > b.score || a.cost < b.cost || a.minutes < b.minutes);

export function measure({ table, categories, cost, time, bundle }) {
  const { _overall_weights: weights = {}, ...suites } = categories;
  const [scores, costs, times] = [table, cost, time].map(parseCsv);
  const models = [], skipped = [];
  for (const [id, row] of scores) {
    const about = describe(bundle, id), c = costs.get(id), t = times.get(id);
    const perTask = SUITES.map((s) => {
      const [total, tasks, seconds] = [number(c?.[s]), number(c?.[`nq_${s}`]), number(t?.[s])];
      return total === null || !tasks || seconds === null ? null : [total / tasks, seconds / 60];
    });
    const parts = Object.entries(suites).flatMap(([suite, columns]) => {
      const values = columns.map((k) => number(row[k])).filter((v) => v !== null);
      return values.length ? [[mean(values), weights[suite] ?? 1]] : [];
    });
    if (!about || perTask.includes(null) || !parts.length) { skipped.push(about?.name ?? id); continue; }
    models.push({ id, ...about,
      score: parts.reduce((a, [v, w]) => a + v * w, 0) / parts.reduce((a, [, w]) => a + w, 0),
      cost: mean(perTask.map(([v]) => v)), minutes: mean(perTask.map(([, v]) => v)) });
  }
  return { models, skipped };
}

export function choose(models) {
  const top = models.reduce((a, b) => (b.score > a.score ? b : a));
  const pool = models.filter((m) => m.score >= top.score - WITHIN);
  const place = (key, sign, f = (v) => v) => {
    const values = pool.map((m) => sign * f(m[key])), low = Math.min(...values), span = Math.max(...values) - low;
    return (m) => (span ? (sign * f(m[key]) - low) / span : 1);
  };
  const marks = [place('score', 1), place('cost', -1, Math.log), place('minutes', -1, Math.log)];
  const best = (list, value) => list.reduce((a, b) => (value(b) > value(a) || (value(b) === value(a) && b.score > a.score) ? b : a));
  const half = pool.filter((m) => m.cost <= top.cost / 2);
  const roles = [
    ['Best balance', best(pool, (m) => mean(marks.map((f) => f(m))))],
    ['Fastest', best(pool, (m) => -m.minutes)],
    ['Cheapest', best(pool, (m) => -m.cost)],
    ...(half.length ? [['Best for half the top scorer’s cost', best(half, (m) => m.score)]] : []),
    ['Top score', top],
  ];
  const picks = new Map();
  for (const [role, m] of roles) picks.set(m.id, [...(picks.get(m.id) ?? []), role]);
  return { top, floor: top.score - WITHIN, picks: [...picks].map(([id, r]) => ({ id, roles: r })) };
}

export function build(files, release, now) {
  const { models, skipped } = measure(files);
  if (models.length < 10) throw new Error(`Only ${models.length} usable models.`);
  const { floor, picks } = choose(models);
  const shown = models.filter((m) => ALWAYS.includes(m.maker) || m.score >= floor).sort((a, b) => b.score - a.score);
  if (ALWAYS.filter((maker) => shown.some((m) => m.maker === maker)).length < 3) throw new Error('Most tracked makers are missing.');
  const round = (v, n) => Number(v.toFixed(n));
  return {
    checkedAt: now.toISOString(), release: release.replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), floor: round(floor, 1), within: WITHIN,
    tested: models.length, skipped, picks,
    models: shown.map((m) => ({ ...m, score: round(m.score, 1), cost: round(m.cost, 4), minutes: round(m.minutes, 2),
      beatenBy: models.filter((o) => beats(o, m)).sort((a, b) => b.score - a.score).map((o) => o.name) })),
  };
}

export async function collect(fetcher = fetch, now = new Date()) {
  const get = async (path) => {
    const response = await fetcher(`${SOURCE}${path}`, { headers: { 'user-agent': 'models.robertboscacci.com daily updater' }, signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`${path} returned ${response.status}`);
    return response.text();
  };
  const script = (await get('/')).match(/static\/js\/main\.[\w-]+\.js/)?.[0];
  if (!script) throw new Error('LiveBench’s page script was not found.');
  const bundle = await get(`/${script}`), release = latestRelease(bundle), base = `/data/${release}`;
  const [table, categories, cost, time] = await Promise.all(['table.csv', 'categories.json', 'cost.csv', 'llm_time.csv'].map((f) => get(`${base}/${f}`)));
  return build({ table, categories: JSON.parse(categories), cost, time, bundle }, release, now);
}
