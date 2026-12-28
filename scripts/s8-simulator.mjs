// No provider credentials, DNS, external URLs or network client. Run under the private local launcher.
import { execFileSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

export const transport = Object.freeze({
  mode: 'simulated', project: 'socrates', domain: 'mail.socratesreviews.com',
  daily: 100, monthly: 3000, externalDelivery: false,
});

export function tick() {
  if (process.env.DOCKER_HOST !== 'unix://' + process.cwd() + '/.git/v6/config/colima/s6/docker.sock') {
    throw Error('Isolated synthetic profile required');
  }
  const input = "begin; set local socrates.synthetic='s8'; select correspondence.simulate(); commit;";
  return Number(execFileSync('docker',['exec','-i','s5db','psql','-XqAt','-U','postgres','-v','ON_ERROR_STOP=1'],
    { input, stdio:['pipe','pipe','ignore'],encoding:'utf8',timeout:10000 }).trim());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  do {
    try { tick(); }
    catch { console.error('Synthetic dispatch unavailable. Queue retained.'); process.exitCode = 1; break; }
    if (!process.argv.includes('--watch')) break;
    await sleep(3000);
  } while (true);
}
