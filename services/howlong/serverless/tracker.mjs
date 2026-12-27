import { createHash, randomBytes } from 'node:crypto';
import { calendarDate, validDate } from '../calendar.mjs';

export const baselineKey = 'migration/serverless-baseline.json';
export const publicKey = 'site/api/counter';
export const resetKey = n => `resets/${String(n).padStart(16, '0')}.json`;
const secret = () => randomBytes(16).toString('hex');
const digest = value => createHash('sha256').update(value).digest('hex');
const expired = () => Object.assign(new Error('confirmation_expired'), { status:409 });

async function readEvent(store, key) {
  const event = (await store.get(key))?.value;
  if (!Number.isSafeInteger(event?.reset_number) || event.reset_number < 1 ||
      resetKey(event.reset_number) !== key || new Date(event.reset_at_utc).toISOString() !== event.reset_at_utc)
    throw Error('archive_integrity_failure');
  return event;
}

async function current(store) {
  const base = (await store.get(baselineKey))?.value;
  if (!validDate(base?.start) || !Number.isSafeInteger(base.revision) || base.revision < 0)
    throw Error('missing_or_invalid_baseline');
  let revision = base.revision;
  let last;
  for await (const key of store.keys('resets/', resetKey(base.revision))) {
    if (key <= resetKey(base.revision)) continue;
    if (key !== resetKey(++revision)) throw Error('unexpected_revision_gap');
    last = key;
  }
  const start = last ? calendarDate(new Date((await readEvent(store, last)).reset_at_utc)) : base.start;
  return {start, revision};
}

export async function project(store) {
  for (let i = 0; i < 4; i++) {
    const old = await store.get(publicKey);
    const {start} = await current(store);
    if (old?.value.start === start || await store.put(publicKey, {start, canReset:false}, old?.etag)) return;
  }
  throw Error('projection_contention');
}

export function createTracker(store, now = Date.now) {
  async function* events(through) {
    for await (const key of store.keys('resets/')) {
      if (key > resetKey(through)) break;
      yield await readEvent(store, key);
    }
  }
  async function summary() {
    const {start, revision} = await current(store);
    const instant = now(), recent = [];
    let recorded = 0, past30Days = 0, first = Infinity, last = -Infinity;
    for await (const event of events(revision)) {
      recorded++;
      const at = Date.parse(event.reset_at_utc);
      first = Math.min(first, at); last = Math.max(last, at);
      const age = instant - at;
      if (age >= 0 && age < 30 * 86400000) past30Days++;
      recent.unshift(event.reset_at_utc);
      if (recent.length > 10) recent.pop();
    }
    return {start, today:calendarDate(new Date(instant)), canReset:true,
      resetHistory:{total:revision, past30Days, hasUndatedResets:recorded < revision,
        averageIntervalMs:recorded > 1 ? (last - first) / (recorded - 1) : null, recent}};
  }
  async function* csv() {
    const {revision} = await current(store);
    yield 'reset_number,reset_at_utc\r\n';
    for await (const event of events(revision)) yield `${event.reset_number},${event.reset_at_utc}\r\n`;
  }
  async function click(token) {
    if (token !== null && (typeof token !== 'string' || !/^[0-9a-f]{32}\.[0-9a-f]{32}$/.test(token)))
      throw Object.assign(Error('invalid_confirmation'), {status:400});
    const {revision} = await current(store);
    const [id, proof] = token?.split('.') ?? [secret()];
    const key = `confirmations/${id}`;
    const old = token && await store.get(key);
    const instant = now();
    if (token && (!old || old.value.proof !== digest(proof) || old.value.expires <= instant || old.value.revision !== revision))
      throw expired();
    const count = (old?.value.count ?? 0) + 1;
    if (count === 5) {
      const number = revision + 1;
      if (!await store.put(resetKey(number), {reset_number:number,reset_at_utc:new Date(instant).toISOString()})) throw expired();
      return summary();
    }
    const next = secret();
    if (!await store.put(key, {count,revision,expires:instant + 30_000,proof:digest(next)}, old?.etag)) throw expired();
    return {token:`${id}.${next}`,remaining:5-count};
  }
  return {click, summary, csv};
}
