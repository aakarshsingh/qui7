/**
 * Turns the result card on screen into a PNG, in the browser alone: the card,
 * with its fonts written into it, is drawn as an SVG image onto a canvas. No
 * library and no service, so a Test's names and answers never leave the page.
 */
import signs from '@fontsource/archivo-narrow/files/archivo-narrow-latin-700-normal.woff2?url';
import board from '@fontsource/francois-one/files/francois-one-latin-400-normal.woff2?url';
import italic from '@fontsource/literata/files/literata-latin-400-italic.woff2?url';
import text from '@fontsource/literata/files/literata-latin-500-normal.woff2?url';
import { CARD_W } from '../ui/ResultCard';

/** An image drawn on its own can't reach a font file, so each is written in whole. */
async function face(family: string, url: string, more = ''): Promise<string> {
  const bytes = new Uint8Array(await (await fetch(url)).arrayBuffer());
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return `@font-face { font-family: '${family}'; src: url(data:font/woff2;base64,${btoa(binary)}) format('woff2'); ${more} }`;
}

export async function cardPng(card: HTMLElement): Promise<Blob> {
  const height = Math.ceil(card.offsetHeight);
  const fonts = await Promise.all([
    face('RC Board', board),
    face('RC Signs', signs, 'unicode-range: U+2B, U+2212, U+D7;'),
    face('RC Text', text, 'font-weight: 500;'),
    face('RC Text', italic, 'font-style: italic; font-weight: 400;'),
  ]);
  const copy = card.cloneNode(true) as HTMLElement;
  const style = document.createElement('style');
  style.textContent = fonts.join('\n');
  copy.prepend(style);
  const page = new XMLSerializer().serializeToString(copy);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_W}" height="${height}"><foreignObject width="100%" height="100%">${page}</foreignObject></svg>`;
  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = height;
  const ink = canvas.getContext('2d')!;
  // Chrome may draw an image's own fonts a moment late the first time: draw, wait, draw again.
  ink.drawImage(image, 0, 0);
  await new Promise((ok) => setTimeout(ok, 250));
  ink.drawImage(image, 0, 0);
  return new Promise((ok, fail) => canvas.toBlob((blob) => (blob ? ok(blob) : fail(new Error('no picture'))), 'image/png'));
}

/** Saves a file from the page. */
export function saveFile(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
