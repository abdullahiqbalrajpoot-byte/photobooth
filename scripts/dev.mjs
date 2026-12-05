import { spawn } from 'child_process';

const server = spawn(process.execPath, ['server/index.mjs'], {
  stdio: 'inherit',
  env: { ...process.env },
});

const client = spawn(
  process.platform === 'win32' ? 'npx.cmd' : 'npx',
  ['vite', '--host', '127.0.0.1', '--port', '5173'],
  {
    stdio: 'inherit',
    shell: process.platform === 'win32',
    env: { ...process.env },
  }
);

function shutdown() {
  server.kill();
  client.kill();
  process.exit(0);
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
server.on('exit', (code) => {
  if (code !== 0 && code !== null) {
    client.kill();
    process.exit(code);
  }
});
client.on('exit', (code) => {
  if (code !== 0 && code !== null) {
    server.kill();
    process.exit(code);
  }
});
