/**
 * Morph: move pieces from one layout to the next (FLIP: first, last, invert,
 * play). Mark pieces with `data-morph="key"`.
 *
 * - A piece in both layouts glides from its old place to its new one and
 *   scales evenly by its type size (the piece's own font-size), so text never
 *   squashes or stretches. Give pieces boxes that hug their text, so a box's
 *   edges are the text's edges.
 * - A piece marked `data-morph-fade` whose text reflows (new line breaks)
 *   cross-fades: a still copy of its old look travels with it and fades out,
 *   then the new look fades in. If it leaves the layout, its copy fades where
 *   it stood.
 * - A new piece drops in once the others are on their way, unless it brings
 *   its own entrance (class `hang`).
 * - Under prefers-reduced-motion the whole scene cross-fades instead.
 *
 * Positions come from offsets, which ignore transforms, so a snapshot taken
 * mid-animation still reads the true layout. The root must be positioned
 * (position: relative) so it is the offset parent.
 */
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import type { RefObject } from 'preact';
import { CARD_MORPH_MS, SORT_MOVE_MS } from '../shared/motion';

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  /** The piece's type size in px, for even scaling. */
  fs: number;
}
interface Piece {
  box: Box;
  /** A still copy of the piece's look, for pieces marked data-morph-fade. */
  ghost: HTMLElement | null;
}
export type Snapshot = Map<string, Piece>;

const EASE = 'cubic-bezier(0.3, 0.1, 0.25, 1)';
/** The board's sort slides a team's row from rest to rest. */
const SORT_EASE = 'cubic-bezier(0.45, 0, 0.25, 1)';

function boxOf(el: HTMLElement, root: HTMLElement): Box {
  let x = 0;
  let y = 0;
  let node: HTMLElement | null = el;
  while (node && node !== root) {
    x += node.offsetLeft;
    y += node.offsetTop;
    node = node.offsetParent as HTMLElement | null;
  }
  return { x, y, w: el.offsetWidth, h: el.offsetHeight, fs: parseFloat(getComputedStyle(el).fontSize) || 0 };
}

const pieces = (root: HTMLElement) => [...root.querySelectorAll<HTMLElement>('[data-morph]')];

// What a still copy keeps of each node's look. Longhands only, so every value reads back.
const SIDES = ['top', 'right', 'bottom', 'left'];
const FROZEN = [
  'display',
  'flex-direction',
  'flex-wrap',
  'align-items',
  'justify-content',
  'gap',
  'align-self',
  'flex-grow',
  'flex-shrink',
  'flex-basis',
  'box-sizing',
  'width',
  'height',
  'min-width',
  'min-height',
  'max-width',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'line-height',
  'letter-spacing',
  'text-transform',
  'text-align',
  'white-space',
  'overflow',
  'vertical-align',
  'color',
  'background-color',
  'background-image',
  'clip-path',
  'border-top-left-radius',
  'border-top-right-radius',
  'border-bottom-left-radius',
  'border-bottom-right-radius',
  ...SIDES.flatMap((s) => [`padding-${s}`, `margin-${s}`, `border-${s}-width`, `border-${s}-style`, `border-${s}-color`]),
];

/** A still copy of `el` as it looks now: its computed look written inline, its classes dropped. */
function freeze(el: HTMLElement): HTMLElement {
  const copy = el.cloneNode(true) as HTMLElement;
  const from = [el, ...el.querySelectorAll('*')];
  const to = [copy, ...copy.querySelectorAll('*')];
  from.forEach((node, i) => {
    const target = to[i]!;
    if (node instanceof SVGElement && !(node instanceof SVGSVGElement)) return;
    const cs = getComputedStyle(node);
    target.setAttribute('style', FROZEN.map((p) => `${p}:${cs.getPropertyValue(p)}`).join(';'));
    target.removeAttribute('class');
  });
  copy.removeAttribute('data-morph');
  copy.removeAttribute('data-morph-fade');
  copy.setAttribute('aria-hidden', 'true');
  return copy;
}

export function snapshot(root: HTMLElement): Snapshot {
  return new Map(
    pieces(root).map((el) => [el.dataset.morph!, { box: boxOf(el, root), ghost: el.hasAttribute('data-morph-fade') ? freeze(el) : null }]),
  );
}

export const prefersReducedMotion = () =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Copies still on screen, per root, so a new morph can clear the last one's. */
const ghostsOf = new WeakMap<HTMLElement, HTMLElement[]>();

function place(root: HTMLElement, piece: Piece): HTMLElement {
  const g = piece.ghost!.cloneNode(true) as HTMLElement;
  const { x, y, w, h } = piece.box;
  Object.assign(g.style, { position: 'absolute', left: `${x}px`, top: `${y}px`, width: `${w}px`, height: `${h}px`, margin: '0', pointerEvents: 'none' });
  root.append(g);
  ghostsOf.get(root)!.push(g);
  return g;
}

const centre = { transformOrigin: '50% 50%' };
const topLeft = { transformOrigin: '0 0' };

/** Animates every piece from where it was in `before` to where it is now. */
export function play(root: HTMLElement, before: Snapshot, durationMs = CARD_MORPH_MS): void {
  ghostsOf.get(root)?.forEach((g) => g.remove());
  ghostsOf.set(root, []);
  if (prefersReducedMotion()) {
    root.animate([{ opacity: 0.2 }, { opacity: 1 }], { duration: 250, easing: 'ease-out' });
    return;
  }
  const glide = { duration: durationMs, easing: durationMs === SORT_MOVE_MS ? SORT_EASE : EASE };
  const fade = { duration: durationMs, easing: 'linear' };
  const fadeOut = { ...fade, fill: 'forwards' as const }; // a copy holds at 0 until it is removed
  const present = new Set<string>();

  for (const el of pieces(root)) {
    const key = el.dataset.morph!;
    present.add(key);
    const was = before.get(key);
    if (!was) {
      if (el.classList.contains('hang')) continue; // it hangs in by itself
      el.animate(
        [
          { opacity: 0, transform: 'translateY(-18px)' },
          { opacity: 1, transform: 'none' },
        ],
        { duration: durationMs * 0.6, delay: durationMs * 0.4, easing: EASE, fill: 'backwards' },
      );
      continue;
    }
    const a = was.box;
    const now = boxOf(el, root);
    const s = a.fs > 0 && now.fs > 0 ? a.fs / now.fs : Math.sqrt((a.w / (now.w || 1)) * (a.h / (now.h || 1))) || 1;
    // Centred text scales about its centre; text that ends left-aligned scales from
    // its top-left, so any extra width while it is large grows to the right.
    const centred = getComputedStyle(el).textAlign === 'center';
    const origin = centred ? centre : topLeft;
    const dx = centred ? a.x + a.w / 2 - (now.x + now.w / 2) : a.x - now.x;
    const dy = centred ? a.y + a.h / 2 - (now.y + now.h / 2) : a.y - now.y;
    const reflows = was.ghost !== null && (Math.abs(a.w - now.w * s) > 2 || Math.abs(a.h - now.h * s) > 2);
    if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(s - 1) < 0.01 && !reflows) continue;

    el.animate([{ ...origin, transform: `translate(${dx}px, ${dy}px) scale(${s})` }, { ...origin, transform: 'none' }], glide);
    if (reflows) {
      // The old look travels with it and fades out; only then does the new look fade in.
      el.animate([{ opacity: 0 }, { opacity: 0, offset: 0.5 }, { opacity: 1, offset: 0.85 }, { opacity: 1 }], fade);
      const g = place(root, was);
      g.animate([{ ...origin, transform: 'none' }, { ...origin, transform: `translate(${-dx}px, ${-dy}px) scale(${1 / s})` }], glide);
      g.animate([{ opacity: 1 }, { opacity: 0, offset: 0.5 }, { opacity: 0 }], fadeOut).finished.then(
        () => g.remove(),
        () => g.remove(),
      );
    }
  }

  // Pieces that left: their old look fades where it stood.
  for (const [key, piece] of before) {
    if (present.has(key) || !piece.ghost) continue;
    const g = place(root, piece);
    g.animate(
      [
        { ...centre, opacity: 1, transform: 'none' },
        { ...centre, opacity: 0, transform: 'scale(0.96)' },
      ],
      { duration: durationMs * 0.45, easing: 'ease-out', fill: 'forwards' },
    ).finished.then(
      () => g.remove(),
      () => g.remove(),
    );
  }
}

/**
 * Morphs `ref`'s pieces whenever `key` changes (e.g. the over's stage), if
 * `animate`. On first render, or with animate off, it draws in place.
 */
export function useMorph(ref: RefObject<HTMLElement | null>, key: string, animate: boolean, durationMs = CARD_MORPH_MS): void {
  const last = useRef<{ key: string; shot: Snapshot } | null>(null);
  useLayoutEffect(() => {
    const root = ref.current;
    if (!root) return;
    const prev = last.current;
    if (animate && prev && prev.key !== key) play(root, prev.shot, durationMs);
    last.current = { key, shot: snapshot(root) };
  });
  // Web fonts change sizes when they arrive: measure again so the first morph starts true.
  useEffect(() => {
    let live = true;
    document.fonts?.ready.then(() => {
      const root = ref.current;
      if (live && root && last.current) last.current.shot = snapshot(root);
    });
    return () => {
      live = false;
    };
  }, []);
}
