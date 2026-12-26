// "Install Claude for me" (HUD): Claude Code through winget, then Claude's own sign-in in a window of its own.
const { execFile } = require('child_process');
const { resolveBin, claudeEnv } = require('./claude');

const WINGET = ['install', '--id', 'Anthropic.ClaudeCode', '--exact', '--source', 'winget', '--silent', '--accept-package-agreements', '--accept-source-agreements'];
const run = (file, args, o = {}) => new Promise(res => execFile(file, args, { windowsHide: true, env: claudeEnv(), ...o }, (e, out) => res({ missing: e?.code === 'ENOENT', out: String(out || '') })));
// Where Claude Code is, or '' without one. Looked up on disk: Windows doesn't tell a running app that the PATH has changed.
const found = () => { const r = resolveBin('claude'); return r.bin === 'claude' ? '' : r.bin; };

async function installClaude() {
  const r = await run('winget.exe', WINGET, { timeout: 900000 });
  // Judged by whether Claude is there, not winget's exit code: "already installed" counts as a failure to winget.
  if (found()) return found();
  if (r.missing) throw new Error('this PC has no winget, the Windows app installer. Get "App Installer" from the Microsoft Store, then press the button again');
  const why = r.out.split(/[\r\n]+/).map(l => l.trim()).filter(l => /[a-z]{3}/i.test(l)).pop();
  throw new Error('winget could not install Claude Code' + (why ? `: ${why.slice(0, 200)}` : ''));
}
const signedIn = async bin => { try { return JSON.parse((await run(bin, ['auth', 'status'], { timeout: 30000 })).out).loggedIn === true; } catch { return false; } };
// start: a window he can see, with a keyboard, in case Claude asks him to paste a code. Back when it closes.
const signIn = (bin, ms = 600000) => run('cmd.exe', ['/d', '/c', `start "Sign in to Claude" /wait "${bin}" auth login`], { windowsVerbatimArguments: true, timeout: ms });

let running;
const install = say => running ||= go(say).finally(() => { running = null; });
async function go(say) {
  if (process.platform !== 'win32') throw new Error('this button is for Windows. Install Claude Code from claude.com/claude-code');
  let bin = found();
  if (!bin) { say({ text: 'Step 1 of 2: installing Claude Code. This can take a few minutes' }); bin = await installClaude(); }
  if (await signedIn(bin)) return;
  say({ text: 'Step 2 of 2: sign in to Claude in the browser page that just opened' });
  await signIn(bin);
  if (!await signedIn(bin)) throw new Error('Claude Code is installed, but you are not signed in yet. Press the button again to sign in');
}
module.exports = { install, installClaude, signedIn, signIn, found, WINGET };
