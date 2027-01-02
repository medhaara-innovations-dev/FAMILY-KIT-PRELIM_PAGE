// The document service refuses requests above a limit shared by all users. A refused request did nothing, so it is
// safe to send again after a pause.
const PAUSES = [500, 1000, 2000, 4000];

// A list of cards can ask for every document at once. Only this many reads run together; the others wait their turn,
// also while one of them pauses, so a busy service is not asked even more often.
const READS = 4;
let reading = 0;
const waiting = [];

function takeTurn(signal) {
  if (signal?.aborted) return Promise.reject(signal.reason);
  if (reading < READS) { reading += 1; return Promise.resolve(); }
  return new Promise((resolve, reject) => {
    const leave = () => { waiting.splice(waiting.indexOf(start), 1); reject(signal.reason); };
    const start = () => { signal?.removeEventListener("abort", leave); resolve(); };
    waiting.push(start);
    signal?.addEventListener("abort", leave, { once: true });
  });
}

function endTurn() {
  const next = waiting.shift();
  if (next) next(); // the turn passes on, so the number of reads stays the same
  else reading -= 1;
}

const pause = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener("abort", stop); resolve(); }, ms);
  signal?.addEventListener("abort", stop, { once: true });
});

/**
 * Sends a request, again after a growing pause while the service is busy (429).
 * readOnly: also when no answer could be read, because the browser hides a refused permission check (CORS preflight)
 * as a network error. A request that changes something is never repeated then, as it may have arrived.
 * `wait` is replaced in tests.
 */
export async function retryBusy(send, options = {}) {
  if (!options.readOnly) return sendUntilAccepted(send, options);
  await takeTurn(options.signal);
  try { return await sendUntilAccepted(send, options); } finally { endTurn(); }
}

async function sendUntilAccepted(send, { signal, readOnly = false, wait = pause }) {
  for (let attempt = 0; ; attempt += 1) {
    const last = attempt === PAUSES.length;
    try {
      const response = await send();
      if (response.status !== 429 || last) return response;
    } catch (error) {
      if (last || !readOnly || signal?.aborted || !(error instanceof TypeError) || globalThis.navigator?.onLine === false) throw error;
    }
    // A random part keeps many refused requests from all returning at the same moment.
    await wait(PAUSES[attempt] * (0.5 + Math.random()), signal);
  }
}
