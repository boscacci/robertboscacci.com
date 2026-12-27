import assert from 'node:assert/strict';
import test from 'node:test';
import { createTracker, project, resetKey } from '../services/howlong/serverless/tracker.mjs';

function fixture() {
  const values = new Map();
  let version = 0;
  const store = {
    async get(key) { return structuredClone(values.get(key)); },
    async put(key, value, etag) {
      if (values.get(key)?.etag !== etag) return false;
      values.set(key, {value, etag: String(++version)});
      return true;
    },
    async *keys(prefix) { yield* [...values.keys()].filter(k => k.startsWith(prefix)).sort(); },
  };
  const clock = { time: Date.parse('2026-12-02T06:00:00Z') };
  const tracker = () => createTracker(store, () => clock.time);
  return { store, clock, tracker };
}

test('serverless reset survives a cold restart between each click and commits once on replay or a racing tab', async () => {
  const { store, tracker } = fixture();
  await store.put('migration/serverless-baseline.json', {start:'2026-11-07',revision:2});
  let a = null, b = null;
  for (let n = 4; n >= 1; n--) {
    const x = await tracker().click(a), y = await tracker().click(b);
    assert.equal(x.remaining, n);
    if (a) await assert.rejects(tracker().click(a), {status:409});
    a = x.token; b = y.token;
  }
  const attempts = await Promise.allSettled([tracker().click(a), tracker().click(b)]);
  assert.equal(attempts.filter(v => v.status === 'fulfilled').length, 1);
  assert.equal((await tracker().summary()).resetHistory.total, 3);
  assert.deepEqual(Object.keys((await store.get(resetKey(3))).value), ['reset_number','reset_at_utc']);
  await project(store);
  assert.deepEqual((await store.get('site/api/counter')).value, {start:'2026-12-01',canReset:false});
});

test('expired confirmations and missing migration state fail closed', async () => {
  const { store, clock, tracker } = fixture();
  await assert.rejects(tracker().click(null));
  await store.put('migration/serverless-baseline.json', {start:'2026-11-07',revision:4});
  const {token} = await tracker().click(null);
  clock.time += 30_000;
  await assert.rejects(tracker().click(token), {status:409});
  assert.equal((await tracker().summary()).resetHistory.hasUndatedResets, true);
});

test('historical revisions survive migration and late projection events cannot regress the public date', async () => {
  const {store, tracker} = fixture();
  await store.put('migration/serverless-baseline.json',{start:'2026-11-20',revision:5});
  await store.put(resetKey(5),{reset_number:5,reset_at_utc:'2026-11-20T15:00:00.000Z'});
  await store.put(resetKey(6),{reset_number:6,reset_at_utc:'2026-12-01T08:01:00.000Z'});
  await project(store); await project(store);
  const summary = await tracker().summary();
  assert.equal(summary.start,'2026-12-01');
  assert.equal(summary.resetHistory.total,6);
  assert.equal(summary.resetHistory.past30Days,2);
  assert.equal(summary.resetHistory.hasUndatedResets,true);
  assert.equal(summary.resetHistory.averageIntervalMs, Date.parse('2026-12-01T08:01:00.000Z') - Date.parse('2026-11-20T15:00:00.000Z'));
  assert.deepEqual(summary.resetHistory.recent,['2026-12-01T08:01:00.000Z','2026-11-20T15:00:00.000Z']);
  assert.equal((await Array.fromAsync(tracker().csv())).length,3);
});

test('private routes require the Serve identity and the exact allowed origin for a write', async () => {
  const {authorize} = await import('../services/howlong/serverless/private.mjs');
  const config = {owner:'owner',origin:'https://public.test',host:'node.test:8443'};
  const headers = {'x-forwarded-host': config.host,'tailscale-user-login':'owner',origin:config.origin};
  assert.equal(authorize('POST','/api/reset',headers,config),200);
  assert.equal(authorize('POST','/api/reset',{...headers,origin:'https://other.test'},config),403);
  assert.equal(authorize('GET','/api/counter',{...headers,'tailscale-user-login':'other'},config),403);
  assert.equal(authorize('GET','/api/counter',{...headers,'x-forwarded-host':'public.test'},config),421);
  assert.equal(authorize('GET','/api/reset-history.csv',{'x-forwarded-host':config.host},config),403);
});

test('a newly enrolled node with no Serve configuration starts private-only', async () => {
  const {privateConfiguration} = await import('../services/howlong/serverless/private.mjs');
  assert.equal(privateConfiguration('null'),true);
  assert.equal(privateConfiguration('{}'),true);
  assert.equal(privateConfiguration('{"AllowFunnel":{"node:443":true}}'),false);
  assert.throws(()=>privateConfiguration('unreadable'));
});

test('the unprivileged Lambda serves only its own IPv4 loopback interface', async () => {
  const {listenPrivate,privateServer} = await import('../services/howlong/serverless/private.mjs');
  const srv = privateServer({owner:'o',host:'ts:8443',origin:'https://public.test'},{},()=>{});
  try {
    const target = await listenPrivate(srv,0);
    assert.equal(srv.address().address,'127.0.0.1');
    assert.equal(target,'http://127.0.0.1:'+srv.address().port);
    assert.equal((await fetch(target+'/healthz')).status,421);
  } finally {srv.closeAllConnections(); srv.close();}
});

test('average reset interval is the mean gap between timestamped resets', async () => {
  const {store, tracker} = fixture();
  await store.put('migration/serverless-baseline.json',{start:'2026-11-01',revision:0});
  assert.equal((await tracker().summary()).resetHistory.averageIntervalMs, null);
  await store.put(resetKey(1),{reset_number:1,reset_at_utc:'2026-11-01T00:00:00.000Z'});
  assert.equal((await tracker().summary()).resetHistory.averageIntervalMs, null);
  await store.put(resetKey(2),{reset_number:2,reset_at_utc:'2026-11-03T00:00:00.000Z'});
  await store.put(resetKey(3),{reset_number:3,reset_at_utc:'2026-11-11T00:00:00.000Z'});
  assert.equal((await tracker().summary()).resetHistory.averageIntervalMs, 5 * 86_400_000);
});
