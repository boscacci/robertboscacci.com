import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import { verifyModelsRelease } from '../scripts/models-release.mjs';

const tag = 'models/v1.6.0';
const commit = 'a'.repeat(40);
const updater = Buffer.from('dev-tested updater package');
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const record = {
  tag,
  commit,
  lambdaSha256: sha256(updater),
  dev: { checkedAt: '2026-12-31T22:35:08.466Z' },
  approval: {
    target: 'production',
    instruction: 'Promote this release to production',
    recordedAt: '2026-12-31T23:09:18Z',
  },
};
function inputs(value = record) {
  const recordBytes = Buffer.from(JSON.stringify(value));
  return { tag, commit, recordBytes, recordSha256: sha256(recordBytes), updater, now: Date.parse('2026-12-31T23:10:00Z') };
}

test('production accepts the tagged, approved dev package', () => {
  assert.deepEqual(verifyModelsRelease(inputs()), record);
});

test('production rejects a replaced approval record or updater package', () => {
  const changed = inputs({ ...record, approval: { ...record.approval, instruction: 'Rewritten' } });
  assert.throws(() => verifyModelsRelease({ ...changed, recordSha256: inputs().recordSha256 }), /record checksum/);
  assert.throws(() => verifyModelsRelease({ ...inputs(), updater: Buffer.from('rebuilt updater') }), /updater checksum/);
});

test('production rejects approval for a different release or target', () => {
  assert.throws(() => verifyModelsRelease(inputs({ ...record, tag: 'models/v1.6.1' })), /release tag/);
  assert.throws(() => verifyModelsRelease(inputs({ ...record, commit: 'b'.repeat(40) })), /release commit/);
  assert.throws(() => verifyModelsRelease(inputs({ ...record, approval: { ...record.approval, target: 'dev' } })), /target/);
});

test('production requires an explicit approval after the dev verification', () => {
  assert.throws(() => verifyModelsRelease(inputs({ ...record, approval: null })), /target/);
  assert.throws(() => verifyModelsRelease(inputs({ ...record, approval: { ...record.approval, instruction: ' ' } })), /instruction/);
  for (const recordedAt of ['invalid', '2026-12-31T22:30:00Z', '2026-12-31T23:11:00Z']) {
    assert.throws(() => verifyModelsRelease(inputs({ ...record, approval: { ...record.approval, recordedAt } })), /approval time/);
  }
});
