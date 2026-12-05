// Incoming HTTP for tests: the server under test calls back (subscription notifications, …) and the test reads
// what came. One listener per process, started on first use; each ctx.receiver() gets its own path /r/<uuid>.
//
// The server under test is usually in Docker, so the address it is given is http://host.docker.internal:<port>
// (Linux needs extra_hosts: host.docker.internal:host-gateway in the compose file). FHIRTONE_RECEIVER_URL replaces
// that base, e.g. a tunnel for a server in the cloud; FHIRTONE_RECEIVER_PORT fixes the port.

export interface Incoming {
  method: string;
  /** Path and query on the receiver, e.g. /r/7f3a…/Patient/1 */
  path: string;
  /** Lowercase names. */
  headers: Record<string, string>;
  /** Parsed JSON; null when the body is empty or not JSON (the raw text is in `text`). */
  body: unknown;
  text: string;
  /** Epoch ms when it arrived. */
  at: number;
}

export interface ReceiveOpts {
  /** @default 20000 */
  timeoutMs?: number;
}

export interface ReceiverOpts {
  /** HTTP status the receiver answers with, e.g. 500 to test the server's error handling. @default 200 */
  status?: number;
}

export interface Receiver {
  /** Where the server under test should send its requests. */
  readonly url: string;
  /** Everything received so far, oldest first. */
  readonly received: Incoming[];
  /** The next request not yet returned by next() or wait(); waits for it. */
  next(opts?: ReceiveOpts): Promise<Incoming>;
  /** The first request not yet returned for which `test` is true; requests it skips stay unread. */
  wait(test: (r: Incoming) => boolean, opts?: ReceiveOpts): Promise<Incoming>;
  /** Resolves when nothing new arrives for forMs; throws when something does. */
  none(opts: { forMs: number }): Promise<void>;
  /** Stop accepting requests: later ones get 404. */
  close(): void;
}

type Route = (req: Request) => Promise<Response>;
const routes = new Map<string, Route>();
let listener: ReturnType<typeof Bun.serve> | undefined;

function listen() {
  if (listener) return listener;
  listener = Bun.serve({
    hostname: "0.0.0.0",
    port: Number(process.env.FHIRTONE_RECEIVER_PORT ?? 0),
    async fetch(req) {
      const id = new URL(req.url).pathname.match(/^\/r\/([^/]+)/)?.[1];
      const route = id ? routes.get(id) : undefined;
      return route ? route(req) : new Response("no such receiver", { status: 404 });
    },
  });
  listener.unref();
  return listener;
}

/** The base the server under test is given: FHIRTONE_RECEIVER_URL, or host.docker.internal on the listener's port. */
export function receiverBase(): string {
  const port = listen().port;
  return process.env.FHIRTONE_RECEIVER_URL?.replace(/\/+$/, "") || `http://host.docker.internal:${port}`;
}

export function openReceiver(opts: ReceiverOpts & { onIncoming?: (x: Incoming) => void; signal?: AbortSignal } = {}): Receiver {
  const id = crypto.randomUUID();
  const url = `${receiverBase()}/r/${id}`;
  const received: Incoming[] = [];
  const read = new Set<number>();
  const waiters = new Set<() => void>();
  const wake = () => { for (const w of [...waiters]) w(); };

  routes.set(id, async req => {
    const u = new URL(req.url);
    const text = await req.text();
    let body: unknown = null;
    if (text.trim()) try { body = JSON.parse(text); } catch { body = null; }
    const x: Incoming = { method: req.method, path: u.pathname + u.search, headers: Object.fromEntries(req.headers), body, text, at: Date.now() };
    received.push(x);
    opts.onIncoming?.(x);
    wake();
    return new Response(null, { status: opts.status ?? 200 });
  });

  const until = async (pick: () => Incoming | undefined, ms: number, what: string): Promise<Incoming> => {
    const deadline = Date.now() + ms;
    for (;;) {
      const hit = pick();
      if (hit) return hit;
      opts.signal?.throwIfAborted();
      const left = deadline - Date.now();
      if (left <= 0) throw new Error(`receiver: ${what} within ${ms} ms (${received.length} received)`);
      await new Promise<void>(resolve => {
        const done = () => { waiters.delete(done); clearTimeout(timer); resolve(); };
        const timer = setTimeout(done, Math.min(left, 1000));
        waiters.add(done);
      });
    }
  };
  const first = (test: (r: Incoming) => boolean) => () => {
    const i = received.findIndex((r, n) => !read.has(n) && test(r));
    if (i < 0) return undefined;
    read.add(i);
    return received[i];
  };

  return {
    url,
    received,
    next: (o = {}) => until(first(() => true), o.timeoutMs ?? 20_000, "no request"),
    wait: (test, o = {}) => until(first(test), o.timeoutMs ?? 20_000, "no matching request"),
    async none({ forMs }) {
      const n = received.length;
      await Bun.sleep(forMs);
      const x = received[n];
      if (x) throw new Error(`receiver: expected nothing for ${forMs} ms, got ${x.method} ${x.path}`);
    },
    close() { routes.delete(id); wake(); },
  };
}
