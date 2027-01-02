// Sends one step of Claude's work to the live build database. It never stops or slows the work: any failure is ignored.
import { readFileSync, writeFileSync, statSync, existsSync, rmSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = Date.now();
const here = dirname(fileURLToPath(import.meta.url));
const MAX = 50000;
// Bliss Helper code is shown, but its data files are not, and emails and phone numbers in it are blanked out.
// It is known by its folder, or by the repository that the folder belongs to.
const COMPANY = /bliss-?helper/i;
const up = (file, hit) => { for (let d = dirname(file), i = 0; i < 20; i++) { if (hit(d)) return d; const n = dirname(d); if (n === d) return ''; d = n; } return ''; };
const CODE = /\.(tsx?|jsx?|mjs|css|html)$/i;
const mask = t => t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d/g, '[phone]');
// In a finished screen a number can be part of the program, so only numbers inside text are blanked out.
const maskScreen = t => t.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/(["'`>]\s*)\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d/g, '$1[phone]');
export const company = file => {
  if (!file) return false;
  if (COMPANY.test(file)) return true;
  const top = up(file, d => existsSync(join(d, '.git')));
  if (!top) return false;
  const g = join(top, '.git');
  try { return COMPANY.test(readFileSync(statSync(g).isDirectory() ? join(g, 'config') : g, 'utf8')); } catch { return true; }
};
// Long text travels packed, which keeps the free database from filling up.
export const pack = t => t.length > 2000 && !t.startsWith('gz:') ? 'gz:' + gzipSync(t).toString('base64') : t;
// Only the words a person wrote. In a Claude project a prompt arrives inside an envelope, and some "prompts" are system messages.
export const words = t => {
  const un = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#34;|&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&').trim();
  const mine = [...t.matchAll(/<message [^>]*from="human"[^>]*>([\s\S]*?)<\/message>/g)].pop() || [...t.matchAll(/<cited [^>]*author="user"[^>]*>([\s\S]*?)<\/cited>/g)].pop();
  if (mine) return un(mine[1]);
  return /^\s*(<[a-z]|\[SYSTEM)|<wake |<relay |<task-notification|<agent-message|SubagentHandback|\[Subagent hand-back\]|^\s*Another Claude session sent/.test(t) ? '' : t.trim();
};
// Keys and passwords are blanked out before anything is sent.
export const clean = t => t
  .replace(/-----BEGIN [^-]*PRIVATE KEY-----[\s\S]*?-----END [^-]*-----/g, '[hidden]')
  .replace(/\b(sk|pk|rk|ghp|gho|ghs|github_pat|xox[abp]|AKIA|AIza|sbp|eyJ)[-_A-Za-z0-9.]{16,}/g, '[hidden]')
  .replace(/((?:password|passwd|secret|token|api[_-]?key)["']?\s*[:=]\s*["'])[^"']{6,}/gi, '$1[hidden]');
// The whole web file as it is now, so that the page can show the screen being built. A page gets its own local styles and scripts put inside it.
const WEB = /\.(html?|css|js|svg)$/i, BIG = 200000;
const load = f => { try { return statSync(f).size > BIG ? '' : readFileSync(f, 'utf8'); } catch { return ''; } };
export const whole = file => {
  if (!WEB.test(file)) return '';
  let t = load(file);
  if (/\.html?$/i.test(file)) {
    const local = u => u && !/^([a-z]+:|\/|#)|\.\.|secret|credential/i.test(u) ? load(resolve(dirname(file), u.split('?')[0])) : '';
    t = t.replace(/<link\b[^>]*>/gi, m => { const u = /stylesheet/i.test(m) && m.match(/href=["']([^"']+)/i)?.[1], c = local(u); return c ? `<style data-f="${basename(u.split('?')[0])}">${c}</style>` : m; })
      .replace(/<script\b[^>]*src=["']([^"']+)["'][^>]*><\/script>/gi, (m, u) => { const c = local(u); return c ? `<script data-f="${basename(u.split('?')[0])}"${/type=["']module/i.test(m) ? ' type="module"' : ''}>${c.replace(/<\/script/gi, '<\\/script')}</script>` : m; });
  }
  t = clean(t);
  if (company(file)) t = maskScreen(t);
  return t.length > BIG ? '' : t;
};
const one = x => String(x || '').replace(/\s+/g, ' ').trim();
export const event = (h, at) => {
  const i = h.tool_input || {}, r = h.tool_response || {}, e = h.hook_event_name, t = h.tool_name, file = String(i.file_path || '');
  const d = { at, session: String(h.session_id || ''), agent: String(h.agent_id || ''), kind: '', text: '', file: '', project: '', more: '', ref: '', to: '', full: '' };
  const root = file.match(/^\/home\/user\/([^/]+)\//);
  d.project = root ? root[1] : basename(String(h.cwd || '').replace(/\\/g, '/'));
  if (e === 'UserPromptSubmit') { d.kind = 'prompt'; d.text = words(String(h.prompt || '')); if (!d.text || d.agent) return null; }
  else if (e === 'SubagentStart') d.kind = 'start';
  else if (e === 'SubagentStop' || e === 'Stop') { d.kind = 'stop'; d.text = String(h.last_assistant_message || ''); }
  // The task Claude gives an agent, sent before the agent starts.
  else if (e === 'PreToolUse' && t === 'Agent') { d.kind = 'ask'; d.text = String(i.description || 'a task'); d.more = String(i.prompt || ''); d.ref = String(h.tool_use_id || ''); }
  else if (e !== 'PostToolUse') return null;
  else if (t === 'Write') { d.kind = 'write'; d.text = String(i.content || ''); }
  else if (t === 'Edit') { d.kind = 'edit'; d.text = String(i.new_string || ''); }
  else if (t === 'Read') d.kind = 'read';
  else if (t === 'Bash') { d.kind = 'run'; d.text = String(i.description || 'a command'); }
  else if (t === 'Agent') { if (!r.agentId) return null; d.kind = 'name'; d.agent = String(r.agentId); d.text = String(i.description || ''); d.ref = String(h.tool_use_id || ''); }
  // What agents say: a finished agent's report, a message to another agent, and Claude's reply in a project.
  else if (t === 'SubagentHandback') { d.kind = 'report'; d.text = String(i.message || ''); }
  else if (t === 'SendMessage') { d.kind = 'say'; d.text = String(typeof i.message === 'string' ? i.message : i.summary || ''); d.to = String(i.to || ''); }
  else if (t === 'mcp__hearthbot__post_message') { d.kind = 'say'; d.text = String(i.text || ''); d.to = 'you'; }
  // The to-do list of an agent, which becomes its bars. A list that arrives whole is a plan, one line for each job: status|name.
  else if (t === 'TaskCreate') { d.kind = 'job'; d.text = String(i.subject || ''); d.more = String(i.activeForm || ''); d.ref = String(r.task?.id ?? JSON.stringify(r).match(/#(\d+)/)?.[1] ?? ''); }
  else if (t === 'TaskUpdate') { d.kind = 'job'; d.text = String(i.subject || ''); d.more = String(i.activeForm || ''); d.ref = String(i.taskId || ''); d.to = String(i.status || ''); }
  else if (t === 'TodoWrite') { d.kind = 'plan'; d.text = [i.todos || []].flat().map(x => `${x.status}|${one(x.content)}`).join('\n'); }
  else if (t === 'mcp__hearthbot__update_progress_checklist') { d.kind = 'plan'; d.text = [...String(i.text || '').matchAll(/^\s*([✓✱○])\s*(.+)$/gm)].map(m => `${{ '✓': 'completed', '✱': 'in_progress', '○': 'pending' }[m[1]]}|${one(m[2])}`).join('\n'); }
  else return null;
  if (d.kind === 'plan' && !d.text) return null;
  if (/^(say|report)$/.test(d.kind) && !d.text) return null;
  if (file) d.file = basename(file.replace(/\\/g, '/'));
  const ours = company(file);
  if (ours) d.text = CODE.test(file) ? mask(d.text).replace(/(?<![\d.#])[3689]\d{3}[\s-]?\d{4}(?![\d.])/g, '[phone]') : '';
  if (/^\.env|\.pem$|\.key$|credential|secret/i.test(d.file)) d.text = '';
  const talk = /^(prompt|ask|say|report|stop|plan|job)$/.test(d.kind), tidy = x => talk ? mask(clean(x)).slice(0, 4000) : clean(x).slice(0, MAX);
  d.text = tidy(d.text); d.more = tidy(d.more);
  if (/^(write|edit)$/.test(d.kind) && d.text) d.full = whole(file);
  return d;
};
const curl = (url, body, token) => {
  const a = ['-sS', '-m', '8', '-H', 'Content-Type: application/json', '--data-binary', '@-', url];
  if (token) a.unshift('-H', 'Authorization: Bearer ' + token);
  const r = spawnSync('curl', a, { input: JSON.stringify(body), encoding: 'utf8', windowsHide: true });
  return JSON.parse(r.stdout || '{}');
};
// A React, Vue or Svelte screen needs a build before it can be seen. One build runs at a time, and a save during a build starts one more.
const APP = /\.(tsx|jsx|vue|svelte|ts|js|css|html)$/i;
export const project = file => APP.test(file) ? up(file, d => existsSync(join(d, 'package.json')) && existsSync(join(d, 'index.html')) && existsSync(join(d, 'node_modules/vite'))) : '';
// A big company app cannot run here without its data, so only the component that was changed is shown.
const screen = (root, file, send) => {
  const lock = join(tmpdir(), 'live-build-' + Buffer.from(root).toString('hex').slice(-60)), again = lock + '.again', part = /\.(tsx|jsx)$/i.test(file), ours = company(file);
  if (ours && !part) return;
  try { if (Date.now() - statSync(lock).mtimeMs < 9e4) { writeFileSync(again, file); return; } } catch {}
  const build = want => {
    const r = spawnSync(process.execPath, [join(here, 'react.mjs'), root, want], { encoding: 'utf8', timeout: 4e4, maxBuffer: 2e7, windowsHide: true });
    if (r.status !== 0 && process.env.LIVE_BUILD_DEBUG) console.error(r.stderr);
    const t = r.status === 0 && r.stdout ? pack((ours ? maskScreen : x => x)(clean(r.stdout))) : '';
    return t.length < 9e5 ? t : '';
  };
  try {
    for (let i = 0; i < 4; i++) {
      writeFileSync(lock, ''); rmSync(again, { force: true });
      const one = file.replace(/\.preview(?=\.[jt]sx$)/i, ''), full = (!ours && build('app')) || (part && build(one));
      if (full) send(full, basename(file));
      if (!existsSync(again)) break;
      file = readFileSync(again, 'utf8') || file;
    }
  } finally { rmSync(lock, { force: true }); }
};
const main = () => {
  const h = JSON.parse(readFileSync(0, 'utf8')), d = event(h, at);
  if (!d) return;
  const w = JSON.parse(readFileSync(join(here, 'writer.json'), 'utf8')), cache = join(tmpdir(), 'live-build-' + w.project + '.json');
  let c = {};
  try { c = JSON.parse(readFileSync(cache, 'utf8')); } catch {}
  if (!(c.until > Date.now())) {
    const r = curl(`https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${w.apiKey}`, { email: w.email, password: w.password, returnSecureToken: true });
    if (!r.idToken) throw new Error('sign-in: ' + JSON.stringify(r.error?.message));
    c = { token: r.idToken, until: Date.now() + 50 * 6e4 };
    writeFileSync(cache, JSON.stringify(c), { mode: 0o600 });
  }
  const save = d => {
    const fields = Object.fromEntries(Object.entries({ ...d, full: pack(d.full) }).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }]));
    const r = curl(`https://firestore.googleapis.com/v1/projects/${w.project}/databases/(default)/documents/events`, { fields }, c.token);
    if (r.error) throw new Error('save: ' + r.error.message);
  };
  save(d);
  const root = /^(write|edit)$/.test(d.kind) && d.text ? project(String(h.tool_input.file_path)) : '';
  if (root) screen(root, resolve(String(h.tool_input.file_path)), (full, file) => save({ ...d, at: Date.now(), kind: 'screen', text: '', file, full }));
};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) try { main(); } catch (e) { if (process.env.LIVE_BUILD_DEBUG) console.error(e.message); }
