import { build } from 'vite';
import { execFileSync, spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

// Exercise real IndexedDB and React without touching a user's browser profile.
const baseline = process.argv.includes('--baseline');
const bundle = await build({
  plugins: baseline ? [{
    name: 'lume-baseline', enforce: 'pre',
    load(id) {
      const path = id.replaceAll('\\', '/').match(/(lib\/client\/(?:context|virtual-list)\.ts)$/)?.[1];
      if (path) return execFileSync('git', ['show', `b985785:${path}`], { encoding: 'utf8' });
    },
  }] : [],
  configFile: false, define: { __BASELINE__: JSON.stringify(baseline), 'process.env.NODE_ENV': '"production"' }, logLevel: 'error',
  resolve: { alias: { '@': resolve('.'), '@capacitor/core': resolve('tests/mocks/capacitor-core.ts') } },
  build: { write: false, minify: false, lib: { entry: 'tests/browser-check.js', name: 'Check', formats: ['iife'] } },
});
const code = (Array.isArray(bundle) ? bundle[0] : bundle).output[0].code;
const dir = mkdtempSync(join(tmpdir(), 'lume-check-'));
let finish;
const result = new Promise((resolve) => { finish = resolve; });
const server = createServer((req, res) => {
  if (req.url === '/result' && req.method === 'POST') {
    let text = '';
    req.on('data', chunk => { text += chunk; });
    req.on('end', () => { res.end(); finish(text); });
  } else if (req.url === '/check.js') {
    res.setHeader('Content-Type', 'text/javascript'); res.end(code);
  } else {
    res.setHeader('Content-Type', 'text/html'); res.end('<!doctype html><body><script>window.onerror = (message) => fetch("/result", {method:"POST",body:JSON.stringify({error: message})})</script><script src="/check.js"></script>');
  }
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const browser = spawn(process.env.LUME_BROWSER || 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', [
  '--headless=new', '--disable-background-networking', '--no-first-run', '--no-default-browser-check',
  '--disable-sync', `--user-data-dir=${dir}`, `http://127.0.0.1:${server.address().port}/`,
], { windowsHide: true, stdio: 'ignore' });
const timer = setTimeout(() => finish(''), 60000);
browser.on('error', () => finish(''));
try {
  const data = await result;
  if (!data) throw Error('Browser check timed out or failed to start');
  console.log(data);
  if (JSON.parse(data).error) process.exitCode = 1;
} finally {
  clearTimeout(timer);
  server.close(); server.closeAllConnections();
  browser.kill();
  await new Promise(resolve => setTimeout(resolve, 900));
  rmSync(dir, { recursive: true, force: true, maxRetries: 8, retryDelay: 200 });
}
