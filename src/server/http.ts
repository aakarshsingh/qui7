/**
 * Serves the pages (/admin, /game, /rules) and one WebSocket per page at
 * /ws?role=admin|game. Admin gets the full view (with the roster, question
 * sets and past Tests) and may send commands and roster edits; the game gets
 * the redacted view and may not. Upgrades from another
 * site's page are refused, so a web page the host visits can't drive admin.
 * When the server has an admin key (LAN mode or hosted), an admin socket must
 * carry it (`&key=…`): without it the server sends nothing and closes with
 * 4401. A guest host's key (src/server/guest.ts) opens admin too, on his own things
 * only. Every view message carries the server's time, `now`.
 * POST /api/sets uploads a question set (JSON `{ name, set }`, up to 1 MB),
 * with the admin key in the `x-qui7-admin-key` header when the server has one.
 * It is checked by the shared schema and saved to the data folder; a refusal
 * names the over and field, never an answer. When a family played twice is the
 * only problem the answer is 409 with `repeat: true`: the host may send the set
 * again with `allowRepeats: true` in it. Admin pages get the new list. Over the
 * loaded set, the answer says `loaded`: `again` (this Test has the new one) or
 * `old` (the Test under way keeps the copy it began with).
 */
import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import sirv from 'sirv';
import { WebSocketServer, type WebSocket } from 'ws';
import type { GameState } from '../shared/game/reducer';
import type { PastDetail } from '../shared/past';
import { adminView, gameView, type AdminView, type GameView, type Popup } from '../shared/views';
import { keyMatches } from './access';
import { backupOf } from './backup';
import { guestRefusal, passMatches, type GuestPass } from './guest';
import type { Role, Session, SetPreview } from './session';
import { GameWindows, type SoundState } from './windows';

/** Server → page. */
export type ServerMessage =
  | { type: 'view'; role: 'admin'; view: AdminView; now: number }
  | { type: 'view'; role: 'game'; view: GameView; now: number }
  | { type: 'rejected'; reason: string }
  /** The answer to a page's `ping`: the link is alive. */
  | { type: 'pong' }
  /** A question set for admin's preview, sent only to the admin page that asked or edited. */
  | ({ type: 'setPreview' } & SetPreview)
  /** A new guest's key, sent once, only to the admin page that handed over. */
  | { type: 'guestKey'; key: string }
  /** A played Test, over by over, sent only to the admin page that asked. */
  | { type: 'pastTest'; detail: PastDetail }
  /** To the show window: admin's Test sound. */
  | { type: 'testSound' }
  /** To admin: the show window just played a sound, for the light. */
  | { type: 'played' };

/** Page → server. A roster edit is a `RosterEdit` (src/server/store.ts), checked by the store. */
export type ClientMessage =
  | { type: 'command'; command: unknown }
  | { type: 'undo'; seq: number }
  | { type: 'roster'; edit: unknown }
  /** Delete an uploaded question set (admin, setup only); it moves to data/backups/sets/. */
  | { type: 'removeSet'; setId: string }
  /** A set's overs and Super Ball for admin's preview (admin, setup only); answered with `setPreview`. */
  | { type: 'previewSet'; setId: string }
  /** A played Test, opened from Past Tests (admin); answered with `pastTest`. */
  | { type: 'pastTest'; id: string }
  /** Counts a played Test towards a series, or with null takes it out (admin). */
  | { type: 'setTestSeries'; id: string; name: string | null }
  /** New question text and small print for one over, by theme, or `superBall`, and a new name for its theme (admin, setup only; uploaded sets). */
  | { type: 'editSet'; setId: string; part: string; text: string; smallPrint: string; theme?: string }
  /** Any page may ping; the server answers `pong` at once. */
  | { type: 'ping' }
  /** The game window's sound, for admin to show (T13); never in the event log. */
  | { type: 'sound'; state: SoundState }
  /** The show window just played a sound. */
  | { type: 'played' }
  /** Admin's sound switch (T24); kept in the store, never in the event log. */
  | { type: 'setSound'; on: boolean }
  /** The game's volume, 0 to 100, kept the same way. */
  | { type: 'setVolume'; volume: number }
  /** Which game window is the show window, by its number. */
  | { type: 'setShowWindow'; n: number }
  /** Admin puts a pop-up up on the game, or with null takes it down; never in the event log. */
  | { type: 'setPopup'; popup: Popup | null }
  /** The answer sheet, the same way. */
  | { type: 'setSheet'; on: boolean }
  /** Play a sound now, in the show window. */
  | { type: 'testSound' }
  /** Hands the quiz to a guest, answered with `guestKey`, or takes it back (the host's admin only; src/server/guest.ts). */
  | { type: 'openGuest'; name: string }
  /** A new link for the guest hosting now, answered with `guestKey`; the old one stops (the host's admin only). */
  | { type: 'relinkGuest' }
  | { type: 'closeGuest' }
  /** The next Test, or this one discarded (T25): admin only, at the current seq, outside the event log. */
  | { type: 'newTest'; seq: number };

const SOUND_STATES: readonly string[] = ['on', 'off', 'blocked'];

/** Biggest message a page may send; commands are small. */
const MAX_MESSAGE_BYTES = 64 * 1024;

/** Close code for an admin socket without the right key; the page asks for it rather than retrying. */
export const KEY_REFUSED = 4401;

/** Where admin uploads a question set, and the header carrying the admin key. */
export const UPLOAD_PATH = '/api/sets';
export const KEY_HEADER = 'x-qui7-admin-key';
/** Where admin downloads the data folder (src/server/backup.ts). */
export const BACKUP_PATH = '/api/backup';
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
  /** The data folder, for admin's Download backup; none without it. */
  dataDir?: string | null;
  /** Where uploaded question sets are saved (the data folder's tests/); no uploads without it. */
  uploadDir?: string | null;
}

/**
 * The address a request asks for, or null when it isn't one (`//`): anyone can
 * send one, and an error thrown while reading it would end the process.
 */
function addressOf(req: IncomingMessage): URL | null {
  try {
    return new URL(req.url ?? '/', 'http://localhost');
  } catch {
    return null;
  }
}

function roleOf(address: URL): Role | null {
  const role = address.searchParams.get('role');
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
  dataDir = null,
}: HttpOptions): { server: Server; dropSockets: () => void } {
  const pages = sirv(staticRoot, { dev: true, etag: true, extensions: ['html'] });
  const server = createServer((req, res) => {
    const address = addressOf(req);
    if (!address) {
      res.writeHead(400, { 'content-type': 'text/plain' }).end('Bad request');
      return;
    }
    if (address.pathname === UPLOAD_PATH) {
      uploadSet(req, res);
      return;
    }
    if (address.pathname === BACKUP_PATH) {
      sendBackup(req, res);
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
  /** The game windows and the one that plays the sound. */
  const windows = new GameWindows<WebSocket>(session.showWindow);
  /** Whether each game window was last told it is the show window. */
  const told = new WeakMap<WebSocket, boolean>();
  /** Each guest admin's socket, with the pass it came in on. */
  const guests = new Map<WebSocket, GuestPass>();
  /** The guest this socket is, null for the host's, undefined once his time is up or his link was replaced. */
  const guestOf = (ws: WebSocket): string | null | undefined => {
    const pass = guests.get(ws);
    if (!pass) return null;
    const now = session.guest();
    return now?.id === pass.id && now.hash === pass.hash ? pass.id : undefined;
  };
  /** A guest's page came or went: the host's admin pages hear. */
  const guestMoved = () => {
    for (const [ws, role] of sockets) if (role === 'admin' && !guests.has(ws)) send(ws, adminViewFor(null));
  };
  /** To every admin page: a message, or with none its own view. A guest whose time is up is let go instead. */
  const toAdmins = (message?: ServerMessage) => {
    const text = message && JSON.stringify(message);
    const views = new Map<string | null, string>();
    for (const [ws, role] of [...sockets]) {
      if (role !== 'admin') continue;
      const guest = guestOf(ws);
      if (guest === undefined) {
        letGo(ws);
        continue;
      }
      if (!text && !views.has(guest)) views.set(guest, JSON.stringify(adminViewFor(guest)));
      ws.send(text ?? views.get(guest)!);
    }
  };
  const letGo = (ws: WebSocket) => {
    sockets.delete(ws);
    guests.delete(ws);
    ws.close(KEY_REFUSED, 'key refused');
  };
  let grace: ReturnType<typeof setTimeout> | undefined;
  /** A game window came, went or was chosen: admin hears, and any window whose part changed. */
  const windowsChanged = () => {
    const show = windows.show();
    for (const [ws, role] of sockets) {
      if (role === 'game' && told.get(ws) !== (ws === show)) send(ws, gameViewFor(session.state, ws));
    }
    toAdmins();
    // Others are open but the show window has gone: look again once it has had its time to come back.
    clearTimeout(grace);
    const wait = windows.waitMs();
    if (wait !== null) grace = setTimeout(windowsChanged, wait + 50).unref();
  };
  const wss = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE_BYTES });
  // A socket's or the server's error must never reach the process: anyone with the game link can send a bad frame (pentest 2026-12-10).
  wss.on('error', () => {});

  const send = (ws: WebSocket, message: ServerMessage) => ws.send(JSON.stringify(message));
  const adminViewFor = (guest: string | null): ServerMessage => {
    const can = adminKey !== null;
    const pass = session.guest();
    const here = [...guests.keys()].some((ws) => guestOf(ws) !== undefined);
    const view = adminView(session.state, session.storeView(guest), session.heldLabel(), session.turnSince(), windows.sound(), session.soundOn(), session.undoable(), session.volume(), windows.list(), session.popupUp(), session.sheetUp(), { can, until: pass?.until ?? null, name: pass?.name ?? null, here, link: pass?.hash.slice(0, 8) ?? null, you: guest !== null });
    return { type: 'view', role: 'admin', view, now: Date.now() };
  };
  /** A game page's view. Only the show window gets the sound. */
  const gameViewFor = (state: GameState, ws?: WebSocket): ServerMessage => {
    const show = ws !== undefined && windows.show() === ws;
    if (ws) told.set(ws, show);
    return { type: 'view', role: 'game', view: gameView(state, session.seriesRows(), show && session.soundOn(), session.volume(), session.popupUp(), session.sheetUp()), now: Date.now() };
  };

  const reply = (res: ServerResponse, status: number, body: Record<string, unknown>) =>
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body));

  /** POST /api/backup: the data folder for the host to keep. A POST, so a browser always says which site asks. */
  function sendBackup(req: IncomingMessage, res: ServerResponse) {
    if (req.method !== 'POST') {
      res.writeHead(405, { allow: 'POST' }).end();
      return;
    }
    if (!originAllowed(req, extraOrigins, adminKey !== null)) return reply(res, 403, { ok: false, reason: 'another site' });
    const given = req.headers[KEY_HEADER];
    if (adminKey !== null && !keyMatches(adminKey, typeof given === 'string' ? given : null)) return reply(res, 401, { ok: false, reason: 'key refused' });
    if (!dataDir) return reply(res, 404, { ok: false, reason: 'this server has nothing to back up' });
    let body: Buffer;
    try {
      body = backupOf(dataDir);
    } catch {
      return reply(res, 500, { ok: false, reason: 'the backup could not be made' });
    }
    res.writeHead(200, { 'content-type': 'application/gzip', 'content-length': body.length, 'cache-control': 'no-store' }).end(body);
  }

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
    let guest: string | null = null;
    if (adminKey !== null && !keyMatches(adminKey, typeof given === 'string' ? given : null)) {
      const pass = session.guest();
      if (!pass || !passMatches(pass, given)) return reply(res, 401, { ok: false, reason: 'key refused' });
      guest = pass.id;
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
      const outcome = session.saveSet(uploadDir, body?.name, body?.set, guest);
      if (!outcome.ok && outcome.repeat) return reply(res, 409, { ok: false, repeat: true, problems: outcome.problems });
      if (!outcome.ok) return reply(res, 400, { ok: false, problems: outcome.problems });
      reply(res, 200, { ok: true, id: outcome.id, ...(outcome.loaded ? { loaded: outcome.loaded } : {}) });
      toAdmins();
    });
  }

  session.onChange((state, { storeOnly }) => {
    // The host's admin pages share a view, a guest's another; the game's differ by window (only one has the sound).
    toAdmins();
    if (storeOnly) return;
    for (const [ws, role] of sockets) if (role === 'game') send(ws, gameViewFor(state, ws));
  });

  server.on('upgrade', (req, socket, head) => {
    // Until it is a WebSocket nothing else listens for its errors, such as a page that hangs up while it is refused.
    socket.on('error', () => socket.destroy());
    const address = addressOf(req);
    const role = address && roleOf(address);
    if (address?.pathname !== '/ws' || !role) {
      socket.end('HTTP/1.1 400 Bad Request\r\n\r\n');
      return;
    }
    if (!originAllowed(req, extraOrigins, adminKey !== null)) {
      socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
      return;
    }
    const params = address.searchParams;
    const key = params.get('key');
    const pass = role === 'admin' && adminKey !== null && !keyMatches(adminKey, key) ? session.guest() : undefined;
    if (pass !== undefined && !(pass && passMatches(pass, key))) {
      // Completing the upgrade lets the page read the close code and ask for the key.
      wss.handleUpgrade(req, socket, head, (ws) => ws.close(KEY_REFUSED, 'key refused'));
      return;
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      sockets.set(ws, role);
      if (pass) guests.set(ws, pass);
      if (role === 'game') {
        // The page's own id, the same after a reload; one that gives none is a new window each time.
        windows.add(ws, params.get('window')?.slice(0, 64) || randomUUID());
        told.set(ws, windows.show() === ws);
        windowsChanged();
      }
      // Too big, or not a WebSocket frame: drop that page, keep the night (pentest 2026-12-10).
      ws.on('error', () => ws.terminate());
      ws.on('close', () => {
        sockets.delete(ws);
        if (guests.delete(ws)) guestMoved();
        if (windows.remove(ws)) windowsChanged();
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
        const guest = guestOf(ws);
        if (guest === undefined) return letGo(ws);
        const refused = guest === null ? null : guestRefusal(guest, message);
        if (refused) return send(ws, { type: 'rejected', reason: refused });
        if (message?.type === 'openGuest') {
          if (adminKey === null) return send(ws, { type: 'rejected', reason: 'a guest needs a server with an admin key' });
          const opened = session.openGuest(message.name, role);
          return send(ws, opened.ok ? { type: 'guestKey', key: opened.key } : { type: 'rejected', reason: opened.reason });
        }
        if (message?.type === 'relinkGuest') {
          const made = session.relinkGuest(role);
          return send(ws, made.ok ? { type: 'guestKey', key: made.key } : { type: 'rejected', reason: made.reason });
        }
        if (message?.type === 'sound') {
          if (role !== 'game' || !SOUND_STATES.includes(message.state)) return send(ws, { type: 'rejected', reason: 'bad message' });
          if (windows.setSound(ws, message.state)) toAdmins();
          return;
        }
        if (message?.type === 'played') {
          if (windows.show() === ws) toAdmins({ type: 'played' });
          return;
        }
        if (message?.type === 'testSound' || message?.type === 'setShowWindow') {
          if (role !== 'admin') return send(ws, { type: 'rejected', reason: 'only admin sets up the sound' });
          if (message.type === 'setShowWindow') {
            if (!windows.choose(message.n)) return send(ws, { type: 'rejected', reason: 'that game window has gone' });
            return windowsChanged();
          }
          const show = windows.show();
          if (!show) return send(ws, { type: 'rejected', reason: 'no game window is open' });
          return send(show, { type: 'testSound' });
        }
        const outcome =
          message?.type === 'command'
            ? session.command(message.command, role)
            : message?.type === 'roster'
              ? session.roster(message.edit, role, guest)
              : message?.type === 'removeSet'
                ? session.removeSet(message.setId, role)
                : message?.type === 'setTestSeries'
                  ? session.setTestSeries(message.id, message.name, role)
                : message?.type === 'pastTest'
                  ? session.pastTest(message.id, role, guest)
                : message?.type === 'previewSet'
                  ? session.previewSet(message.setId, role)
                  : message?.type === 'editSet'
                    ? session.editSet(message, role)
                    : message?.type === 'setSound'
                      ? session.setSound(message.on, role)
                      : message?.type === 'setVolume'
                      ? session.setVolume(message.volume, role)
                      : message?.type === 'setPopup'
                      ? session.setPopup(message.popup, role)
                      : message?.type === 'setSheet'
                      ? session.setSheet(message.on, role)
                      : message?.type === 'closeGuest'
                      ? session.closeGuest(role)
                      : message?.type === 'newTest'
                        ? session.newTest(message.seq, role)
                        : message?.type === 'undo'
                          ? role === 'admin'
                            ? session.undo(message.seq)
                            : { ok: false as const, reason: 'only admin sends commands' }
                          : { ok: false as const, reason: 'bad message' };
        if (!outcome.ok) send(ws, { type: 'rejected', reason: outcome.reason });
        else if ('past' in outcome && outcome.past) send(ws, { type: 'pastTest', detail: outcome.past as PastDetail });
        else if ('preview' in outcome && outcome.preview) send(ws, { type: 'setPreview', ...(outcome.preview as SetPreview) });
      });
      send(ws, role === 'admin' ? adminViewFor(pass ? pass.id : null) : gameViewFor(session.state, ws));
      if (pass) guestMoved();
    });
  });

  /** Drops every page connection; call before closing the server. */
  const dropSockets = () => {
    for (const ws of sockets.keys()) ws.terminate();
    sockets.clear();
    windows.clear();
    clearTimeout(grace);
    wss.close();
  };
  return { server, dropSockets };
}
