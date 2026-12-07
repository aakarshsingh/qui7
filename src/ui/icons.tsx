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

/**
 * The No. 7 jersey for a Thala: an India blue shirt with an orange 7, colours
 * only, with no badge, name or maker's mark. The 7 is drawn as a shape, so it
 * needs no font. Its edge follows the board it is on (`--jersey-edge`): white
 * on claret, black on yellow.
 */
export const JerseyIcon = ({ title, class: cls }: IconProps) => (
  <svg class={`icon jersey ${cls ?? ''}`} viewBox="0 0 32 32" role={title ? 'img' : undefined} aria-hidden={title ? undefined : true}>
    {title ? <title>{title}</title> : <></>}
    <path
      class="shirt"
      d="M10.5 2.5 1.5 7l2.6 8 4-1.5V30h15.8V13.5l4 1.5 2.6-8-9-4.5c-1 2.6-3 3.8-5.5 3.8S11.5 5.1 10.5 2.5Z"
      fill="#1a55b0"
      stroke="#fffaf0"
      stroke-width="1.8"
      stroke-linejoin="round"
    />
    <path d="M10.6 11.8h10.6l-5.4 14.6" fill="none" stroke="#ff9a3c" stroke-width="4.4" />
  </svg>
);

/** A team's Thalas: a jersey each, and from three one jersey and "×3". */
export const Jerseys = ({ count, pop }: { count: number; /** Draws this jersey (from 0) popping in. */ pop?: (i: number) => boolean }) => {
  const one = (i: number) => <JerseyIcon key={i} title="Thala" class={pop?.(i) ? 'pop' : ''} />;
  if (count <= 0) return null;
  return (
    <span class="jerseys-x">
      {count < 3 ? Array.from({ length: count }, (_, i) => one(i)) : [one(count - 1), `×${count}`]}
    </span>
  );
};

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
