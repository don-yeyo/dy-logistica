const { spawn } = require('child_process');
const path = require('path');

const serverDir = path.resolve(__dirname, '..');
const nodemonBin = path.join(serverDir, 'node_modules', 'nodemon', 'bin', 'nodemon.js');

const env = {
  ...process.env,
  NODE_USE_SYSTEM_CA: process.env.NODE_USE_SYSTEM_CA || '1'
};

const child = spawn(process.execPath, [nodemonBin, 'index.js'], {
  cwd: serverDir,
  stdio: 'inherit',
  env
});

child.on('exit', (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});
