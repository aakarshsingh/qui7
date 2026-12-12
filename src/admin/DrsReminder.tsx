/** Who still has DRS, for the host to say aloud: at Tea, and before the last over (first-game feedback 6). */
import { drsInHand } from '../shared/game/reducer';
import type { AdminView } from '../shared/views';

export function DrsReminder({ view, last = false }: { view: AdminView; last?: boolean }) {
  const teams = drsInHand(view);
  if (teams.length === 0) return null;
  return (
    <p class="drs-reminder">
      <strong>{last ? 'Last chance for DRS' : 'Remind them: DRS still in hand'}:</strong> {teams.join(', ')}
    </p>
  );
}
