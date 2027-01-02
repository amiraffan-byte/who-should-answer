// Turns a Vite project (React, Vue or Svelte) into one web page, in memory. Nothing is written into the project.
// node react.mjs <project folder> app         the whole app
// node react.mjs <project folder> <file.tsx>  only that component, or its sample in <file>.preview.tsx
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';

const [, , root, want] = process.argv, slash = p => p.replace(/\\/g, '/');
process.chdir(root);
const read = f => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };
// The preview never gets real keys or addresses: every value in an .env file is replaced before the build.
const fake = k => { process.env[k] = /URL|HOST|ORIGIN|ENDPOINT/i.test(k) ? 'https://preview.invalid' : 'preview'; };
for (const f of readdirSync(root).filter(f => /^\.env/.test(f))) for (const m of read(join(root, f)).matchAll(/^\s*(?:export\s+)?([A-Za-z_]\w*)\s*=/gm)) fake(m[1]);
Object.keys(process.env).filter(k => /^(VITE_|PUBLIC_|SUPABASE_)/.test(k)).forEach(fake);
['VITE_SUPABASE_URL', 'VITE_SUPABASE_ANON_KEY'].forEach(fake);

const need = createRequire(join(root, 'package.json')), has = n => { try { need.resolve(n); return true; } catch { return existsSync(join(root, 'node_modules', n)); } };
const vite = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
const ENTRY = 'virtual:live-build', own = id => !/node_modules/.test(id);
// Only one component: find it, give it what most screens expect around it, and say so when it needs data.
const entry = file => {
  const sample = file.replace(/\.(tsx|jsx)$/, '.preview.$1'), from = existsSync(sample) ? sample : file;
  const main = read(join(root, 'index.html')).match(/<script[^>]*type="module"[^>]*src="\/?([^"]+)"/)?.[1] || 'src/main.tsx';
  const css = [...read(join(root, main)).matchAll(/^import\s+['"](\.[^'"]+\.css)['"]/gm)].map(m => `import ${JSON.stringify(slash(resolve(root, dirname(main), m[1])))};`).join('\n');
  return `${css}
import React from 'react';
import { createRoot } from 'react-dom/client';
${has('react-router-dom') ? "import { MemoryRouter } from 'react-router-dom';" : ''}
${has('@tanstack/react-query') ? "import { QueryClient, QueryClientProvider } from '@tanstack/react-query';" : ''}
import * as M from ${JSON.stringify(slash(from))};
const h = React.createElement, ok = x => typeof x === 'function' || (x && typeof x === 'object' && x.$$typeof);
const name = ok(M.default) ? 'default' : Object.keys(M).find(k => /^[A-Z]/.test(k) && !/^[A-Z0-9_]+$/.test(k) && ok(M[k]));
const note = t => h('p', { style: { font: '16px/1.5 system-ui', padding: 24, color: '#555' } }, t);
class Safe extends React.Component { state = { bad: false }; static getDerivedStateFromError() { return { bad: true }; } render() { return this.state.bad ? note('This part needs sample data before it can be shown.') : this.props.children; } }
let e = name ? h(M[name]) : note('This file has no screen of its own.');
${has('react-router-dom') ? 'e = h(MemoryRouter, null, e);' : ''}
${has('@tanstack/react-query') ? 'e = h(QueryClientProvider, { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) }, e);' : ''}
createRoot(document.getElementById('root')).render(h(Safe, null, h(React.Suspense, { fallback: null }, e)));`;
};
const ours = {
  name: 'live-build', enforce: 'pre',
  // One file comes out, so a project's own way to split files is left out.
  config: c => { const r = c.build?.rollupOptions, o = [r?.output].flat()[0]; if (o) delete o.manualChunks; },
  resolveId: { order: 'pre', async handler(id, from, o) {
    if (id === ENTRY) return '\0' + ENTRY;
    if (!from || /^[./\0]|^[a-z]:/i.test(id)) return null;
    // A package that is not installed here becomes an empty one, so that the rest can still be shown.
    return (await this.resolve(id, from, { ...o, skipSelf: true })) || (/^(@[\w-]+\/)?[\w.-]+/.test(id) && !id.startsWith('@/') ? '\0missing:' + id : null);
  } },
  load: id => id === '\0' + ENTRY ? entry(want) : id.startsWith('\0missing:') ? { code: 'const p = new Proxy(function () {}, { get: (t, k) => k === "then" ? undefined : k === Symbol.toPrimitive ? () => "" : p, apply: () => p, construct: () => p }); export default p; export const __all = p;', syntheticNamedExports: '__all' } : null,
  // The frame has no address of its own, so an app that reads the address starts at its home screen.
  transform: (code, id) => !own(id) || id.startsWith('\0') || !/\b(createBrowserRouter|BrowserRouter)\b/.test(code) ? null : { code: code.replace(/\bcreateBrowserRouter\b/g, 'createMemoryRouter').replace(/\bBrowserRouter\b/g, 'MemoryRouter'), map: null }
};
// Tailwind 3 normally reads every file of the project, which is slow in a big one. One component needs only the files it uses.
const used = file => { const seen = new Set(), todo = [file, file.replace(/\.(tsx|jsx)$/, '.preview.$1')]; while (todo.length && seen.size < 400) { const f = todo.pop(); if (seen.has(f) || !existsSync(f)) continue; seen.add(f);
  for (const m of read(f).matchAll(/(?:from|import)\s*\(?\s*['"]((?:\.|@\/)[^'"]+)['"]/g)) { const b = m[1].startsWith('@/') ? join(root, 'src', m[1].slice(2)) : resolve(dirname(f), m[1]); const hit = ['', '.tsx', '.ts', '.jsx', '.js', '/index.tsx', '/index.ts'].map(x => b + x).find(x => /\.[jt]sx?$/.test(x) && existsSync(x)); if (hit) todo.push(hit); } } return [...seen].map(slash); };
const style = async () => { try { if (!/^3\./.test(need('tailwindcss/package.json').version)) return {}; const c = ['js', 'cjs', 'mjs', 'ts'].map(x => join(root, 'tailwind.config.' + x)).find(existsSync); if (!c) return {}; return { css: { postcss: { plugins: [need('tailwindcss')({ ...need('tailwindcss/loadConfig')(c), content: used(want) })] } } }; } catch { return {}; } };
const quiet = () => {}, app = want === 'app';
const out = await vite.build({ ...(app ? {} : await style()), root, base: './', logLevel: 'silent', customLogger: { info: quiet, warn: quiet, warnOnce: quiet, error: quiet, clearScreen: quiet, hasErrorLogged: () => false, hasWarned: false }, plugins: [ours],
  build: { write: false, sourcemap: false, cssCodeSplit: false, assetsInlineLimit: 60000, modulePreload: false, reportCompressedSize: false, copyPublicDir: false, rollupOptions: { ...(app ? {} : { input: ENTRY }), output: { inlineDynamicImports: true } } } });
const files = [out].flat().flatMap(o => o.output), text = f => String(f.source ?? f.code), safe = t => t.replace(/<\/script/gi, '<\\/script');
if (app) {
  const named = u => files.find(f => f.fileName === u.replace(/^\.?\//, '').split('?')[0]);
  process.stdout.write(text(files.find(f => f.fileName.endsWith('.html')))
    .replace(/<link\b[^>]*href="([^"]+)"[^>]*>/gi, (m, u) => /stylesheet/i.test(m) && named(u) ? `<style>${text(named(u))}</style>` : m)
    .replace(/<script\b[^>]*src="([^"]+)"[^>]*><\/script>/gi, (m, u) => named(u) ? `<script type="module">${safe(text(named(u)))}</script>` : m));
} else process.stdout.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><style>${files.filter(f => f.fileName.endsWith('.css')).map(text).join('\n')}</style></head><body><div id="root"></div><script type="module">${safe(text(files.find(f => f.type === 'chunk')))}</script></body></html>`);
