/// <reference types="vite/client" />
/**
 * A page's line to the server: one WebSocket, reconnecting when it drops.
 * Each view arrives with `live`: false for the first view after a
 * (re)connect, which the page draws still; true for every view after it,
 * which the page may animate. So a reload never replays motion.
 * Admin sends the admin key when it has one; a 4401 close means the server
 * refused it, so the link stops and says so instead of retrying. Each view
 * carries the server's time, kept as an offset for `serverNow()`.
 *
 * Link health: a phone can leave a socket hanging after it wakes,
 * neither open nor closed, or open but dead. So a connect attempt gets a few
 * seconds; an open link pings the server and is dropped when it goes quiet;
 * and the page checks the link at once when it is shown again, comes back
 * online or gets focus. A dropped link reconnects straight away.
 */
import type { ClientMessage, ServerMessage } from '../server/http';
import type { SetPreview } from '../server/session';
import type { PastDetail } from '../shared/past';
import type { AdminView, GameView } from '../shared/views';

export type Role = 'admin' | 'game';
export type Status = 'connecting' | 'open' | 'closed';
type ViewOf<R extends Role> = R extends 'admin' ? AdminView : GameView;

export interface SocketHandlers<R extends Role> {
  onView: (view: ViewOf<R>, live: boolean) => void;
  onStatus?: (status: Status) => void;
  onRejected?: (reason: string) => void;
  /** The server refused the admin key (or there was none); the link has stopped. */
  onKeyRefused?: () => void;
  /** A question set for admin's preview, after a `previewSet` or an `editSet`. */
  onPreview?: (preview: SetPreview) => void;
  /** A new guest's key, after an `openGuest`; sent once. */
  onGuestKey?: (key: string) => void;
  /** A played Test, after a `pastTest`. */
  onPastTest?: (detail: PastDetail) => void;
  /** The show window: admin pressed Test sound. */
  onTestSound?: () => void;
  /** Admin: the show window just played a sound. */
  onPlayed?: () => void;
}

export interface ConnectOptions {
  /** The admin key, read when each connection opens. */
  key?: () => string | null;
}

export interface Link {
  send: (message: ClientMessage) => boolean;
  close: () => void;
}

/** The server's port when the page comes from Vite's dev server (src/server/index.ts DEFAULTS). */
const DEV_SERVER_PORT = 7777;
const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 5_000;
/** A connect attempt that hasn't opened by now is given up and tried again. */
export const CONNECT_TIMEOUT_MS = 3_000;
/** An open link pings this often. */
export const PING_MS = 5_000;
/** An open link that hears nothing for this long is dead. */
export const QUIET_MS = 12_000;
/** After the page is shown again, the link must answer a ping within this. */
const PROBE_MS = 3_000;
/** The close code for a refused admin key (KEY_REFUSED in src/server/http.ts; types only cross over). */
const KEY_REFUSED = 4401;

/** Server time minus this device's time, from the latest view. */
let clockOffsetMs = 0;

/** The server's clock as best this page knows it; timeouts count from this. */
export function serverNow(): number {
  return Date.now() + clockOffsetMs;
}

/** Same origin when the server serves the page; the local server's port under `npm run dev`. */
export function socketUrl(role: Role, where: Location = location, key: string | null = null): string {
  const proto = where.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = import.meta.env?.DEV ? `${where.hostname}:${DEV_SERVER_PORT}` : where.host;
  return `${proto}//${host}/ws?role=${role}${key ? `&key=${encodeURIComponent(key)}` : ''}${role === 'game' ? `&window=${windowId()}` : ''}`;
}

const WINDOW_KEY = 'qui7-window';
let ownId: string | null = null;

/** This game window's own id, the same after a reload, so the server knows the show window again (src/server/windows.ts). */
function windowId(): string {
  if (ownId) return ownId;
  try {
    ownId = sessionStorage.getItem(WINDOW_KEY);
  } catch {
    // Storage blocked: a new id each load.
  }
  ownId ??= `w-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
  try {
    sessionStorage.setItem(WINDOW_KEY, ownId);
  } catch {
    // As above.
  }
  return ownId;
}

export function connect<R extends Role>(role: R, handlers: SocketHandlers<R>, options: ConnectOptions = {}): Link {
  let ws: WebSocket | null = null;
  let retryMs = RETRY_MIN_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;
  /** When the open link last heard from the server. */
  let heard = 0;
  /** A ping that must be answered by this time, or 0. */
  let probeBy = 0;

  const later = (ms: number) => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      open();
    }, ms);
  };

  /** Gives up on a socket that hung or went quiet: forget it, close it, and connect again now. */
  const drop = (socket: WebSocket) => {
    if (ws !== socket || closed) return;
    ws = null;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    try {
      socket.close();
    } catch {
      // Already gone.
    }
    handlers.onStatus?.('closed');
    retryMs = RETRY_MIN_MS;
    later(0);
  };

  const ping = () => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: 'ping' }));
  };

  /** Runs every second: drops a link that hung while connecting, went quiet, or missed a probe. */
  const watch = setInterval(() => {
    const socket = ws;
    if (closed || !socket || socket.readyState !== WebSocket.OPEN) return;
    const now = Date.now();
    if (now - heard > QUIET_MS || (probeBy && now > probeBy)) drop(socket);
  }, 1_000);
  const pinger = setInterval(ping, PING_MS);

  /** The page is back in view, online or focused: check the link now instead of waiting. */
  const check = () => {
    if (closed) return;
    if (document.visibilityState === 'hidden') return;
    if (!ws) {
      // Waiting out a backoff: try at once.
      if (timer) later(0);
      return;
    }
    if (ws.readyState === WebSocket.OPEN) {
      probeBy = Date.now() + PROBE_MS;
      ping();
    }
  };
  const triggers = ['pageshow', 'online', 'focus'] as const;
  for (const t of triggers) addEventListener(t, check);
  document.addEventListener('visibilitychange', check);

  const open = () => {
    handlers.onStatus?.('connecting');
    let first = true;
    const socket = new WebSocket(socketUrl(role, location, options.key?.() ?? null));
    ws = socket;
    probeBy = 0;
    const giveUp = setTimeout(() => {
      if (socket.readyState === WebSocket.CONNECTING) drop(socket);
    }, CONNECT_TIMEOUT_MS);
    socket.onopen = () => {
      clearTimeout(giveUp);
      retryMs = RETRY_MIN_MS;
      heard = Date.now();
      handlers.onStatus?.('open');
    };
    socket.onmessage = (event) => {
      heard = Date.now();
      probeBy = 0;
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === 'pong') return;
      if (message.type === 'testSound') return handlers.onTestSound?.();
      if (message.type === 'played') return handlers.onPlayed?.();
      if (message.type === 'guestKey') return handlers.onGuestKey?.(message.key);
      if (message.type === 'pastTest') return handlers.onPastTest?.(message.detail);
      if (message.type === 'rejected') {
        handlers.onRejected?.(message.reason);
        return;
      }
      if (message.type === 'setPreview') {
        const { type: _, ...preview } = message;
        handlers.onPreview?.(preview);
        return;
      }
      if (message.type !== 'view' || message.role !== role) return;
      if (typeof message.now === 'number') clockOffsetMs = message.now - Date.now();
      handlers.onView(message.view as ViewOf<R>, !first);
      first = false;
    };
    socket.onclose = (event) => {
      clearTimeout(giveUp);
      if (ws !== socket) return;
      ws = null;
      if (closed) return;
      handlers.onStatus?.('closed');
      if (event.code === KEY_REFUSED) {
        stop();
        handlers.onKeyRefused?.();
        return;
      }
      later(retryMs);
      retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
    };
  };

  const stop = () => {
    closed = true;
    if (timer) clearTimeout(timer);
    clearInterval(watch);
    clearInterval(pinger);
    for (const t of triggers) removeEventListener(t, check);
    document.removeEventListener('visibilitychange', check);
  };

  open();
  return {
    send(message) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(message));
      return true;
    },
    close() {
      stop();
      ws?.close();
    },
  };
}
