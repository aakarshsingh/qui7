/**
 * Serves the pages (/admin, /game, /rules) and one WebSocket per page at
 * /ws?role=admin|game. Admin gets the full view (with the roster, question
 * sets and past Tests) and may send commands and roster edits; the game gets
 * the redacted view and may not. Upgrades from another
 * site's page are refused, so a web page the host visits can't drive admin.
 */
import { createServer, type IncomingMessage, type Server } from 'node:http';
import sirv from 'sirv';
import { WebSocketServer, type WebSocket } from 'ws';
import type { GameState } from '../shared/game/reducer';
import { adminView, gameView, type AdminView, type GameView } from '../shared/views';
import type { Role, Session } from './session';

/** Server → page. */
export type ServerMessage =
  | { type: 'view'; role: 'admin'; view: AdminView }
  | { type: 'view'; role: 'game'; view: GameView }
  | { type: 'rejected'; reason: string };

/** Page → server. A roster edit is a `RosterEdit` (src/server/store.ts), checked by the store. */
export type ClientMessage =
  | { type: 'command'; command: unknown }
  | { type: 'undo'; seq: number }
  | { type: 'roster'; edit: unknown };

/** Biggest message a page may send; commands are small. */
const MAX_MESSAGE_BYTES = 64 * 1024;

export interface HttpOptions {
  session: Session;
  /** Folder holding admin/, game/ and rules/ pages (built output, or src/ for the static rules page). */
  staticRoot: string;
  /** Origins allowed to open a socket, besides this server's own. */
  extraOrigins?: string[];
}

function roleOf(req: IncomingMessage): Role | null {
  const role = new URL(req.url ?? '/', 'http://localhost').searchParams.get('role');
  return role === 'admin' || role === 'game' ? role : null;
}

/** Same host and port as the server (127.0.0.1 or localhost), or listed; no Origin means a non-browser client. */
function originAllowed(req: IncomingMessage, extra: readonly string[]): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (extra.includes(origin)) return true;
  try {
    const o = new URL(origin);
    const host = req.headers.host ?? '';
    const port = host.split(':').at(-1);
    return (o.hostname === '127.0.0.1' || o.hostname === 'localhost') && o.port === port;
  } catch {
    return false;
  }
}

export function createHttp({ session, staticRoot, extraOrigins = [] }: HttpOptions): { server: Server; dropSockets: () => void } {
  const pages = sirv(staticRoot, { dev: true, etag: true, extensions: ['html'] });
  const server = createServer((req, res) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    pages(req, res, () => {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    });
  });

  const sockets = new Map<WebSocket, Role>();
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });

  const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));
  const viewFor = (role: Role, state: GameState): ServerMessage =>
    role === 'admin'
      ? { type: 'view', role, view: adminView(state, session.storeView()) }
      : { type: 'view', role, view: gameView(state, session.seriesRows()) };

  session.onChange((state, { storeOnly }) => {
    const messages = new Map<Role, string>();
    for (const [ws, role] of sockets) {
      if (storeOnly && role !== 'admin') continue;
      if (!messages.has(role)) messages.set(role, JSON.stringify(viewFor(role, state)));
      ws.send(messages.get(role)!);
    }
  });

  server.on('upgrade', (req, socket, head) => {
    const path = new URL(req.url ?? '/', 'http://localhost').pathname;
    const role = roleOf(req);
    if (path !== '/ws' || !role) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    if (!originAllowed(req, extraOrigins)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(ws, role);
      ws.on('close', () => sockets.delete(ws));
      ws.on('message', (data) => {
        let message: ClientMessage;
        try {
          message = JSON.parse(String(data)) as ClientMessage;
        } catch {
          send(ws, { type: 'rejected', reason: 'bad message' });
          return;
        }
        const outcome =
          message?.type === 'command'
            ? session.command(message.command, role)
            : message?.type === 'roster'
              ? session.roster(message.edit, role)
              : message?.type === 'undo'
                ? role === 'admin'
                  ? session.undo(message.seq)
                  : { ok: false as const, reason: 'only admin sends commands' }
                : { ok: false as const, reason: 'bad message' };
        if (!outcome.ok) send(ws, { type: 'rejected', reason: outcome.reason });
      });
      send(ws, viewFor(role, session.state));
    });
  });

  /** Drops every page connection; call before closing the server. */
  const dropSockets = () => {
    for (const ws of sockets.keys()) ws.terminate();
    sockets.clear();
    wss.close();
  };
  return { server, dropSockets };
}
