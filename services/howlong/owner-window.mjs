// A public request can start the listener. Only the private HTTPS response authorizes controls.
export function ownerWindow({wake, origin}) {
  let lastWake = -Infinity;
  async function open() {
    if (Date.now() - lastWake < 3500) return;
    lastWake = Date.now();
    void fetch(wake, {method:'POST',cache:'no-store',signal:AbortSignal.timeout(29000)}).catch(()=>{});
  }
  async function probe(retry) {
    if (retry) await open();
    const deadline = Date.now() + (retry ? 16000 : 1800);
    do {
      try {
        const res = await fetch(origin+'/api/counter',{credentials:'omit',signal:AbortSignal.timeout(1800)});
        if (res.ok) return res.json();
        if (res.status === 403) return;
      } catch { /* Cold listeners and off-tailnet clients have no private route yet. */ }
      if (retry) await new Promise(resolve=>setTimeout(resolve,450));
    } while (retry && Date.now()<deadline);
  }
  return {probe,open};
}
