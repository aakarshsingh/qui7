/**
 * QUI7 on Railway, as code: Railway's TypeScript config (`railway.json` is no
 * longer read). One service built from this repo's main branch, deployed only
 * after the GitHub Actions check passes (`checkSuites`, Railway's "Wait for
 * CI"), with a volume at /data holding the uploaded question sets, the event
 * log and the roster.
 *
 * The admin key is set only in Railway: `preserve()` keeps whatever value is
 * there and never writes one here. Set it once, before the first deploy:
 *   railway variable set QUI7_ADMIN_KEY=<24+ random characters> --service qui7
 * The server refuses to start without it.
 *
 * From the repo root, linked to the project (railway link):
 *   railway config plan     review: one service, one volume, three variables, one replica
 *   railway config apply
 */
import { defineRailway, github, preserve, project, service, volume } from 'railway/iac';

/** Where the volume is mounted; the server keeps all its data here (QUI7_DATA_DIR). */
const DATA_DIR = '/data';

export default defineRailway(() => {
  const qui7 = service('qui7', {
    source: github('aakarshsingh/qui7', { branch: 'main', checkSuites: true }),
    build: 'npm run build',
    start: 'npm start',
    healthcheck: '/rules/',
    deploy: { restartPolicyType: 'ON_FAILURE', restartPolicyMaxRetries: 5 },
    // One instance: the game state lives in this process and on its volume.
    replicas: 1,
    env: {
      QUI7_MODE: 'hosted',
      QUI7_DATA_DIR: DATA_DIR,
      QUI7_ADMIN_KEY: preserve(),
    },
    // Matches the volume as created on Railway, so a plan never replaces it.
    volumeMounts: { [DATA_DIR]: volume('qui7-volume', { sizeMB: 5000, region: 'asia-southeast1-eqsg3a' }) },
  });

  return project('qui7', { resources: [qui7] });
});
