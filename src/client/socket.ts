/// <reference types="vite/client" />
/**
 * A page's line to the server: one WebSocket, reconnecting when it drops.
 * Each view arrives with `live`: false for the first view after a
 * (re)connect, which the page draws still; true for every view after it,
 * which the page may animate. So a reload never replays motion.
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
}

export interface Link {
  send: (message: ClientMessage) => boolean;
  close: () => void;
}

/** The server's port when the page comes from Vite's dev server (src/server/index.ts DEFAULTS). */
const DEV_SERVER_PORT = 7777;
const RETRY_MIN_MS = 500;
const RETRY_MAX_MS = 5_000;

/** Same origin when the server serves the page; the local server's port under `npm run dev`. */
export function socketUrl(role: Role, where: Location = location): string {
  const proto = where.protocol === 'https:' ? 'wss:' : 'ws:';
  const host = import.meta.env?.DEV ? `${where.hostname}:${DEV_SERVER_PORT}` : where.host;
  return `${proto}//${host}/ws?role=${role}`;
}

export function connect<R extends Role>(role: R, handlers: SocketHandlers<R>): Link {
  let ws: WebSocket | null = null;
  let retryMs = RETRY_MIN_MS;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let closed = false;

  const open = () => {
    handlers.onStatus?.('connecting');
    let first = true;
    const socket = new WebSocket(socketUrl(role));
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
      handlers.onView(message.view as ViewOf<R>, !first);
      first = false;
    };
    socket.onclose = () => {
      if (ws === socket) ws = null;
      if (closed) return;
      handlers.onStatus?.('closed');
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
