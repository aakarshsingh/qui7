/**
 * A guest host (v3): the host hands the quiz to a friend for a while, with a key
 * of his own made on demand from admin. One at a time, for GUEST_DAYS or until the
 * host takes it back. The guest drives the whole night but sees only what is his:
 * the sets he uploads, the teams he makes and the Tests he plays, all marked with
 * his pass's id, plus the sample. Never the host's sets, roster, past Tests, series or
 * backup, and never a key: only its hash is kept, so a lost link is replaced by a new one, not shown again. A handover starts from an empty
 * log, so Undo can't reach what the host did before it.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const GUEST_DAYS = 7;

/** What the store keeps of a handover. */
export interface GuestPass {
  /** Marks everything this guest makes; a new handover gets a new one. */
  id: string;
  /** Who it is, as the host typed it: Past Tests shows it beside the Tests they hosted. */
  name: string;
  /** SHA-256 of the key, in hex. The key itself is shown to the host once. */
  hash: string;
  /** Server time it ends. */
  until: number;
}

const digest = (key: string) => createHash('sha256').update(key, 'utf8').digest();

export function newPass(key: string, name: string, now: number): GuestPass {
  return { id: randomBytes(4).toString('hex'), name, hash: digest(key).toString('hex'), until: now + GUEST_DAYS * 24 * 3_600_000 };
}

/** The same guest with a new key: the old one stops, and all that is his, and his last day, stay. */
export const rekeyed = (pass: GuestPass, key: string): GuestPass => ({ ...pass, hash: digest(key).toString('hex') });

export const passMatches = (pass: GuestPass, key: unknown): boolean => {
  const kept = Buffer.from(pass.hash, 'hex');
  return typeof key === 'string' && kept.length === 32 && timingSafeEqual(kept, digest(key));
};

/** The file name a guest's upload takes, so whose it is can be told from its name alone. */
export const guestSetName = (id: string, name: string): string => `guest-${id}-${name}`.slice(0, 64);
export const guestEntryPrefix = (id: string): string => `g-${id}-`;

/** A set this guest uploaded. */
export const isGuestSet = (id: string, setId: string): boolean => setId.startsWith(`tests/guest-${id}-`);
/** A set this guest may open: his own, or the sample. */
export const guestSees = (id: string, setId: unknown): boolean => typeof setId === 'string' && (isGuestSet(id, setId) || setId.startsWith('sample/'));

/** The messages a guest's admin may send; anything else is the host's alone. */
const ALLOWED: ReadonlySet<string> = new Set([
  'command', 'undo', 'newTest', 'roster', 'removeSet', 'previewSet', 'editSet', 'pastTest',
  'setSound', 'setVolume', 'setShowWindow', 'testSound', 'setPopup', 'setSheet',
]);

/** Why a guest's message is refused before it goes any further, or null. A set that isn't his reads as one that isn't there. */
export function guestRefusal(id: string, message: unknown): string | null {
  const m = (message ?? {}) as { type?: unknown; setId?: unknown; command?: { type?: unknown; setId?: unknown } };
  if (typeof m.type !== 'string' || !ALLOWED.has(m.type)) return 'only the host can do that';
  if (m.type === 'command') {
    if (m.command?.type === 'setSeries') return 'only the host can do that';
    if (m.command?.type === 'loadSet' && !guestSees(id, m.command.setId)) return 'no such question set';
  }
  if ((m.type === 'removeSet' || m.type === 'previewSet' || m.type === 'editSet') && !guestSees(id, m.setId)) return 'no such question set';
  return null;
}
