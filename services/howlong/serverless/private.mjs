import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export function authorize(method, path, headers, {owner,origin,host}) {
  if (headers['x-forwarded-host'] !== host) return 421;
  if (headers.origin && headers.origin !== origin) return 403;
  if (!['/api/counter','/api/reset','/api/reset-history.csv','/healthz'].includes(path)) return 404;
  if (method === 'OPTIONS' && headers.origin === origin) return 204;
  if (!owner || headers['tailscale-user-login'] !== owner) return 403;
  if (path === '/api/reset') return method === 'POST' && headers.origin === origin ? 200 : 403;
  return method === 'GET' ? 200 : 405;
}

export function privateServer(config, tracker, activity) {
  return createServer({requestTimeout:5000,maxHeaderSize:8192}, async (req,res) => {
    const start = Date.now();
    const send = (code, value) => {
      res.writeHead(code, {'Content-Type':'application/json'});
      res.end(JSON.stringify(value));
    };
    try {
      res.setHeader('Cache-Control','no-store');
      res.setHeader('X-Content-Type-Options','nosniff');
      if (req.headers.origin === config.origin) {
        res.setHeader('Access-Control-Allow-Origin',config.origin);
        res.setHeader('Vary','Origin');
        res.setHeader('Access-Control-Allow-Private-Network','true');
        res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers','Content-Type');
      }
      const status = authorize(req.method,req.url,req.headers,config);
      if (status !== 200) return send(status,{});
      activity();
      if (req.url === '/healthz') return send(200,{ok:true});
      if (req.url === '/api/counter') return send(200,await tracker.summary());
      if (req.url === '/api/reset-history.csv') {
        res.writeHead(200,{'Content-Type':'text/csv','Content-Disposition':'attachment; filename="howlong-resets.csv"'});
        return await pipeline(Readable.from(tracker.csv()),res);
      }
      if (req.headers['content-type'] !== 'application/json') return send(400,{});
      let body = '';
      for await (const part of req) {
        body += part;
        if (body.length > 256) return send(413,{});
      }
      let data;
      try { data = JSON.parse(body); } catch { return send(400,{}); }
      if (!await config.writesEnabled()) return send(503,{error:"migration_read_only"});
      const result = await tracker.click(data?.token);
      if (result.resetHistory) console.info(JSON.stringify({event:'reset_committed'}));
      send(200,result);
    } catch (error) {
      if (!res.headersSent) send(error.status ?? 503,{error:error.status === 409 ? 'confirmation_expired' : 'request_failed'});
      else res.destroy();
      if (!error.status) console.error(JSON.stringify({event:'owner_request_failed',type:error.name}));
    } finally {
      console.info(JSON.stringify({event:'owner_request',status:res.statusCode,ms:Date.now()-start}));
    }
  });
}

export function privateConfiguration(json) {
  return !Object.values(JSON.parse(json)?.AllowFunnel ?? {}).some(Boolean);
}

export async function listenPrivate(server, port = 4179) {
  await new Promise((resolve,reject) => {
    server.once('error',reject);
    server.listen(port,'127.0.0.1',resolve);
  });
  return 'http://127.0.0.1:'+server.address().port;
}
