// Local emulators with every server HyperCBT calls: its own functions plus
// Dawn's (quality-tools/dawn/functions: dawnRun, the wallet, top-ups).
// firebase.emulators.json is firebase.json plus Dawn's codebase; it's for
// the emulators only, so `firebase deploy` here never touches Dawn.
import { spawnSync } from 'node:child_process'

const run = spawnSync(
  'firebase',
  ['emulators:start', '--config', 'firebase.emulators.json', '--only', 'auth,firestore,functions', '--project', 'quality-toolsx'],
  // Two codebases take longer than the default 10 s to load.
  { stdio: 'inherit', shell: true, env: { ...process.env, FUNCTIONS_DISCOVERY_TIMEOUT: '60' } },
)
process.exit(run.status ?? 1)
