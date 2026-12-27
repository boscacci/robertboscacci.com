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

const windowMs = 30 * 86400000;

// Statistics that do not depend on the reader's clock. `window` lists the resets within 30 days
// of the latest one, so a reader can count the past 30 days against its own clock.
async function history(store, revision) {
  let recorded = 0, first = Infinity, last = -Infinity;
  const recent = [], window = [];
  for await (const key of store.keys('resets/')) {
    if (key > resetKey(revision)) break;
    const {reset_at_utc} = await readEvent(store, key);
    const at = Date.parse(reset_at_utc);
    recorded++;
    first = Math.min(first, at); last = Math.max(last, at);
    recent.unshift(reset_at_utc);
    if (recent.length > 10) recent.pop();
    window.push(reset_at_utc);
    while (last - Date.parse(window[0]) >= windowMs) window.shift();
  }
  return {total:revision, hasUndatedResets:recorded < revision,
    averageIntervalMs:recorded > 1 ? (last - first) / (recorded - 1) : null, recent, window};
}

export async function project(store) {
  for (let i = 0; i < 4; i++) {
    const old = await store.get(publicKey);
    const {start, revision} = await current(store);
    const value = {start, canReset:false, resetHistory:await history(store, revision)};
    if (JSON.stringify(old?.value) === JSON.stringify(value) || await store.put(publicKey, value, old?.etag)) return;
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
    const instant = now();
    const {window, recent, ...totals} = await history(store, revision);
    const past30Days = window.filter(at => instant >= Date.parse(at) && instant - Date.parse(at) < windowMs).length;
    return {start, today:calendarDate(new Date(instant)), canReset:true, resetHistory:{...totals, past30Days, recent}};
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
