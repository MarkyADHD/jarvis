// The "Install Claude for me" button on a real Windows machine: winget really installs Claude Code, a Jarvis that was already
// running finds it, and the sign-in opens in a window. Nobody signs in. node tests/windows/claudesetup.js
const assert = require('assert'), { execFileSync } = require('child_process');
const { Claude } = require('../../src/main/claude'), setup = require('../../src/main/claudesetup');
(async () => {
  assert.equal(setup.found(), '', 'this machine already has Claude Code');
  const c = new Claude(); assert.equal((await c.statusAsync()).connected, false);
  const bin = await setup.installClaude(); console.log('installed at', bin);
  const s = await c.statusAsync(); console.log(s); assert.equal(s.connected, true, 'the running Jarvis did not find it'); assert.equal(c.shell, false);
  assert.equal(await setup.installClaude(), bin);   // pressed again
  assert.equal(await setup.signedIn(bin), false);
  let closed = false; setup.signIn(bin, 60000).then(() => { closed = true; });
  await new Promise(r => setTimeout(r, 15000));
  const ps = q => execFileSync('powershell.exe', ['-NoProfile', '-Command', q], { encoding: 'utf8' }).trim();
  const w = ps("Get-Process | Where-Object MainWindowTitle | ForEach-Object { $_.ProcessName + ': ' + $_.MainWindowTitle }"), cmd = ps("(Get-CimInstance Win32_Process -Filter \"Name='claude.exe'\").CommandLine");
  console.log('windows:\n' + w + '\nrunning: ' + cmd);
  assert.equal(closed, false, 'the sign-in closed by itself'); assert.match(cmd, /auth login/); assert.match(w, /Sign in to Claude|claude/i);
  ps("Stop-Process -Name claude -Force"); await new Promise(r => setTimeout(r, 3000));
  assert.equal(closed, true, 'closing the sign-in was not noticed');
  console.log('ok');
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
