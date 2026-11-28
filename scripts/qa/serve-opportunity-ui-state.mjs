/** Local-only mounted component proof. Open the printed URL in Codex Chrome. */
import { build } from 'esbuild';
import { createServer } from 'node:http';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
const output = await mkdtemp(join(tmpdir(), '10n-783-ui-'));
await build({
  entryPoints: [resolve('scripts/qa/test-opportunity-ui-state.tsx')],
  outfile: join(output, 'proof.js'), bundle: true, platform: 'browser', jsx: 'automatic',
  loader: { '.module.css': 'local-css' },
  define: { 'process.env.NODE_ENV': '"development"', 'process.env': '{}' },
  banner: { js: 'globalThis.IS_REACT_ACT_ENVIRONMENT = true;' },
});
await writeFile(join(output, 'index.html'), '<!doctype html><html><head><meta charset="utf-8"><link rel="stylesheet" href="/proof.css"></head><body><script src="/proof.js"></script></body></html>');
const files = { '/': ['index.html', 'text/html'], '/proof.js': ['proof.js', 'text/javascript'], '/proof.css': ['proof.css', 'text/css'] };
const server = createServer(async (request, response) => {
  const file = files[request.url];
  if (!file) { response.writeHead(404).end(); return; }
  response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' });
  response.end(await readFile(join(output, file[0])));
});
server.listen(0, '127.0.0.1', () => console.log(`Open http://127.0.0.1:${server.address().port} in Codex Chrome; expect PASS. No database or provider transport is used.`));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(async () => { await rm(output, { recursive: true, force: true }); process.exit(0); }));
