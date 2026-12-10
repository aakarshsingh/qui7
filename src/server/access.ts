/**
 * Admin access off the laptop: the admin key, its check, the laptop's
 * addresses on the room's network, and the pairing link with its QR code.
 * The link carries the key in its fragment (`#key=…`), which a browser
 * never sends in a request; admin reads it and clears it from the address bar.
 */
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import QRCode from 'qrcode';

/** 24 URL-safe characters, 144 bits. */
export function newAdminKey(): string {
  return randomBytes(18).toString('base64url');
}

const digest = (s: string) => createHash('sha256').update(s, 'utf8').digest();

/** True when `given` is the key; the comparison takes the same time whatever it holds. */
export function keyMatches(expected: string, given: string | null | undefined): boolean {
  if (typeof given !== 'string') return false;
  return timingSafeEqual(digest(expected), digest(given));
}

/** This machine's IPv4 addresses on its networks (not loopback). */
export function lanAddresses(): string[] {
  return Object.values(networkInterfaces())
    .flat()
    .filter((i) => i !== undefined && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address);
}

export function pairingLink(host: string, port: number, key: string): string {
  return `http://${host}:${port}/admin/#key=${encodeURIComponent(key)}`;
}

/** The link as a QR code drawn in text, for the terminal. */
export function terminalQr(text: string): Promise<string> {
  return QRCode.toString(text, { type: 'terminal', small: true, errorCorrectionLevel: 'L' });
}
