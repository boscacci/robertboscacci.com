import { calendarDate, counterTimeZone, elapsed, intervalLabel, resetsWithin30Days } from './calendar.mjs';

const counter = document.querySelector('#elapsed');
const since = document.querySelector('#since');
const status = document.querySelector('#counter-status');
const reset = document.querySelector('#reset');
const button = document.querySelector('#reset-button');
const label = document.querySelector('#reset-label');
const hint = document.querySelector('#reset-status');
const history = document.querySelector('#reset-history');
const historyRecent = document.querySelector('#reset-recent');
const historyTotal = document.querySelector('#reset-total');
const historyAverage = document.querySelector('#reset-average');
const historyNote = document.querySelector('#history-note');
const historyList = document.querySelector('#reset-timestamps');
const historyEmpty = document.querySelector('#history-empty');
const historyDownload = document.querySelector('#history-download');
const dots = [...button.querySelectorAll('.steps i')];
const motion = matchMedia('(prefers-reduced-motion: reduce)');
const dateLabel = new Intl.DateTimeFormat('en', { dateStyle: 'full', timeZone: 'UTC' });
const resetDateLabel = new Intl.DateTimeFormat('en', {
  timeZone: counterTimeZone, year: 'numeric', month: 'short', day: 'numeric',
  hour: 'numeric', minute: '2-digit', second: '2-digit', timeZoneName: 'short',
});
const numberLabel = new Intl.NumberFormat('en');
let token = null;
let expiry;
let remaining = dots.length;
let queued = 0;
let busy = false;
let refreshing = false;
let version = 0;
let previous;
let previousTimestamps;
let apiOrigin;
let ownerOrigin;
let readOrigin;
let windowClient;
let discover = true;
let previouslyOwner = false;
let lastOwnerHistory;
let nextDiscovery = 0;

function displayHistory({ past30Days, window, total, hasUndatedResets, averageIntervalMs, recent }, canReset) {
  // The public snapshot lists recent resets instead of a count, which would go stale between resets.
  historyRecent.textContent = numberLabel.format(past30Days ?? resetsWithin30Days(window, Date.now()));
  historyTotal.textContent = numberLabel.format(total);
  historyAverage.textContent = intervalLabel(averageIntervalMs);
  historyNote.hidden = !hasUndatedResets;
  historyDownload.hidden = !canReset || !recent;
  historyEmpty.hidden = !recent || recent.length > 0;
  historyList.hidden = !recent?.length;
  const timestamps = recent?.join(' ');
  if (timestamps === previousTimestamps) return;
  previousTimestamps = timestamps;
  historyList.replaceChildren(...(recent ?? []).map(timestamp => {
    const item = document.createElement('li');
    const time = document.createElement('time');
    time.dateTime = timestamp;
    time.textContent = resetDateLabel.format(new Date(timestamp));
    item.append(time);
    return item;
  }));
}

function display({ start, today, canReset, resetHistory }) {
  status.hidden = true;
  reset.hidden = !canReset;
  history.hidden = !resetHistory;
  if (!history.hidden) displayHistory(resetHistory, canReset);
  if (previous?.start === start && previous.today === today) return;
  previous = { start, today };
  const started = document.createElement('time');
  started.dateTime = start;
  started.textContent = dateLabel.format(new Date(`${start}T00:00:00Z`));
  since.replaceChildren('Since ', started);
  counter.replaceChildren(...elapsed(start, today).map(([value, unit]) => {
    const tile = document.createElement('div');
    tile.className = 'unit';
    const number = document.createElement('strong');
    number.textContent = numberLabel.format(value);
    const name = document.createElement('span');
    name.textContent = value === 1 ? unit : `${unit}s`;
    tile.append(number, name);
    return tile;
  }));
}

function progress(left, message) {
  label.textContent = left === 0 ? 'Resetting…' : left === 1 ? 'Confirm reset' : 'Reset to today';
  button.toggleAttribute('data-final', left <= 1);
  button.setAttribute('aria-disabled', String(left === 0));
  dots.forEach((dot, index) => dot.toggleAttribute('data-filled', index < dots.length - left));
  hint.textContent = message;
}

function clearConfirmation(message) {
  clearTimeout(expiry);
  token = null;
  remaining = dots.length;
  queued = 0;
  progress(remaining, message);
}

async function refresh() {
  if (busy || refreshing) return;
  const stamp = version;
  refreshing = true;
  try {
    if (readOrigin === undefined) {
      const config = await fetch('/runtime.json', { signal: AbortSignal.timeout(6000) });
      if (!config.ok) throw new Error('configuration_unavailable');
      const runtime = await config.json();
      ({ apiOrigin: readOrigin, ownerOrigin } = runtime);
      if (runtime.wake) {
        const {ownerWindow} = await import('./owner-window.mjs');
        windowClient = ownerWindow({wake:runtime.wake, origin:ownerOrigin});
      }
      apiOrigin = readOrigin;
      historyDownload.href = `${apiOrigin}/api/reset-history.csv`;
    }
    const response = await fetch(`${readOrigin}/api/counter`, { signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error('counter_unavailable');
    const data = await response.json();
    if (windowClient) data.today = calendarDate(new Date());
    if (stamp !== version) return;
    if (!ownerOrigin) return display(data);
    if (!previous || (windowClient && !previouslyOwner)) display(data);
    if (windowClient) {
      if (!discover && Date.now() < nextDiscovery) {
        return display(previouslyOwner ? {...data,canReset:true,resetHistory:lastOwnerHistory} : data);
      }
      discover = false;
      const owner = await windowClient.probe(true);
      if (stamp !== version) return;
      previouslyOwner = Boolean(owner?.canReset);
      lastOwnerHistory = owner?.resetHistory;
      nextDiscovery = previouslyOwner ? Date.now()+45_000 : Infinity;
      apiOrigin = previouslyOwner ? ownerOrigin : readOrigin;
      historyDownload.href = apiOrigin+'/api/reset-history.csv';
      if (!previouslyOwner && token) clearConfirmation('');
      return display(previouslyOwner ? owner : data);
    }
    let snapshot = data;
    try {
      const privateResponse = await fetch(`${ownerOrigin}/api/counter`, {
        credentials: 'omit', signal: AbortSignal.timeout(3000),
      });
      if (privateResponse.ok) {
        const privateData = await privateResponse.json();
        if (privateData.canReset) snapshot = privateData;
      }
    } catch {
      // Off-tailnet devices use the public counter.
    }
    if (stamp !== version) return;
    apiOrigin = snapshot.canReset ? ownerOrigin : readOrigin;
    historyDownload.href = `${apiOrigin}/api/reset-history.csv`;
    if (!snapshot.canReset && token) clearConfirmation('');
    display(snapshot);
  } catch {
    if (stamp !== version) return;
    if (!previous) counter.replaceChildren();
    status.textContent = 'The counter is temporarily unavailable. Retrying shortly.';
    status.hidden = false;
    reset.hidden = true;
    history.hidden = true;
  } finally {
    refreshing = false;
  }
}

async function sendConfirmations() {
  busy = true;
  try {
    if (windowClient && !(await windowClient.probe(true))?.canReset) {
      previouslyOwner = false;
      discover = true;
      clearConfirmation('Reconnect to Tailscale to reset.');
      return;
    }
    // Each confirmation consumes the token returned by the previous one.
    while (queued) {
      if (windowClient) await windowClient.open();
      const response = await fetch(`${apiOrigin}/api/reset`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }), signal: AbortSignal.timeout(6000),
      });
      if (response.status === 409) {
        clearConfirmation('Confirmation expired. Click five times to start again.');
        return;
      }
      if (!response.ok) throw new Error('reset_unavailable');
      const data = await response.json();
      if (!data.token) {
        if (windowClient) lastOwnerHistory = data.resetHistory;
        display(data);
        clearConfirmation('Counter reset to today for everyone.');
        return;
      }
      token = data.token;
      remaining = data.remaining;
      queued--;
    }
    expiry = setTimeout(() => clearConfirmation('Confirmation expired. Click five times to start again.'), 30_000);
  } catch {
    clearConfirmation('Connection interrupted. Checking the counter.');
  } finally {
    busy = false;
    void refresh();
  }
}

button.addEventListener('keydown', event => {
  if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
});
button.addEventListener('click', event => {
  if (reset.hidden || queued >= remaining) return;
  clearTimeout(expiry);
  version++;
  const left = remaining - ++queued;
  progress(left, left === 0 ? 'Saving the reset…' : left === 1
    ? 'One more click resets the counter for everyone.'
    : `${left} more clicks to reset for everyone.`);
  if (!busy) void sendConfirmations();
  if (event.pointerType === 'touch') navigator.vibrate?.(left === 0 ? 28 : 12);
  if (!motion.matches) dots[dots.length - left - 1].animate?.(
    [{ transform: 'scale(.6)' }, { transform: 'scale(1.22)', offset: .55 }, { transform: 'scale(1)' }],
    { duration: 155, easing: 'ease-out' },
  );
});

void refresh();
setInterval(() => { if (!document.hidden) void refresh(); }, 10_000);
historyDownload.addEventListener('click', async event => {
  if (!windowClient) return;
  event.preventDefault();
  if ((await windowClient.probe(true))?.canReset) location.assign(historyDownload.href);
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) { discover = true; void refresh(); }
});
