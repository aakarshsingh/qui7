/**
 * Everything worth keeping from the data folder, as one `.tar.gz` for the host
 * to download (POST /api/backup): the roster and results, the live log, the
 * question sets and the past Tests' logs. Unpacked into an empty data folder
 * it is the same server again. Railway's own volume backups need a paid plan,
 * so this is the host's. It holds answers and names: admin only.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

/** The folders in it; a laptop's data folder may hold other things, which aren't the server's. */
const KEPT = ['store', 'runs', 'tests', 'backups'];
const BLOCK = 512;

function files(root: string, dir: string): string[] {
  const here = join(root, dir);
  if (!existsSync(here)) return [];
  return readdirSync(here, { withFileTypes: true }).flatMap((e) => {
    const path = `${dir}/${e.name}`;
    return e.isDirectory() ? files(root, path) : e.isFile() ? [path] : [];
  });
}

/** One file's header in the ustar format, which Windows, Mac and Linux all open. */
function header(path: string, size: number, mtimeMs: number): Buffer {
  const h = Buffer.alloc(BLOCK);
  let name = path;
  let prefix = '';
  if (Buffer.byteLength(name) > 100) {
    // A long path goes in two parts, split at a folder.
    const cut = path.lastIndexOf('/', 154);
    prefix = path.slice(0, Math.max(0, cut));
    name = path.slice(cut + 1);
    if (cut < 1 || Buffer.byteLength(name) > 100) throw new Error('a path is too long to back up');
  }
  const octal = (n: number, at: number, length: number) => h.write(`${Math.floor(n).toString(8).padStart(length - 1, '0')}\0`, at, 'latin1');
  h.write(name, 0);
  octal(0o644, 100, 8);
  octal(0, 108, 8);
  octal(0, 116, 8);
  octal(size, 124, 12);
  octal(mtimeMs / 1000, 136, 12);
  h.write('        ', 148); // the checksum counts as spaces while it is added up
  h.write('0', 156);
  h.write('ustar', 257);
  h.write('00', 263);
  h.write(prefix, 345);
  const sum = h.reduce((a, b) => a + b, 0);
  h.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return h;
}

export function backupOf(dataDir: string): Buffer {
  const parts: Buffer[] = [];
  for (const path of KEPT.flatMap((dir) => files(dataDir, dir))) {
    const body = readFileSync(join(dataDir, path));
    parts.push(header(path, body.length, statSync(join(dataDir, path)).mtimeMs), body, Buffer.alloc((BLOCK - (body.length % BLOCK)) % BLOCK));
  }
  return gzipSync(Buffer.concat([...parts, Buffer.alloc(BLOCK * 2)]));
}
