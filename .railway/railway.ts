/**
 * QUI7 on Railway, as code: Railway's TypeScript config (`railway.json` is no
 * longer read). One service from this repo, deployed only after the GitHub
 * Actions check passes (`checkSuites`, Railway's "Wait for CI"), with a volume
 * at /data holding the uploaded question sets, the event log and the roster.
 *
 * Which branch: production deploys main. Any other environment (a pull
 * request's, such as qui7-pr-1) deploys the branch checked out where you run
 * `railway config apply`, so apply a PR environment from its PR's branch.
 * Naming main elsewhere would point a PR environment back at main.
 *
 * The admin key is set only in Railway: `preserve()` keeps whatever value is
 * there and never writes one here. Set it once per environment, before the
 * first deploy:
 *   railway variable set QUI7_ADMIN_KEY=<24+ random characters> --service qui7
 * The server refuses to start without it.
 *
 * From the repo root, in PowerShell (Git Bash breaks the SDK's CLI check),
 * linked to the project and environment (railway link):
 *   railway config plan     review it: nothing should be destroyed
 *   railway config apply
 */
import { execFileSync } from 'node:child_process';
import { defineRailway, github, preserve, project, service, volume } from 'railway/iac';

/** Where the volume is mounted; the server keeps all its data here (QUI7_DATA_DIR). */
const DATA_DIR = '/data';

/**
 * Every environment's volume sits with its service in asia-southeast1. Declare it
 * exactly as it is, so a plan never moves it: a move is destructive (the sets, the
 * log and the roster). A new environment's volume can be made elsewhere at first;
 * Railway moves it to the service's region on the first deploy, before any data.
 */
const VOLUME_REGION = 'asia-southeast1-eqsg3a';

/** The branch checked out here, for a pull request's environment. */
function currentBranch(): string {
  const branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim();
  if (!branch) throw new Error('Check out the pull request branch before planning a PR environment.');
  return branch;
}

export default defineRailway((ctx) => {
  const branch = ctx.isEnvironment('production') ? 'main' : currentBranch();

  const qui7 = service('qui7', {
    source: github('aakarshsingh/qui7', { branch, checkSuites: true }),
    build: 'npm run build',
    // Node directly, not through npm: npm exits 143 on Railway's SIGTERM at each
    // redeploy, which Railway reports as a crash. The server exits 0 on SIGTERM.
    start: 'node --import tsx src/server/index.ts',
    healthcheck: '/rules/',
    // Restart on failure is Railway's default; this caps the retries.
    deploy: { restartPolicyMaxRetries: 5 },
    // One instance: the game state lives in this process and on its volume.
    replicas: 1,
    env: {
      QUI7_MODE: 'hosted',
      QUI7_DATA_DIR: DATA_DIR,
      QUI7_ADMIN_KEY: preserve(),
    },
    // Matches the volume as it is on Railway, so a plan never moves or replaces it.
    volumeMounts: { [DATA_DIR]: volume('qui7-volume', { sizeMB: 5000, region: VOLUME_REGION }) },
  });

  return project('qui7', { resources: [qui7] });
});
