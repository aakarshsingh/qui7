/// <reference types="vite/client" />
/**
 * A page's line to the server: one WebSocket, reconnecting when it drops.
 * Each view arrives with `live`: false for the first view after a
 * (re)connect, which the page draws still; true for every view after it,
 * which the page may animate. So a reload never replays motion.
 * Admin sends the admin key when it has one; a 4401 close means the server
 * refused it, so the link stops and says so instead of retrying. Each view
 * carries the server's time, kept as an offset for `serverNow()`.
 */
import type { ClientMessage, ServerMessage } from '../server/http';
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
  return `${proto}//${host}/ws?role=${role}${key ? `&key=${encodeURIComponent(key)}` : ''}`;
}

export function connect<R extends Role>(role: R, handlers: SocketHandlers<R>, options: ConnectOptions = {}): Link {
  let ws: WebSocket | null = null;
  let retryMs = RETRY_MIN_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const open = () => {
    handlers.onStatus?.('connecting');
    let first = true;
    const socket = new WebSocket(socketUrl(role, location, options.key?.() ?? null));
    ws = socket;
    socket.onopen = () => {
      retryMs = RETRY_MIN_MS;
      handlers.onStatus?.('open');
    };
    socket.onmessage = (event) => {
      let message: ServerMessage;
      try {
        message = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      if (message.type === 'rejected') {
        handlers.onRejected?.(message.reason);
        return;
      }
      if (message.type !== 'view' || message.role !== role) return;
      if (typeof message.now === 'number') clockOffsetMs = message.now - Date.now();
      handlers.onView(message.view as ViewOf<R>, !first);
      first = false;
    };
    socket.onclose = (event) => {
      if (ws === socket) ws = null;
      if (closed) return;
      handlers.onStatus?.('closed');
      if (event.code === KEY_REFUSED) {
        closed = true;
        handlers.onKeyRefused?.();
        return;
      }
      timer = setTimeout(open, retryMs);
      retryMs = Math.min(RETRY_MAX_MS, retryMs * 2);
    };
  };

  open();
  return {
    send(message) {
      if (!ws || ws.readyState !== WebSocket.OPEN) return false;
      ws.send(JSON.stringify(message));
      return true;
    },
    close() {
      closed = true;
      if (timer) clearTimeout(timer);
      ws?.close();
    },
  };
}
