import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

export function verifyModelsRelease({ tag, commit, recordBytes, recordSha256, updater, now = Date.now() }) {
  assert.match(tag, /^models\/v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/);
  assert.match(commit, /^[a-f0-9]{40}$/);
  assert.ok(recordSha256 === sha256(recordBytes), 'The release record checksum differs from the annotated tag');
  const record = JSON.parse(recordBytes);
  assert.ok(record.tag === tag, 'Wrong release tag');
  assert.ok(record.commit === commit, 'Wrong release commit');
  assert.ok(record.lambdaSha256 === sha256(updater), 'Wrong updater checksum');
  assert.ok(record.approval?.target === 'production', 'Wrong approval target');
  assert.ok(typeof record.approval.instruction === 'string' && record.approval.instruction.trim(), 'Missing approval instruction');
  const checkedAt = Date.parse(record.dev?.checkedAt);
  const approvedAt = Date.parse(record.approval.recordedAt);
  assert.ok(Number.isFinite(checkedAt) && checkedAt <= approvedAt && approvedAt <= now, 'Invalid approval time');
  return record;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const [tag, commit, recordSha256, directory] = process.argv.slice(2);
    const recordBytes = readFileSync(join(directory, 'release.json'));
    const updater = readFileSync(join(directory, 'updater.zip'));
    const release = verifyModelsRelease({ tag, commit, recordSha256, recordBytes, updater });
    console.log(JSON.stringify({ event: 'models_release_verified', tag, commit, lambdaSha256: release.lambdaSha256 }));
  } catch {
    console.error('Model release verification failed. Check the tag, package checksum, dev result, and production approval.');
    process.exitCode = 1;
  }
}
