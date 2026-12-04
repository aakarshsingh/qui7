/**
 * Line icons drawn for the scoreboard: lock, bat, the No. 7 jersey, play,
 * bad light and the ball. Plain shapes; the jersey is a shirt with a 7, no likeness,
 * badge or name.
 */
import type { JSX } from 'preact';

type IconProps = { title?: string; class?: string };

function Svg({ title, class: cls, children }: IconProps & { children: JSX.Element | JSX.Element[] }) {
  return (
    <svg
      class={`icon ${cls ?? ''}`}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.8"
      stroke-linecap="round"
      stroke-linejoin="round"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
    >
      {title ? <title>{title}</title> : <></>}
      {children}
    </svg>
  );
}

export const LockIcon = (p: IconProps) => (
  <Svg {...p}>
    <rect x="5" y="11" width="14" height="10" rx="1.5" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </Svg>
);

/**
 * A cricket bat: marks the unit in. Drawn upright (a flat blade with
 * sloped shoulders, a thin handle) and tilted so the handle points up-right.
 */
export const BatIcon = (p: IconProps) => (
  <Svg {...p}>
    <g transform="rotate(40 12 12)">
      <path d="M12 8.2V2.4" stroke-width="2.4" />
      <path d="M10.8 8.2h2.4l2 2v10.4c0 .7-.5 1.2-1.2 1.2H10c-.7 0-1.2-.5-1.2-1.2V10.2Z" />
    </g>
  </Svg>
);

/**
 * A cricket ball: round, its stitched seam straight down the middle. One per over in the order of
 * play; its look (played, now, to come, locked) comes from the class, see
 * `.ball` in game.css.
 */
export const BallIcon = ({ title, class: cls }: IconProps) => (
  <svg class={`ball ${cls ?? ''}`} viewBox="0 0 20 20" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
    {title ? <title>{title}</title> : <></>}
    <circle class="leather" cx="10" cy="10" r="8.4" />
    <path class="seam" d="M10 1.6v16.8" />
    <path class="stitch" d="M8.2 2.4v15.2M11.8 2.4v15.2" />
  </svg>
);

/** Jersey colours: India blue body, darker shoulders, an orange 7 (the 2019 kit's colours). */
export const JERSEY = { body: '#1f5fbf', shoulder: '#123a7a', seven: '#f7841f', edge: '#e8eefa' };

const SHIRT = 'M11 3.5 3 7.5l2.5 7 4-1.5V29h13V13l4 1.5 2.5-7-8-4c-1 2.4-2.9 3.6-5 3.6S12 5.9 11 3.5Z';

/**
 * The No. 7 jersey for a Thala: colours only, with no badge, name or maker's
 * mark. The 7 is drawn as a shape, so it is crisp at 16 px and needs no font.
 * A light edge keeps the blue shirt visible on the claret ground.
 */
export const JerseyIcon = ({ title, class: cls }: IconProps) => (
  <svg class={`icon jersey ${cls ?? ''}`} viewBox="0 0 32 32" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
    {title ? <title>{title}</title> : <></>}
    <path d={SHIRT} fill={JERSEY.body} />
    <path d="M11 3.5 3 7.5l2.5 7 4-1.5V7.2Z M21 3.5l8 4-2.5 7-4-1.5V7.2Z" fill={JERSEY.shoulder} />
    <path d="M11 3.5c1 2.4 2.9 3.6 5 3.6s4-1.2 5-3.6" fill="none" stroke={JERSEY.seven} stroke-width="1.6" />
    <path d="M11.8 12.2h8.6l-4.9 12.6" fill="none" stroke={JERSEY.seven} stroke-width="3.2" stroke-linejoin="miter" />
    <path d={SHIRT} fill="none" stroke={JERSEY.edge} stroke-width="1.3" stroke-linejoin="round" />
  </svg>
);

export const PlayIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 5.5v13l10.5-6.5Z" />
  </Svg>
);

/** Bad light: a sun behind a cloud. */
export const BadLightIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M8 3.5v1.5M3.5 8H5M4.8 4.8l1 1M11.2 4.8l-1 1" />
    <path d="M5.6 10.6A3 3 0 1 1 10.9 7.4" />
    <path d="M7.5 20h10a3.5 3.5 0 0 0 0-7 5 5 0 0 0-9.6 1.2A3 3 0 0 0 7.5 20Z" />
  </Svg>
);
