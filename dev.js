const { spawn, execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const rootDir = __dirname;
const backendDir = path.join(rootDir, 'backend');
const frontendDir = path.join(rootDir, 'frontend');

function ensureInstalled(dir, label, includeDev = true) {
  const marker = path.join(dir, 'node_modules');
  if (fs.existsSync(marker) && fs.readdirSync(marker).length > 0) {
    return;
  }
  console.log(`[dev] Installing ${label} dependencies...`);
  const cmd = includeDev ? `npm install --prefix "${dir}" --include=dev` : `npm install --prefix "${dir}"`;
  execSync(cmd, { stdio: 'inherit', cwd: rootDir });
}

ensureInstalled(backendDir, 'backend', true);
ensureInstalled(frontendDir, 'frontend', true);

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

const children = [
  {
    name: 'backend',
    proc: spawn(npmCmd, ['run', 'dev', '--prefix', backendDir], {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env, PORT: '4000' },
    }),
  },
  {
    name: 'frontend',
    proc: spawn(npmCmd, ['run', 'dev', '--prefix', frontendDir], {
      cwd: rootDir,
      stdio: 'inherit',
      env: { ...process.env, PORT: '3000' },
    }),
  },
];

let shuttingDown = false;
function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) {
    try {
      if (!c.proc.killed) c.proc.kill('SIGTERM');
    } catch (_) {}
  }
  setTimeout(() => process.exit(code), 300).unref();
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

for (const c of children) {
  c.proc.on('exit', (code, signal) => {
    if (shuttingDown) return;
    console.error(`[dev] ${c.name} exited unexpectedly (code=${code}, signal=${signal})`);
    if (c.name === 'frontend') {
      shutdown(code ?? 1);
    }
  });
}
