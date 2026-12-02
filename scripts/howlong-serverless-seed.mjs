import { createReadStream } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { validDate } from '../services/howlong/calendar.mjs';
import { createTracker, baselineKey, resetKey, project } from '../services/howlong/serverless/tracker.mjs';
import { s3Store } from '../services/howlong/serverless/store.mjs';

const [mode, directory, bucket, siteBucket] = process.argv.slice(2);
const snapshot = JSON.parse(await readFile(directory+'/counter.json'));
const revision = snapshot.resetHistory?.total;
if (!validDate(snapshot.start) || !Number.isSafeInteger(revision) || revision < 0) throw Error('invalid_snapshot');
const hash = createHash('sha256').update(JSON.stringify({id:1,start:snapshot.start,revision}));
const store = s3Store(bucket,siteBucket);
async function putEqual(key, value) {
  const old = await store.get(key);
  if (!old && await store.put(key,value)) return;
  const existing = old ?? await store.get(key);
  if (JSON.stringify(existing?.value) !== JSON.stringify(value)) throw Error('archive_conflict');
}
const archiveKeys = store.keys('resets/')[Symbol.asyncIterator]();
let line = 0, previous = 0;
for await (const row of createInterface({input:createReadStream(directory+'/history.csv'),crlfDelay:Infinity})) {
  if (!line++) { if (row !== 'reset_number,reset_at_utc') throw Error('invalid_csv_header'); continue; }
  const [number,date,...extra] = row.split(',');
  const n = Number(number), timestamp = Date.parse(date);
  if (extra.length || !Number.isSafeInteger(n) || n <= previous || n > revision ||
      !Number.isFinite(timestamp) || new Date(timestamp).toISOString() !== date) throw Error('invalid_csv_row');
  hash.update('\n').update(JSON.stringify({revision:n,reset_at:timestamp}));
  if (mode === 'seed') await putEqual(resetKey(n),{reset_number:n,reset_at_utc:date});
  previous = n;
}
if (!line) throw Error('empty_csv');
const fingerprint = hash.digest('hex');
if (mode === 'fingerprint') console.log(fingerprint);
else if (mode === 'seed') {
  if (process.argv[6] !== fingerprint) throw Error('sqlite_fingerprint_mismatch');
  let count = 0;
  for await (const key of { [Symbol.asyncIterator]:()=>archiveKeys }) {
    if (!/^resets\/[0-9]{16}\.json$/.test(key) || ++count >= line) throw Error('unexpected_archive_rows');
  }
  if (count !== line-1) throw Error('archive_row_count_mismatch');
  await putEqual(baselineKey,{start:snapshot.start,revision});
  await project(store);
  const copy = await createTracker(store).summary();
  if (copy.start !== snapshot.start || copy.resetHistory.total !== revision ||
      copy.resetHistory.hasUndatedResets !== snapshot.resetHistory.hasUndatedResets ||
      JSON.stringify(copy.resetHistory.recent) !== JSON.stringify(snapshot.resetHistory.recent)) throw Error('summary_mismatch');
} else throw Error('invalid_mode');
