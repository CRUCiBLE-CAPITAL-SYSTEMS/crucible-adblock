/*******************************************************************************
 * tools/test-gate.mjs v1.0.0 — evidence run for the free-account gate (throwaway Chrome profile, never the user's)
 *   1. fresh install -> sign-in screen opens; default mode = 0 (no filtering); AdBlock Tester score (blocking off)
 *   2. wrong-password sign-in against the real auth service -> clear error (creates no account, sends no email)
 *   3. stand-in signed-in session written to extension storage -> gate opens -> mode restored -> score again
 *   4. sign out -> gated again
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes (temp profile)
 * Usage: node tools/test-gate.mjs <extDir> <outDir>
 ******************************************************************************/
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [ extDir, outDir ] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-gate-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [ '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--disable-features=HardwareMediaKeyHandling,MediaSessionService,GlobalMediaControls', '--headless=new', '--disable-gpu',
    '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--window-size=1280,1000',
    '--enable-unsafe-extension-debugging', 'about:blank' ], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let port;
for ( let i = 0; i < 120 && !port; i++ ) { await sleep(150); try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if ( m.id && pend.has(m.id) ) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
await send('Target.setDiscoverTargets', { discover: true });
const ext = (await send('Extensions.loadUnpacked', { path: path.resolve(extDir) })).result.id;
await sleep(9000);
async function tab(url, background = false) {
    const { result: { targetId } } = await send('Target.createTarget', { url, background });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Runtime.enable', {}, sessionId);
    await send('Page.enable', {}, sessionId);
    return { targetId, sessionId };
}
const ev = async (s, expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, s)).result?.result?.value;
const shot = async (s, f) => { const r = await send('Page.captureScreenshot', { format: 'png' }, s); if ( r.result ) { fs.writeFileSync(path.join(outDir, f), Buffer.from(r.result.data, 'base64')); } };
const out = {};

// 1
const targets = (await send('Target.getTargets')).result.targetInfos;
const welcome = targets.find(t => t.url.includes('/crucible/welcome.html'));
out.welcomeOpenedOnInstall = Boolean(welcome);
const ctl = await tab(`chrome-extension://${ext}/crucible/about.html`, true);
await sleep(1500);
const mode = ( ) => ev(ctl.sessionId, `chrome.runtime.sendMessage({what:'getDefaultFilteringMode'})`);
const score = async label => {
    const t = await tab('https://adblock-tester.com/');
    await sleep(30000);
    const v = await ev(t.sessionId, `((document.body.innerText.match(/(\\d{1,3})\\s*points out of 100/i)||[])[1])||null`);
    await shot(t.sessionId, `gate-${label}-adblock-tester.png`);
    await send('Target.closeTarget', { targetId: t.targetId });
    return v;
};
out.signedOut = { defaultMode: await mode() };
out.signedOut.adblockTesterScore = await score('signed-out');
if ( welcome ) {
    const w = (await send('Target.attachToTarget', { targetId: welcome.targetId, flatten: true })).result.sessionId;
    await send('Runtime.enable', {}, w); await send('Page.enable', {}, w);
    await send('Emulation.setDeviceMetricsOverride', { width: 520, height: 760, deviceScaleFactor: 2, mobile: false }, w);
    await sleep(800);
    await shot(w, 'gate-welcome-screen.png');
    // 2 — wrong password against the real auth service (no account is created, no email is sent)
    await ev(w, `(()=>{document.querySelector('#t-in').click();document.querySelector('#email').value='no-such-user-blocker-test@example.com';
        document.querySelector('#pw').value='wrong-password-123';document.querySelector('#go').click();return 1})()`);
    await sleep(5000);
    out.wrongPasswordMessage = await ev(w, `document.querySelector('#msg').textContent`);
    await shot(w, 'gate-wrong-password.png');
}
const pop = await tab(`chrome-extension://${ext}/popup.html`, true);
await sleep(2500);
await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 300, deviceScaleFactor: 2, mobile: false }, pop.sessionId);
await sleep(500);
await shot(pop.sessionId, 'gate-popup-signed-out.png');
out.popupSignedOut = await ev(pop.sessionId, `(document.querySelector('.cr-gate')||{}).textContent||null`);
await send('Target.closeTarget', { targetId: pop.targetId });

// 3 — stand-in session (tests the gate only; a real sign-in needs a real account)
await ev(ctl.sessionId, `chrome.storage.local.set({crucibleSession:{access_token:'test',refresh_token:'test',expires_at:Date.now()+864e5,
    user:{id:'00000000-0000-0000-0000-000000000000',email:'gate-test@example.com'}}}).then(()=>1)`);
await sleep(5000);
out.signedIn = { defaultMode: await mode() };
out.signedIn.adblockTesterScore = await score('signed-in');

// 4
await ev(ctl.sessionId, `chrome.storage.local.remove('crucibleSession').then(()=>1)`);
await sleep(5000);
out.afterSignOut = { defaultMode: await mode() };

fs.writeFileSync(path.join(outDir, 'gate-report.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(out, null, 1));
ws.close(); chrome.kill(); await sleep(800); fs.rmSync(prof, { recursive: true, force: true });
