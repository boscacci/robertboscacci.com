import { S3Client, PutObjectCommand } from '@aws-sdk/client-s3';
import { collect } from './leaderboard.mjs';

const s3 = new S3Client({});
// Anything that throws leaves yesterday's data.json online and trips the alarm.
export async function handler() {
  const data = await collect(), Body = JSON.stringify(data), ContentType = 'application/json';
  const put = (Key, CacheControl) => s3.send(new PutObjectCommand({ Bucket: process.env.BUCKET, Key, Body, ContentType, CacheControl }));
  await put(`snapshots/${data.checkedAt.slice(0, 10)}.json`, 'no-store');
  await put('site/data.json', 'public, max-age=300');
  console.log(JSON.stringify({ event: 'models_updated', release: data.release, models: data.models.length, settings: data.settings.length }));
  return { release: data.release, models: data.models.length, settings: data.settings.length };
}
