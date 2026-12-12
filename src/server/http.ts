/**
 * Serves the pages (/admin, /game, /rules) and one WebSocket per page at
 * /ws?role=admin|game. Admin gets the full view (with the roster, question
 * sets and past Tests) and may send commands and roster edits; the game gets
 * the redacted view and may not. Upgrades from another
 * site's page are refused, so a web page the host visits can't drive admin.
 * When the server has an admin key (LAN mode or hosted), an admin socket must
 * carry it (`&key=…`): without it the server sends nothing and closes with
 * 4401. Every view message carries the server's time, `now`.
 * POST /api/sets uploads a question set (JSON `{ name, set }`, up to 1 MB),
 * with the admin key in the `x-qui7-admin-key` header when the server has one.
 * It is checked by the shared schema and saved to the data folder; a refusal
 * names the over and field, never an answer. When a family played twice is the
 * only problem the answer is 409 with `repeat: true`: the host may send the set
 * again with `allowRepeats: true` in it. Admin pages get the new list.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import sirv from 'sirv';
import { WebSocketServer, type WebSocket } from 'ws';
import type { GameState } from '../shared/game/reducer';
import { adminView, gameView, type AdminView, type GameView, type GameSound } from '../shared/views';
import { keyMatches } from './access';
import type { Role, Session, SetPreview } from './session';
import { saveSet } from './sets';

/** Server → page. */
export type ServerMessage =
  | { type: 'view'; role: 'admin'; view: AdminView; now: number }
  | { type: 'view'; role: 'game'; view: GameView; now: number }
  | { type: 'rejected'; reason: string }
  /** The answer to a page's `ping`: the link is alive. */
  | { type: 'pong' }
  /** A question set for admin's preview, sent only to the admin page that asked or edited. */
  | ({ type: 'setPreview' } & SetPreview);

/** Page → server. A roster edit is a `RosterEdit` (src/server/store.ts), checked by the store. */
export type ClientMessage =
  | { type: 'command'; command: unknown }
  | { type: 'undo'; seq: number }
  | { type: 'roster'; edit: unknown }
  /** Delete an uploaded question set (admin, setup only); it moves to data/backups/sets/. */
  | { type: 'removeSet'; setId: string }
  /** A set's overs and Super Ball for admin's preview (admin, setup only); answered with `setPreview`. */
  | { type: 'previewSet'; setId: string }
  /** New question text and small print for one over, by theme, or `superBall` (admin, setup only; uploaded sets). */
  | { type: 'editSet'; setId: string; part: string; text: string; smallPrint: string }
  /** Any page may ping; the server answers `pong` at once. */
  | { type: 'ping' }
  /** The game window's sound, for admin to show (T13); never in the event log. */
  | { type: 'sound'; state: SoundState }
  /** Admin's sound switch (T24); kept in the store, never in the event log. */
  | { type: 'setSound'; on: boolean }
  /** The next Test, or this one discarded (T25): admin only, at the current seq, outside the event log. */
  | { type: 'newTest'; seq: number };

/** A game window's sound: off, on, or on but blocked by the browser. */
export type SoundState = 'on' | 'off' | 'blocked';
const SOUND_STATES: readonly string[] = ['on', 'off', 'blocked'];

/** Biggest message a page may send; commands are small. */
const MAX_MESSAGE_BYTES = 64 * 1024;

/** Close code for an admin socket without the right key; the page asks for it rather than retrying. */
export const KEY_REFUSED = 4401;

/** Where admin uploads a question set, and the header carrying the admin key. */
export const UPLOAD_PATH = '/api/sets';
export const KEY_HEADER = 'x-qui7-admin-key';
/** Biggest question set upload; a whole set is far bigger than a command. */
export const MAX_UPLOAD_BYTES = 1024 * 1024;

export interface HttpOptions {
  session: Session;
  /** Folder holding admin/, game/ and rules/ pages (built output, or src/ for the static rules page). */
  staticRoot: string;
  /** Origins allowed to open a socket, besides this server's own. */
  extraOrigins?: string[];
  /** Needed on admin sockets when set (LAN mode or hosted); null or absent on the laptop alone. */
  adminKey?: string | null;
  /** Where uploaded question sets are saved (the data folder's tests/); no uploads without it. */
  uploadDir?: string | null;
}

function roleOf(req: IncomingMessage): Role | null {
  const role = new URL(req.url ?? '/', 'http://localhost').searchParams.get('role');
  return role === 'admin' || role === 'game' ? role : null;
}

/**
 * Same host and port as the server (127.0.0.1 or localhost), or listed; no
 * Origin means a non-browser client. With an admin key the page's own host
 * also counts (a LAN address or a hosted domain); without one it doesn't, so a
 * site whose name points at the laptop still can't reach a keyless admin.
 */
function originAllowed(req: IncomingMessage, extra: readonly string[], keyed: boolean): boolean {
  const origin = req.headers.origin;
  if (!origin) return true;
  if (extra.includes(origin)) return true;
  try {
    const o = new URL(origin);
    const host = req.headers.host ?? '';
    if (keyed && o.host === host) return true;
    const port = host.split(':').at(-1);
    return (o.hostname === '127.0.0.1' || o.hostname === 'localhost') && o.port === port;
  } catch {
    return false;
  }
}

export function createHttp({
  session,
  staticRoot,
  extraOrigins = [],
  adminKey = null,
  uploadDir = null,
}: HttpOptions): { server: Server; dropSockets: () => void } {
  const pages = sirv(staticRoot, { dev: true, etag: true, extensions: ['html'] });
  const server = createServer((req, res) => {
    if (new URL(req.url ?? '/', 'http://localhost').pathname === UPLOAD_PATH) {
      uploadSet(req, res);
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405).end();
      return;
    }
    pages(req, res, () => {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found');
    });
  });

  const sockets = new Map<WebSocket, Role>();
  /** Each game window's sound, as it last said. */
  const sounds = new Map<WebSocket, SoundState>();
  /** What admin shows: any window on is on; else any blocked is blocked; else off; none with no game window. */
  const gameSound = (): GameSound => {
    const all = [...sounds.values()];
    if (all.length === 0) return 'none';
    return all.includes('on') ? 'on' : all.includes('blocked') ? 'blocked' : 'off';
  };
  const toAdmins = () => {
    const fresh = JSON.stringify(viewFor('admin', session.state));
    for (const [ws, role] of sockets) if (role === 'admin') ws.send(fresh);
  };
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  // A socket's or the server's error must never reach the process: anyone with the game link can send a bad frame (pentest 2026-12-10).
  wss.on('error', () => {});

  const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));
  const viewFor = (role: Role, state: GameState): ServerMessage =>
    role === 'admin'
      ? { type: 'view', role, view: adminView(state, session.storeView(), session.heldLabel(), session.turnSince(), gameSound(), session.soundOn(), session.undoable()), now: Date.now() }
      : { type: 'view', role, view: gameView(state, session.seriesRows(), session.soundOn()), now: Date.now() };

  const reply = (res: ServerResponse, status: number, body: Record<string, unknown>) =>
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

  /**
   * POST /api/sets: checks the site, the key, the type and the size, then the set itself.
   * A page opened as a file (the corpus selector, origin "null") may send one too, but only
   * to a server with an admin key, and only with that key; it is told the outcome (CORS).
   */
  function uploadSet(req: IncomingMessage, res: ServerResponse) {
    const fromFile = req.headers.origin === 'null' && adminKey !== null;
    if (fromFile) res.setHeader('access-control-allow-origin', 'null');
    if (req.method === 'OPTIONS' && fromFile) {
      res
        .writeHead(204, { 'access-control-allow-methods': 'POST', 'access-control-allow-headers': `content-type, ${KEY_HEADER}`, 'access-control-max-age': '600' })
        .end();
      return;
    }
    if (!fromFile && !originAllowed(req, extraOrigins, adminKey !== null)) return reply(res, 403, { ok: false, reason: 'another site' });
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end();
      return;
    }
    const given = req.headers[KEY_HEADER];
    if (adminKey !== null && !keyMatches(adminKey, typeof given === 'string' ? given : null)) {
      return reply(res, 401, { ok: false, reason: 'key refused' });
    }
    if (!uploadDir) return reply(res, 404, { ok: false, reason: 'this server takes no uploads' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) {
      return reply(res, 415, { ok: false, reason: 'send the set as application/json' });
    }
    // Too big to read out: refused at once. Anything smaller is read to its end first (below), since
    // closing while it is still being sent can drop the connection before the reason arrives.
    if (Number(req.headers['content-length'] ?? 0) > 4 * MAX_UPLOAD_BYTES) {
      res.setHeader('connection', 'close');
      return reply(res, 413, { ok: false, reason: 'the set is over 1 MB' });
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size <= MAX_UPLOAD_BYTES) chunks.push(chunk);
      else if (size > 4 * MAX_UPLOAD_BYTES) req.destroy();
    });
    req.on('error', () => res.destroy());
    req.on('end', () => {
      if (size > MAX_UPLOAD_BYTES) return reply(res, 413, { ok: false, reason: 'the set is over 1 MB' });
      let body: { name?: unknown; set?: unknown };
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reply(res, 400, { ok: false, problems: ['not valid JSON'] });
      }
      const outcome = saveSet(uploadDir, body?.name, body?.set);
      if (!outcome.ok && outcome.repeat) return reply(res, 409, { ok: false, repeat: true, problems: outcome.problems });
      if (!outcome.ok) return reply(res, 400, { ok: false, problems: outcome.problems });
      reply(res, 200, { ok: true, id: outcome.id });
      toAdmins();
    });
  }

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
    if (!originAllowed(req, extraOrigins, adminKey !== null)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const key = new URL(req.url ?? '/', 'http://localhost').searchParams.get('key');
    if (role === 'admin' && adminKey !== null && !keyMatches(adminKey, key)) {
      // Completing the upgrade lets the page read the close code and ask for the key.
      wss.handleUpgrade(req, socket, head, (ws) => ws.close(KEY_REFUSED, 'key refused'));
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(ws, role);
      if (role === 'game') {
        sounds.set(ws, 'off');
        toAdmins();
      }
      // Too big, or not a WebSocket frame: drop that page, keep the night (pentest 2026-12-10).
      ws.on('error', () => ws.terminate());
      ws.on('close', () => {
        sockets.delete(ws);
        if (sounds.delete(ws)) toAdmins();
      });
      ws.on('message', (data) => {
        let message: ClientMessage;
        try {
          message = JSON.parse(String(data)) as ClientMessage;
        } catch {
          send(ws, { type: 'rejected', reason: 'bad message' });
          return;
        }
        if (message?.type === 'ping') return send(ws, { type: 'pong' });
        if (message?.type === 'sound') {
          if (role !== 'game' || !SOUND_STATES.includes(message.state)) return send(ws, { type: 'rejected', reason: 'bad message' });
          if (sounds.get(ws) !== message.state) {
            sounds.set(ws, message.state);
            toAdmins();
          }
          return;
        }
        const outcome =
          message?.type === 'command'
            ? session.command(message.command, role)
            : message?.type === 'roster'
              ? session.roster(message.edit, role)
              : message?.type === 'removeSet'
                ? session.removeSet(message.setId, role)
                : message?.type === 'previewSet'
                  ? session.previewSet(message.setId, role)
                  : message?.type === 'editSet'
                    ? session.editSet(message, role)
                    : message?.type === 'setSound'
                      ? session.setSound(message.on, role)
                      : message?.type === 'newTest'
                        ? session.newTest(message.seq, role)
                        : message?.type === 'undo'
                          ? role === 'admin'
                            ? session.undo(message.seq)
                            : { ok: false as const, reason: 'only admin sends commands' }
                          : { ok: false as const, reason: 'bad message' };
        if (!outcome.ok) send(ws, { type: 'rejected', reason: outcome.reason });
        else if ('preview' in outcome && outcome.preview) send(ws, { type: 'setPreview', ...(outcome.preview as SetPreview) });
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
