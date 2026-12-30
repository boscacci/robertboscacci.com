import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateRawSync } from 'node:zlib';
import { build, choose, collect, latestRelease, liveBench, parseCsv, unzip } from '../services/models/leaderboard.mjs';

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
const rows = families.flatMap(([id, , , top]) => levels.map((level, i) => ({ id: `${id}_${level}`, score: (top - (4 - i) * 2) / 100, cost: 2 ** i, tokens: 1000 * (i + 1) })));
const files = (edit = (r) => r) => ({
  cursor: ['Model version,Score,Cost per task,Tokens per task,Name', ...edit(rows).map((r) => `${r.id},${r.score},${r.cost},${r.tokens},"x, ""y"""`)].join('\n'),
  arc: ['Model version,Score', ...rows.map((r) => `${r.id},${r.id.startsWith('gemini') ? .5 : .9}`)].join('\n'),
  names: ['model_version,display_name,organization', ...families.flatMap(([id, name, maker]) => [...levels, 'unknown'].map((l) => `${id}_${l},${name} (${l}),${maker}`))].join('\n'),
});
const suites = ['design', 'research', 'browser', 'coding', 'long_agentic'];
const live = {
  categories: { Design: ['design'], Coding: ['coding'], _overall_weights: { Design: 3 } },
  table: 'model,design,coding\nclaude-a-5.6,100,60\nno-times,90,90',
  time: `model,${suites}\nclaude-a-5.6,${suites.map(() => 600)}\nno-times,,,,,`,
  bundle: 'x=["20261106","20261216"];y={"claude-a-5.6":{displayName:"Claude A 5.6",organization:"Anthropic",effort:"max"},"no-times":{displayName:"N",organization:"N",effort:"max"}}',
};
const now = new Date('2026-12-30T16:30:00Z'), make = (input = files(), l = live) => build(input, liveBench(l), '20261216', now);
const find = (data, id) => data.settings.find((s) => s.id === id);

test('reads zipped and quoted CSV files', () => {
  assert.deepEqual(unzip(zip({ 'a.csv': 'one', 'dir/b.csv': 'two' }), ['dir/b.csv']), { 'dir/b.csv': 'two' });
  assert.throws(() => unzip(zip({ 'a.csv': 'one' }), ['b.csv']), /b\.csv/);
  assert.throws(() => unzip(Buffer.from('<html>'), ['a']), /zip/i);
  assert.deepEqual(parseCsv('a,b\n"x, ""y""\nz",2\r\n'), [{ a: 'x, "y"\nz', b: '2' }]);
});
test('lists every reasoning level of each model', () => {
  const data = make();
  assert.deepEqual(data.models.find((m) => m.id === 'gpt-6.3-b'), { id: 'gpt-6.3-b', name: 'GPT-6.3 B', maker: 'OpenAI' });
  for (const [id] of families) assert.deepEqual(data.settings.filter((s) => s.model === id).map((s) => s.level), id === 'other-e' ? [] : levels);
  assert.equal(data.models.find((m) => m.id === 'gemini-c').maker, 'Google');
});
test('joins the second and third sources to the exact level', () => {
  const data = make();
  assert.deepEqual(find(data, 'claude-a-5-6_max'), { id: 'claude-a-5-6_max', model: 'claude-a-5-6', level: 'max', score: 64, cost: 16, tokens: 5000, arc: 90, live: 90, minutes: 10, beatenBy: ['gpt-6.3-b_max', 'gpt-6.3-b_xhigh'], contender: true });
  assert.equal(find(data, 'claude-a-5-6_high').live, null, 'LiveBench only tested max');
});
test('says which tracked models the level data does not cover yet', () => {
  const input = files(); input.names += '\ngemini-new_max,Gemini New (max),Google DeepMind\nsmall_max,Small (max),Elsewhere';
  const results = liveBench(live); results.set('gemini-new_max', { score: 80, minutes: 8 }); results.set('small_max', { score: 80, minutes: 8 });
  assert.deepEqual(build(input, results, '20261216', now).missing, ['Gemini New']);
  assert.deepEqual(make().missing, []);
});
test('a pick must hold up on both benchmarks', () => {
  const data = make();
  assert.equal(find(data, 'gemini-c_max').contender, false, 'within reach on CursorBench but far behind on ARC-AGI-2');
  assert.ok(data.picks.every((p) => find(data, p.id).contender));
  const alone = files(); alone.arc = alone.arc.replace(/\ngpt-6\.3-b_max,[^\n]*/, '');
  assert.equal(find(make(alone), 'gpt-6.3-b_max').contender, false, 'an uncorroborated setting is not picked');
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
  const data = make(files((list) => list.map((r) => (r.id === 'gpt-6.3-b_low' ? { ...r, score: .7 } : r))));
  assert.deepEqual(find(data, 'gpt-6.3-b_max').beatenBy, ['gpt-6.3-b_low']);
});
test('refuses thin or broken data', async () => {
  assert.throws(() => make(files((list) => list.slice(0, 8))), /usable/);
  assert.throws(() => make(files((list) => list.filter((r) => r.id.endsWith('_max') || r.id.startsWith('other')))), /usable|levels/);
  assert.throws(() => make({ ...files(), cursor: '<html>' }));
  assert.throws(() => liveBench({ ...live, table: '<html>' }));
  await assert.rejects(collect(async () => new Response('', { status: 503 }), now), /503/);
});
test('collects from both sites', async () => {
  const f = files(), archive = zip({ 'cursorbench_external.csv': f.cursor, 'arc_agi_2_external.csv': f.arc, 'model_metadata.csv': f.names });
  const data = await collect(async (url) => new Response(
    url.endsWith('.zip') ? archive : url.endsWith('table.csv') ? live.table : url.endsWith('llm_time.csv') ? live.time : url.endsWith('categories.json') ? JSON.stringify(live.categories) : url.endsWith('.js') ? live.bundle : '<script src="./static/js/main.abc.js">'), now);
  assert.equal(data.release, '2026-12-16');
  assert.equal(latestRelease(live.bundle), '20261216');
  assert.throws(() => latestRelease('nothing'));
});
