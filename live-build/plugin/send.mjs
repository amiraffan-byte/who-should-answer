// Sends one step of Claude's work to the live build database. It never stops or slows the work: any failure is ignored.
import { readFileSync, writeFileSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname, basename, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const at = Date.now();
const here = dirname(fileURLToPath(import.meta.url));
const MAX = 50000;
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
  if (!WEB.test(file) || /bliss-helper/i.test(file)) return '';
  let t = load(file);
  if (/\.html?$/i.test(file)) {
    const local = u => u && !/^([a-z]+:|\/|#)|\.\.|secret|credential/i.test(u) ? load(resolve(dirname(file), u.split('?')[0])) : '';
    t = t.replace(/<link\b[^>]*>/gi, m => { const u = /stylesheet/i.test(m) && m.match(/href=["']([^"']+)/i)?.[1], c = local(u); return c ? `<style data-f="${basename(u.split('?')[0])}">${c}</style>` : m; })
      .replace(/<script\b[^>]*src=["']([^"']+)["'][^>]*><\/script>/gi, (m, u) => { const c = local(u); return c ? `<script data-f="${basename(u.split('?')[0])}"${/type=["']module/i.test(m) ? ' type="module"' : ''}>${c.replace(/<\/script/gi, '<\\/script')}</script>` : m; });
  }
  t = clean(t);
  return t.length > BIG ? '' : t;
};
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
  else return null;
  if (/^(say|report)$/.test(d.kind) && !d.text) return null;
  if (file) d.file = basename(file.replace(/\\/g, '/'));
  // Company code stays out: the step shows, but not the file name or the code.
  if (/bliss-helper/i.test(file)) { d.file = 'a Bliss Helper file'; d.text = ''; }
  if (/^\.env|\.pem$|\.key$|credential|secret/i.test(d.file)) d.text = '';
  const talk = /^(prompt|ask|say|report|stop)$/.test(d.kind), tidy = x => talk ? clean(x).replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]').replace(/\+\d{1,3}[\s-]?\d[\d\s-]{6,}\d/g, '[phone]').slice(0, 4000) : clean(x).slice(0, MAX);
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
const main = () => {
  const d = event(JSON.parse(readFileSync(0, 'utf8')), at);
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
  const fields = Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: v }]));
  const r = curl(`https://firestore.googleapis.com/v1/projects/${w.project}/databases/(default)/documents/events`, { fields }, c.token);
  if (r.error) throw new Error('save: ' + r.error.message);
};
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) try { main(); } catch (e) { if (process.env.LIVE_BUILD_DEBUG) console.error(e.message); }
