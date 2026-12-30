import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { build, choose, collect, curate, frontierCode, gameBench, latestRelease, liveBench, parseCsv, unzip } from '../services/models/leaderboard.mjs';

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
  assert.deepEqual(find(data, 'claude-a-5-6_max'), { id: 'claude-a-5-6_max', model: 'claude-a-5-6', level: 'max', frontier: result, cursor: result, game: { ...result, cost: .16, tokens: null }, arc: 90, live: 90, minutes: 10, time: 10 });
  assert.equal(find(data, 'claude-a-5-6_high').live, null, 'LiveBench only tested max');
});
test('shows a new model at every level although CursorBench has not tested it', () => {
  const sol = extra('GPT-6.2 Sol', 'OpenAI', 45), helium = extra('Gemini Helium', 'Google', 40, ['low', 'xhigh']);
  const data = make(files(), { frontier: [...rows, ...sol, ...helium], game: [...rows, ...helium] });
  assert.deepEqual(data.settings.filter((s) => s.model === 'gpt-6-2-sol').map((s) => [s.level, s.frontier.score, s.cursor, s.game]), levels.map((l) => [l, 45, null, null]));
  assert.equal(find(data, 'gemini-helium_xhigh').game.score, 40);
  assert.deepEqual(data.benchmarks.map((b) => [b.key, b.missing]), [['frontier', []], ['cursor', ['GPT-6.2 Sol', 'Gemini Helium']], ['game', ['GPT-6.2 Sol']]]);
  assert.deepEqual(data.untested, ['GPT-6.2 Sol', 'Gemini Helium'], 'no ARC-AGI-2 result yet');
});
test('estimates time at untested levels from the tokens each one uses', () => {
  const data = make();
  assert.deepEqual(data.settings.filter((s) => s.model === 'claude-a-5-6').map((s) => [s.level, s.time, s.minutes]), [['low', 2, null], ['medium', 4, null], ['high', 6, null], ['xhigh', 8, null], ['max', 10, 10]]);
  assert.equal(find(data, 'gpt-6-3-b_max').time, null, 'LiveBench has not timed this model at any level');
});
test('the dial holds the best models at every level and features the best value ones', () => {
  const s = (model, level, score, cost, time) => ({ id: `${model}_${level}`, model, level, time, frontier: { score, cost } });
  const all = [s('top', 'low', 56, 1.3, 3), s('top', 'max', 58, 12, 35), s('sol', 'low', 33, 1, 3), s('sol', 'max', 44, 1.3, 12), s('poor', 'low', 21, 4, 11), s('poor', 'max', 29, 14, 32), s('untimed', 'max', 57, .1, null)];
  assert.deepEqual(curate(all, ['top_low', 'top_max'], 2), [{ model: 'top', featured: ['top_low', 'top_max'] }, { model: 'sol', featured: ['sol_max'] }]);
  assert.deepEqual(curate(all, [], 9).map((d) => d.model), ['top', 'sol', 'poor'], 'a model nobody has timed cannot go on a clock');
});
test('the dial keeps the top scorers and the quickest models even when they are poor value', () => {
  const s = (model, score, cost, time) => ({ id: `${model}_max`, model, level: 'max', time, frontier: { score, cost } });
  const cheap = [1, 2, 3, 4].map((i) => s(`cheap${i}`, 50, .1 * i, 20)), got = curate([...cheap, s('strong', 60, 90, 60), s('quick', 40, 80, 1), s('quick-but-weak', 5, 80, .5)], [], 4).map((d) => d.model);
  assert.ok(got.includes('strong') && got.includes('quick') && !got.includes('quick-but-weak'));
  assert.equal(got.length, 4);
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
  assert.equal(data.release, '2026-12-16'); assert.equal(data.benchmarks.length, 3);
  assert.deepEqual([...agents], ['model-leaderboard/1.0']);
  assert.equal(latestRelease(live.bundle), '20261216');
  assert.throws(() => latestRelease('nothing'));
});
