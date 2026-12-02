import { createHash } from 'node:crypto';
import { S3Client, GetObjectCommand, PutObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';

export function s3Store(bucket, siteBucket) {
  const client = new S3Client({});
  const common = {ExpectedBucketOwner:'062008221187'};
  return {
    async get(Key) {
      try {
        const reply = await client.send(new GetObjectCommand({...common, Bucket:Key === 'site/api/counter' ? siteBucket : bucket, Key}));
        return {etag:reply.ETag, value:JSON.parse(await reply.Body.transformToString())};
      } catch (error) {
        if (error.name === 'NoSuchKey' || error.$metadata?.httpStatusCode === 404) return;
        throw error;
      }
    },
    async put(Key, value, etag) {
      const Body = JSON.stringify(value) + '\n';
      try {
        await client.send(new PutObjectCommand({...common,Bucket:Key === 'site/api/counter' ? siteBucket : bucket,Key,Body,ContentType:'application/json',
          CacheControl:'no-store',ChecksumSHA256:createHash('sha256').update(Body).digest('base64'),
          ...(etag ? {IfMatch:etag} : {IfNoneMatch:'*'})}));
        return true;
      } catch (error) {
        if ([409,412].includes(error.$metadata?.httpStatusCode)) return false;
        throw error;
      }
    },
    async *keys(Prefix, StartAfter) {
      let ContinuationToken;
      do {
        const page = await client.send(new ListObjectsV2Command({...common,Bucket:bucket,Prefix,StartAfter,ContinuationToken,MaxKeys:128}));
        for (const entry of page.Contents ?? []) yield entry.Key;
        ContinuationToken = page.NextContinuationToken;
      } while (ContinuationToken);
    },
  };
}
