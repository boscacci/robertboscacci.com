import { existsSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { build, choose, collect, frontierCode, gameBench, latestRelease, liveBench, parseCsv, showcase, unzip } from '../services/models/leaderboard.mjs';

// A small zip in the same layout as Epoch AI's download.
function zip(files) {
  const parts = [], directory = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const body = deflateRawSync(text), label = Buffer.from(name), local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50); local.writeUInt16LE(label.length, 26);
    entry.writeUInt32LE(0x02014b50); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(body.length, 20); entry.writeUInt32LE(Buffer.byteLength(text), 24); entry.writeUInt16LE(label.length, 28); entry.writeUInt32LE(at, 42);
    parts.push(local, label, body); directory.push(entry, label); at += 30 + label.length + body.length;
  }
  const list = Buffer.concat(directory), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(list.length, 12); end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}
const levels = ['low', 'medium', 'high', 'xhigh', 'max'];
const families = [['claude-a-5-6', 'Claude A 5.6', 'Anthropic', 64], ['gpt-6.3-b', 'GPT-6.3 B', 'OpenAI', 66], ['gemini-c', 'Gemini C', 'Google DeepMind', 60], ['grok-d', 'Grok D', 'xAI', 40], ['other-e', 'Other E', 'Elsewhere', 30]];
const plain = (id) => id.replaceAll('.', '-');
const rows = families.flatMap(([id, name, maker, top]) => levels.map((level, i) => ({ id: `${id}_${level}`, name, maker, level, score: top - (4 - i) * 2, cost: 2 ** i, tokens: 1000 * (i + 1) })));
const files = (edit = (r) => r) => ({
  cursor: ['Model version,Score,Cost per task,Tokens per task,Name', ...edit(rows).map((r) => `${r.id},${r.score / 100},${r.cost},${r.tokens},"x, ""y"""`)].join('\n'),
  arc: ['Model version,Score', ...rows.map((r) => `${r.id},${r.id.startsWith('gemini') ? .5 : .9}`)].join('\n'),
  names: ['model_version,display_name,organization,date', ...families.flatMap(([id, name, maker]) => [...levels, 'unknown'].map((l) => `${id}_${l},${name} (${l}),${maker},2026-11-01`))].join('\n'),
});
// FrontierCode's page carries its table inside streamed script strings, which can split anywhere.
function frontierPage(list = rows) {
  const data = {};
  for (const r of list) (data[r.name] ??= {})[r.level] = { main: { correct: .99, new_score: r.score / 100, tokens: r.tokens, cost: r.cost } };
  const text = `1:{"note":"a } brace, a \\" quote","chart":{"models":["x"],"data":${JSON.stringify(data)}}}`, half = text.length >> 1;
  return `<title>FrontierCode</title>${[text.slice(0, half), text.slice(half)].map((t) => `<script>self.__next_f.push([1,${JSON.stringify(t)}])</script>`).join('')}`;
}
const gameFile = (list = rows) => JSON.stringify({ rows: list.map((r) => ({ model_display_name: r.name, provider: r.maker === 'Google DeepMind' ? 'Google' : r.maker, ranking_status: 'ranked', score: r.score, codegen_cost_usd: { mean: r.cost / 100 }, evaluated_setting_identity: { effective_request_value: r.level } })) });
const suites = ['design', 'research', 'browser', 'coding', 'long_agentic'];
const live = {
  categories: { Design: ['design'], Coding: ['coding'], _overall_weights: { Design: 3 } },
  table: 'model,design,coding\nclaude-a-5.6,100,60\nno-times,90,90',
  time: `model,${suites}\nclaude-a-5.6,${suites.map(() => 600)}\nno-times,,,,,`,
  bundle: 'x=["20261106","20261216"];y={"claude-a-5.6":{displayName:"Claude A 5.6",organization:"Anthropic",effort:"max"},"no-times":{displayName:"N",organization:"N",effort:"max"}}',
};
const now = new Date('2026-12-30T16:30:00Z');
const make = (input = files(), { frontier = rows, game = rows } = {}) => build(input, { frontier: frontierCode(frontierPage(frontier)), game: gameBench(gameFile(game)) }, liveBench(live), '20261216', now);
const find = (data, id) => data.settings.find((s) => s.id === id), bench = (data, key) => data.benchmarks.find((b) => b.key === key);
const extra = (name, maker, score, list = levels) => list.map((level) => ({ id: `${name.toLowerCase().replaceAll(' ', '-')}_${level}`, name, maker, level, score, cost: 1, tokens: 10 }));

test('reads zipped and quoted CSV files', () => {
  assert.deepEqual(unzip(zip({ 'a.csv': 'one', 'dir/b.csv': 'two' }), ['dir/b.csv']), { 'dir/b.csv': 'two' });
  assert.throws(() => unzip(zip({ 'a.csv': 'one' }), ['b.csv']), /b\.csv/);
  assert.throws(() => unzip(Buffer.from('<html>'), ['a']), /zip/i);
  assert.deepEqual(parseCsv('a,b\n"x, ""y""\nz",2\r\n'), [{ a: 'x, "y"\nz', b: '2' }]);
});
test('lists every reasoning level of each model', () => {
  const data = make();
  assert.deepEqual(data.models.find((m) => m.id === 'gpt-6-3-b'), { id: 'gpt-6-3-b', name: 'GPT-6.3 B', maker: 'OpenAI' });
  for (const [id] of families) assert.deepEqual(data.settings.filter((s) => s.model === plain(id)).map((s) => s.level), id === 'other-e' ? [] : levels);
  assert.equal(data.models.find((m) => m.id === 'gemini-c').maker, 'Google');
});
test('joins every source to the exact level', () => {
  const data = make(), result = { score: 64, cost: 16, tokens: 5000, beatenBy: ['gpt-6-3-b_max', 'gpt-6-3-b_xhigh'], contender: true };
  assert.deepEqual(find(data, 'claude-a-5-6_max'), { id: 'claude-a-5-6_max', model: 'claude-a-5-6', level: 'max', average: { score: 64, cost: 16, parts: { frontier: 64, cursor: 64 }, beatenBy: result.beatenBy, contender: true }, frontier: result, cursor: result, game: { ...result, cost: .16, tokens: null }, arc: 90, live: 90, minutes: 10, time: 10, rough: false });
  assert.equal(find(data, 'claude-a-5-6_high').live, null, 'LiveBench only tested max');
});
test('shows a new model at every level although CursorBench has not tested it', () => {
  const sol = extra('GPT-6.2 Sol', 'OpenAI', 45), helium = extra('Gemini Helium', 'Google', 40, ['low', 'xhigh']);
  const data = make(files(), { frontier: [...rows, ...sol, ...helium], game: [...rows, ...helium] });
  assert.deepEqual(data.settings.filter((s) => s.model === 'gpt-6-2-sol').map((s) => [s.level, s.frontier.score, s.cursor, s.game]), levels.map((l) => [l, 45, null, null]));
  assert.equal(find(data, 'gemini-helium_xhigh').game.score, 40);
  assert.deepEqual(data.benchmarks.map((b) => [b.key, b.missing]), [['average', []], ['frontier', []], ['cursor', ['GPT-6.2 Sol', 'Gemini Helium']], ['game', ['GPT-6.2 Sol']]]);
  assert.deepEqual(data.untested, ['GPT-6.2 Sol', 'Gemini Helium'], 'no ARC-AGI-2 result yet');
});
test('averages FrontierCode and CursorBench after putting them on one scale', () => {
  const wider = (edit = (r) => r) => files((list) => list.map((r) => edit({ ...r, score: 40 + r.score / 2, cost: r.cost * 3 })));
  const same = make(wider()); // CursorBench scores higher and costs more throughout, but agrees on the order
  for (const s of same.settings) assert.deepEqual([s.average.score, s.average.cost], [s.frontier.score, s.frontier.cost]);
  const split = make(wider((r) => (r.name === 'Grok D' ? { ...r, score: r.score + 10, cost: r.cost * 4 } : r))), grok = find(split, 'grok-d_max');
  assert.ok(grok.average.score > grok.frontier.score + 5 && grok.average.score < grok.frontier.score + 15, 'a better CursorBench result lifts the average');
  assert.ok(grok.average.cost > grok.frontier.cost * 1.3);
  for (const { average: { score, parts } } of split.settings) assert.ok(Math.abs((parts.frontier + parts.cursor) / 2 - score) <= .1, 'the two parts shown really average to the score');
});
test('a model only one benchmark has tested keeps that score, unpenalised', () => {
  const data = make(files((list) => list.map((r) => ({ ...r, score: 40 + r.score / 2 }))), { frontier: [...rows, ...extra('GPT-6.2 Sol', 'OpenAI', 45)] }), sol = find(data, 'gpt-6-2-sol_max');
  assert.deepEqual([sol.average.score, sol.average.cost, sol.average.parts], [45, 1, { frontier: 45 }]);
});
test('refuses to average benchmarks that share too few settings', () => {
  assert.throws(() => make(files((list) => list.map((r) => ({ ...r, id: r.id.replace(/_(?!max)/, 'x_') })))), /CursorBench/);
});
test('averages the two token counts when estimating time', () => {
  const data = make(files((list) => list.map((r) => (r.level === 'low' ? { ...r, tokens: r.tokens * 4 } : r))));
  assert.equal(find(data, 'claude-a-5-6_low').time, 4, 'a fifth of the tokens on one and four fifths on the other');
});
test('estimates time at untested levels from the tokens each one uses', () => {
  const data = make();
  assert.deepEqual(data.settings.filter((s) => s.model === 'claude-a-5-6').map((s) => [s.level, s.time, s.minutes, s.rough]), [['low', 2, null, false], ['medium', 4, null, false], ['high', 6, null, false], ['xhigh', 8, null, false], ['max', 10, 10, false]]);
  assert.equal(find(data, 'gpt-6-3-b_max').time, null, 'no model from this maker has been timed');
});
test('a new model joins the clock with a rough time until LiveBench has tested it', () => {
  const data = make(files(), { frontier: [...rows, ...extra('Claude New 6', 'Anthropic', 50).map((r) => ({ ...r, tokens: 2500 }))] });
  assert.deepEqual([find(data, 'claude-new-6_max').time, find(data, 'claude-new-6_max').rough], [5, true], 'from the maker’s usual minutes per token');
  assert.ok(data.dial.some((d) => d.model === 'claude-new-6'));
});
test('a cheap model from a maker nobody has listed yet can still be showcased', () => {
  const fresh = extra('Newcomer Flash 2', null, 0).map((r) => ({ ...r, score: 40, cost: .02 + r.cost / 1e4 })), data = make(files(), { frontier: [...rows, ...fresh] });
  assert.equal(data.models.find((m) => m.id === 'newcomer-flash-2').maker, 'Newcomer');
  assert.ok(data.tiers.find((t) => t.key === 'work').ids.some((id) => id.startsWith('newcomer-flash-2')));
  const listed = make(files(), { frontier: [...rows, ...fresh], game: [...rows, ...extra('Newcomer Flash 1', 'New Lab', 30)] });
  assert.equal(listed.models.find((m) => m.id === 'newcomer-flash-2').maker, 'New Lab', 'another site names the maker of an earlier version');
});
test('the dial only features levels that finish within 35 minutes', () => {
  const slow = [...field, setting('fresh_low', 30, .3, 34), setting('fresh_max', 57, .4, 60)], { tiers, dial } = showcase(slow, makers, 9);
  assert.ok(tiers.some((t) => t.ids.includes('fresh_max')), 'a slow setting can still be showcased');
  assert.deepEqual(dial.find((d) => d.model === 'fresh').featured, ['fresh_low']);
  assert.ok(!showcase([...field, setting('fresh_max', 57, .4, 60)], makers, 9).dial.some((d) => d.model === 'fresh'));
  assert.equal(make().limit, 35);
});
test('every file the page links to is uploaded and compared before production', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'), page = read('services/models/site/index.html'), infra = read('infra/models/main.tf'), deploy = read('scripts/deploy-models.sh');
  const files = [...page.matchAll(/<(?:link|script)[^>]*(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(files.includes('icon.svg') && files.includes('icon.png'));
  for (const f of files) { assert.ok(existsSync(new URL(`../services/models/site/${f}`, import.meta.url)), f); assert.ok(infra.includes(`"${f}"`), f); assert.match(deploy, new RegExp(`for file in [^;]*\\b${f.replace('.', '\\.')}`)); }
});
test('only the fast and cheap chart starts hidden', () => {
  const page = readFileSync(new URL('../services/models/site/index.html', import.meta.url), 'utf8'), charts = (html) => [...html.matchAll(/data-x="(\w+)" data-y="(\w+)"/g)].map((m) => `${m[1]}/${m[2]}`);
  const folded = [...page.matchAll(/<details(?![^>]*\bopen\b)[^>]*>[\s\S]*?<\/details>/g)].map((m) => m[0]).join('');
  assert.deepEqual(charts(page), ['time/score', 'cost/score', 'time/cost']);
  assert.deepEqual(charts(folded), ['time/cost']);
});
test('leaves the build number out of a model’s name but keeps the newest build', () => {
  const data = make(files(), { frontier: [...rows, ...extra('Claude Z Flash 1017', 'Anthropic', 45), ...extra('Claude Z Flash 1214', 'Anthropic', 45)] });
  assert.deepEqual(data.models.filter((m) => m.name.startsWith('Claude Z')).map((m) => [m.id, m.name]), [['claude-z-flash-1214', 'Claude Z Flash']]);
});
test('a new version replaces the old one only once it has FrontierCode results', () => {
  const next = extra('GPT-6.4 B', 'OpenAI', 70);
  assert.deepEqual(make(files(), { game: [...rows, ...next] }).models.filter((m) => m.maker === 'OpenAI').map((m) => m.name), ['GPT-6.3 B']);
  assert.deepEqual(make(files(), { frontier: [...rows, ...next], game: rows }).models.filter((m) => m.maker === 'OpenAI').map((m) => m.name), ['GPT-6.4 B']);
});
const setting = (id, score, cost, time, rough = false) => ({ id, model: id.split('_')[0], level: id.split('_')[1], time, rough, average: { score, cost } });
const makers = new Map([['opus', 'A'], ['sonnet', 'A'], ['sol', 'O'], ['astra', 'O'], ['helium', 'G'], ['fresh', 'X'], ['weak', 'X'], ['luna', 'O'], ['haiku', 'A']]);
const field = [setting('opus_low', 56, 1.3, 3), setting('opus_max', 58, 12, 35), setting('sonnet_low', 42, .5, 2.5), setting('sol_low', 33, .4, 3), setting('sol_max', 44, 1.3, 12), setting('astra_max', 45, 5, 29), setting('helium_low', 22, .6, 3), setting('helium_max', 37, 1.4, 8), setting('weak_max', 5, .01, 1), setting('luna_medium', 16, .09, 8), setting('luna_max', 23, .17, 22), setting('haiku_medium', 14, .1, 7.5)];
test('showcases planners, workhorses and quick cheap settings, one per maker in each', () => {
  assert.deepEqual(showcase(field, makers).tiers.map(({ key, ids }) => ({ key, ids })), [
    { key: 'plan', ids: ['opus_max', 'astra_max', 'helium_max'] },
    { key: 'work', ids: ['opus_low', 'sol_max'] },
    { key: 'quick', ids: ['luna_medium', 'haiku_medium'] },
  ]);
});
test('each group lists the next best models from any maker, up to five in all, each model once', () => {
  assert.deepEqual(showcase(field, makers).tiers.map((t) => t.more), [['sol_max', 'sonnet_low'], ['sonnet_low'], []]);
  const crowd = ['p', 'q', 'r'].flatMap((m, i) => [setting(`${m}_low`, 50 - i, 3, 5), setting(`${m}_max`, 52 - i, 6, 9)]), plan = showcase([...field, ...crowd], new Map([...makers, ['p', 'A'], ['q', 'A'], ['r', 'A']])).tiers[0];
  assert.deepEqual([plan.ids, plan.more], [['opus_max', 'astra_max', 'helium_max'], ['p_max', 'q_max']]);
});
test('the extra models in a group never change the dial, and their results are always published', () => {
  assert.deepEqual(showcase(field, makers).dial.find((d) => d.model === 'sonnet').featured, ['sonnet_low']);
  const data = make(), known = new Set(data.settings.map((s) => s.id));
  for (const t of data.tiers) { assert.ok(t.ids.length + t.more.length <= 5); for (const id of t.more) assert.ok(known.has(id), id); }
});
test('quick models cost at most a fifth of the median, however fast or good a pricier one is', () => {
  const quick = (s) => showcase([...field, s], makers).tiers[2].ids;
  assert.ok(quick(setting('fresh_low', 30, .2, 1)).includes('fresh_low')); assert.ok(!quick(setting('fresh_low', 30, .4, 1)).includes('fresh_low'));
  assert.ok(!quick(setting('fresh_low', 11, .02, 1)).includes('fresh_low'), 'too weak to be useful'); assert.ok(!quick(setting('fresh_low', 30, .02, 30)).includes('fresh_low'), 'too slow');
});
test('a quick model joins the dial even when its score is below the field the other groups draw on', () => {
  assert.deepEqual(showcase(field, makers).dial.find((d) => d.model === 'luna').featured, ['luna_medium']);
});
test('a rough time cannot make a model quick', () => {
  const quick = (rough) => showcase([...field, setting('fresh_low', 30, .1, .5, rough)], makers).tiers[2].ids;
  assert.ok(quick(false).includes('fresh_low')); assert.ok(!quick(true).includes('fresh_low'));
});
test('the dial holds every showcased model first, then the best value', () => {
  const { dial } = showcase(field, makers, 7);
  assert.deepEqual(dial.map((d) => d.model).sort(), ['astra', 'haiku', 'helium', 'luna', 'opus', 'sol', 'sonnet']);
  assert.deepEqual(dial.find((d) => d.model === 'opus').featured, ['opus_low', 'opus_max']);
  assert.ok(!showcase(field, makers, 6).dial.some((d) => d.model === 'weak'), 'under a third of the top score is not worth showing at any price');
  assert.ok(!showcase([...field, setting('fresh_max', 57, .1, null)], makers).dial.some((d) => d.model === 'fresh'), 'without any time it cannot go on a clock');
});
test('shows only the newest version in each family', () => {
  const data = make(files(), { frontier: [...rows, ...extra('GPT-6.10 B', 'OpenAI', 20), ...extra('GPT-6.2 B', 'OpenAI', 99)] });
  assert.ok(data.models.some((m) => m.name === 'GPT-6.10 B'));
  assert.ok(!data.models.some((m) => ['GPT-6.2 B', 'GPT-6.3 B'].includes(m.name)));
  assert.ok(data.settings.every((s) => !s.frontier?.beatenBy.some((id) => id.startsWith('gpt-6-2-b'))));
});
test('leaves out old models and ones only GameBench lists without a release date', () => {
  const input = files(); input.names += '\ngpt-5.5_max,GPT-5.5 (max),OpenAI,2026-04-23\ngpt-6.1-terra_max,GPT-6.1 Terra (max),OpenAI,2026-10-26';
  const data = make(input, { frontier: [...rows, ...extra('GPT-5.5', 'OpenAI', 40)], game: [...rows, ...extra('GPT-6.1 Terra', 'OpenAI', 40), ...extra('GPT-4 Nano', 'OpenAI', 40)] });
  assert.deepEqual(data.models.map((m) => m.name).filter((n) => /5\.5|Terra|Nano/.test(n)), ['GPT-6.1 Terra']);
});
test('each benchmark has its own picks, which must hold up on ARC-AGI-2 where tested', () => {
  const data = make(files(), { frontier: rows.map((r) => (r.name === 'Claude A 5.6' ? { ...r, score: r.score + 20 } : r)) });
  assert.ok(bench(data, 'frontier').picks.every((p) => p.id.startsWith('claude-a')));
  assert.ok(bench(data, 'cursor').picks.some((p) => p.id === 'gpt-6-3-b_max'));
  assert.equal(find(data, 'gemini-c_max').cursor.contender, false, 'within reach on CursorBench but far behind on ARC-AGI-2');
  for (const b of data.benchmarks) assert.ok(b.picks.every((p) => find(data, p.id)[b.key].contender));
  const fresh = files(); fresh.arc = fresh.arc.replace(/\ngpt-6\.3-b_[^\n]*/g, '');
  assert.equal(find(make(fresh), 'gpt-6-3-b_max').cursor.contender, true, 'a model too new for ARC-AGI-2 can still be picked');
});
test('keeps a setting exactly ten points behind despite float noise', () => {
  const s = (id, score) => ({ id, score, arc: 90, cost: 1 });
  assert.equal(choose([s('top', .677 * 100), s('edge', .5770000000000001 * 100 - 1e-9)]).contenders.size, 2);
});
test('an overpriced setting that is beaten anyway does not sway the best balance', () => {
  const s = (id, score, cost) => ({ id, score, cost, arc: 90 }), fair = [s('cheap', 59, 2.2), s('even', 62, 3.2), s('top', 67, 11)];
  const best = (list) => choose(list).picks.find((p) => p.roles.includes('Best balance')).id;
  assert.equal(best(fair), 'even');
  assert.equal(best([...fair, s('overpriced', 61, 480)]), 'even');
});
test('names what beats a setting, including another level of the same model', () => {
  const data = make(files((list) => list.map((r) => (r.id === 'gpt-6.3-b_low' ? { ...r, score: 70 } : r))));
  assert.deepEqual(find(data, 'gpt-6-3-b_max').cursor.beatenBy, ['gpt-6-3-b_low']);
});
test('refuses thin or broken data', async () => {
  assert.throws(() => make(files((list) => list.slice(0, 8))), /CursorBench/);
  assert.throws(() => make(files(), { frontier: rows.slice(0, 8) }), /FrontierCode/);
  assert.throws(() => make(files(), { game: rows.filter((r) => r.level === 'max') }), /GameBench 2/);
  assert.throws(() => make({ ...files(), cursor: '<html>' }));
  assert.throws(() => frontierCode('<html>redesigned</html>'), /FrontierCode/);
  assert.throws(() => gameBench('{"rows":[]}'), /GameBench/);
  assert.throws(() => liveBench({ ...live, table: '<html>' }));
  await assert.rejects(collect(async () => new Response('', { status: 503 }), now), /503/);
});
test('collects from every site without naming the site’s owner', async () => {
  const f = files(), archive = zip({ 'cursorbench_external.csv': f.cursor, 'arc_agi_2_external.csv': f.arc, 'model_metadata.csv': f.names }), agents = new Set();
  const data = await collect(async (url, { headers }) => { agents.add(headers['user-agent']); return new Response(
    url.includes('cognition') ? frontierPage() : url.includes('gamebench') ? gameFile() : url.endsWith('.zip') ? archive : url.endsWith('table.csv') ? live.table : url.endsWith('llm_time.csv') ? live.time : url.endsWith('categories.json') ? JSON.stringify(live.categories) : url.endsWith('.js') ? live.bundle : '<script src="./static/js/main.abc.js">'); }, now);
  assert.equal(data.release, '2026-12-16'); assert.equal(data.benchmarks.length, 4, 'three benchmarks and the average');
  assert.deepEqual([...agents], ['model-leaderboard/1.0']);
  assert.equal(latestRelease(live.bundle), '20261216');
  assert.throws(() => latestRelease('nothing'));
});
