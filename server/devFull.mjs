import { spawn } from 'node:child_process';
import path from 'node:path';

const cwd = process.cwd();
const serverEntry = path.resolve(cwd, 'server', 'ttsServer.mjs');
const viteEntry = path.resolve(cwd, 'node_modules', 'vite', 'bin', 'vite.js');

const children = [];
let shuttingDown = false;

function shutdown(exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const child of children) {
    if (!child.killed) {
      try {
        child.kill('SIGTERM');
      } catch {
        // Ignore child cleanup errors
      }
    }
  }
  setTimeout(() => process.exit(exitCode), 150);
}

function startChild(name, entryPath) {
  const child = spawn(process.execPath, [entryPath], {
    cwd,
    env: process.env,
    stdio: 'inherit',
  });
  children.push(child);

  child.on('error', (err) => {
    console.error(`[dev:full] Failed to start ${name}:`, err);
    shutdown(1);
  });

  child.on('exit', (code, signal) => {
    if (!shuttingDown) {
      console.log(
        `[dev:full] ${name} exited (${signal ?? `code ${code ?? 0}`}), stopping remaining process...`
      );
      shutdown(typeof code === 'number' ? code : 0);
    }
  });

  return child;
}

process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

console.log('[dev:full] Starting AgriPulse Express ML/TTS backend and Vite dev server...');
startChild('Express ML/TTS server', serverEntry);
startChild('Vite dev server', viteEntry);
