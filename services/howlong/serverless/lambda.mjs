import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { promisify } from 'node:util';
import { setTimeout as sleep } from 'node:timers/promises';
import { SecretsManagerClient, GetSecretValueCommand, PutSecretValueCommand } from '@aws-sdk/client-secrets-manager';
import { createTracker, project } from './tracker.mjs';
import { privateServer, privateConfiguration, listenPrivate } from './private.mjs';
import { s3Store } from './store.mjs';

const exec = promisify(execFile);
const store = s3Store(process.env.BUCKET, process.env.SITE_BUCKET);
const config = {owner:process.env.OWNER, origin:process.env.ORIGIN, host:process.env.PRIVATE_HOST + ':8443',
  writesEnabled:async () => (await store.get('migration/serverless-writes.json'))?.value.enabled === true};
const secrets = new SecretsManagerClient({});
export async function projection() {
  await project(store);
  console.info(JSON.stringify({event:'projection_verified'}));
}

async function ownerWindow(prepare = false) {
  const started = Date.now();
  const dir = await mkdtemp('/tmp/howlong-');
  const socket = dir + '/tailscaled.sock';
  const env = {...process.env, HOME:dir, XDG_CONFIG_HOME:dir, TS_NO_LOGS_NO_SUPPORT:'true'};
  const cli = async (stage, ...args) => {
    try {return await exec('./tailscale',['--socket='+socket,...args],{timeout:stage === 'certificate' ? 90000 : 9000,env});}
    catch (error) {
      const message = String(error.stderr ?? '');
      const reasons = ['permission denied','access denied','read-only','not supported','not running',
        'unknown user','lookup','invalid','not found','not allowed','certificate','timed out','connection refused'];
      const reason = reasons.find(word => message.toLowerCase().includes(word)) ?? 'command_failed';
      throw Error(stage+'_'+reason.replace(/[^a-z]+/g,'_'));
    }
  };
  const SecretId = process.env.NODE_SECRET;
  const files = ['tailscaled.state','certs/acme-account.key.pem', ...['crt','key'].map(ext => 'certs/'+process.env.PRIVATE_HOST+'.'+ext)];
  let daemon, closed, server, loaded;
  let ready = false;
  try {
    const reply = await secrets.send(new GetSecretValueCommand({SecretId}));
    loaded = JSON.parse(reply.SecretString);
    if (!loaded[files[0]]) throw Error('node_state_missing');
    await mkdir(dir+'/certs',{mode:0o700});
    for (const file of files) if (loaded[file]) await writeFile(dir+'/'+file,Buffer.from(loaded[file],'base64'),{mode:0o600});
    daemon = spawn('./tailscaled',['--tun=userspace-networking','--port=0','--encrypt-state=false',
      '--no-logs-no-support','--statedir='+dir,'--socket='+socket],{stdio:'ignore',env});
    closed = once(daemon,'close');
    for (let i = 0; i < 35; i++) {
      if (daemon.exitCode !== null) throw Error('daemon_stopped');
      const status = await cli('status','status','--json').then(r=>JSON.parse(r.stdout)).catch(()=>null);
      if (status?.BackendState === 'Running' && status.Self.DNSName === process.env.PRIVATE_HOST+'.') {ready = true; break;}
      await sleep(250);
    }
    if (!ready) throw Error('node_identity_unavailable');
    if (!privateConfiguration((await cli('inspect','serve','status','--json')).stdout))
      throw Error('unexpected_public_ingress');
    if (prepare) {
      await cli('certificate','cert','--cert-file='+dir+'/issued.crt','--key-file='+dir+'/issued.key',process.env.PRIVATE_HOST);
      console.info(JSON.stringify({event:'node_certificate_ready'}));
      return;
    }
    let until = Date.now()+9000;
    server = privateServer(config, createTracker(store), () => {until = Date.now()+12000;});
    const target = await listenPrivate(server);
    await cli('configure','serve','--yes','--bg','--https=8443',target);
    console.info(JSON.stringify({event:'owner_window_ready',ms:Date.now()-started}));
    while (Date.now()<until && Date.now()-started<22000) await sleep(250);
  } finally {
    if (server) {server.closeAllConnections(); server.close();}
    try {
      if (daemon) {daemon.kill('SIGTERM'); await closed;}
      if (ready) {
        const updated = {};
        for (const file of files) {
          try { updated[file] = (await readFile(dir+'/'+file)).toString('base64'); }
          catch (err) {if (err.code !== 'ENOENT' || file === files[0]) throw err;}
        }
        if (files.some(f=>updated[f] !== loaded[f])) await secrets.send(new PutSecretValueCommand({SecretId,SecretString:JSON.stringify(updated)}));
      }
    } finally {await rm(dir,{recursive:true,force:true});}
  }
}

export async function wake(event) {
  // Only a direct IAM-authorized invoke can send this shape. API Gateway wraps the request body.
  if (event.operation === 'prepare-certificate' && !event.requestContext) {
    await ownerWindow(true);
    return {prepared:true};
  }
  if (event.requestContext?.http?.method !== 'POST' || event.rawPath !== '/api/wake' ||
      event.headers?.origin !== config.origin) return {statusCode:403};
  try {await ownerWindow(); return {statusCode:204};}
  catch (error) {
    console.error(JSON.stringify({event:'owner_window_failed',reason:/^[a-z_]+$/.test(error.message)?error.message:error.name,code:error.code,syscall:error.syscall}));
    throw Error('owner_window_failed');
  }
}
