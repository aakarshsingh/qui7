/**
 * The one way runs are written, on every page: +3, −5 (a true minus, not a
 * hyphen) and 0. A total is written without the plus.
 */
export function runsText(runs: number, { plus = true }: { plus?: boolean } = {}): string {
  if (runs < 0) return `−${-runs}`;
  return runs > 0 && plus ? `+${runs}` : String(runs);
}
