import assert from 'node:assert/strict';
import test from 'node:test';
import { build, choose, collect, latestRelease } from '../services/models/leaderboard.mjs';

const makers = ['Anthropic', 'Google', 'OpenAI', 'xAI', 'Other'];
const list = Array.from({ length: 12 }, (_, i) => ({ id: `m${i}`, maker: makers[i % 5], score: 90 - i * 2, cost: 24 - i * 2, seconds: 1200 - i * 60 }));
const suites = ['design', 'research', 'browser', 'coding', 'long_agentic'];
const files = (models = list) => ({
  categories: { Design: ['design'], Coding: ['coding'], _overall_weights: { Design: 3 } },
  table: ['model,design,coding', ...models.map((m) => `${m.id},${m.score},${m.score}`)].join('\n'),
  cost: [`model,${suites},${suites.map((s) => `nq_${s}`)}`, ...models.map((m) => `${m.id},${suites.map(() => m.cost * 10)},${suites.map(() => 10)}`)].join('\n'),
  time: [`model,${suites}`, ...models.map((m) => `${m.id},${suites.map(() => m.seconds)}`)].join('\n'),
  bundle: `x=["20261106","20261216"];y={${models.map((m) => `"${m.id}":{displayName:"Model ${m.id} (max)",organization:"${m.maker}",effort:"max"}`)}}`,
});
const now = new Date('2026-12-30T16:30:00Z');

test('uses the newest release', () => {
  assert.equal(latestRelease('a=["20261014","20261216"]'), '20261216');
  assert.throws(() => latestRelease('nothing'));
});
test('averages, filters and picks', () => {
  const data = build(files(), '20261216', now);
  assert.deepEqual([data.release, data.floor, data.tested], ['2026-12-16', 80, 12]);
  assert.deepEqual(data.models[0], { id: 'm0', name: 'Model m0', maker: 'Anthropic', effort: 'max', score: 90, cost: 24, minutes: 20, beatenBy: [] });
  assert.ok(data.models.some((m) => m.id === 'm4') && !data.models.some((m) => m.id === 'm9'), 'other makers appear only as contenders');
  assert.deepEqual(data.picks.find((p) => p.id === 'm5').roles.slice(-2), ['Fastest', 'Cheapest']);
});
test('applies suite weights and skips incomplete models', () => {
  const input = files();
  input.table = input.table.replace('m0,90,90', 'm0,100,60');
  input.time = input.time.replace(/\nm3,[^\n]*/, '');
  const data = build(input, '20261216', now);
  assert.equal(data.models.find((m) => m.id === 'm0').score, 90);
  assert.deepEqual(data.skipped, ['Model m3']);
});
test('a balanced model beats the extremes', () => {
  const m = (id, score, cost, minutes) => ({ id, score, cost, minutes });
  const { picks } = choose([m('top', 90, 30, 60), m('even', 87, 3, 9), m('cheap', 80, 2, 20)]);
  assert.ok(picks.find((p) => p.id === 'even').roles.includes('Best balance'));
});
test('refuses thin or broken data', async () => {
  assert.throws(() => build(files(list.slice(0, 5)), '20261216', now));
  assert.throws(() => build({ ...files(), cost: '<html>' }, '20261216', now));
  await assert.rejects(collect(async () => new Response('', { status: 503 }), now), /503/);
});
