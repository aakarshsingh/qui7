/**
 * A grey roller shutter: an over whose theme is still locked. It covers the
 * board it stands for and holds no text, so there is nothing behind it to find.
 */
export const Shutter = ({ label = 'Locked', class: cls }: { label?: string; class?: string }) => (
  <span class={`shutter ${cls ?? ''}`} role="img" aria-label={label} />
);
