/*******************************************************************************
 * tools/diag-chrome.mjs v1.0.0 — dump the extension's live DNR state from a throwaway Chrome profile:
 * enabled rulesets, broad host access, dynamic/session strict-block rules, matched-rule API results.
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes (temp profile)
 * Usage: node tools/diag-chrome.mjs <extDir> [waitMs] [url-to-visit-first]
 ******************************************************************************/
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [ extDir, waitArg, visit ] = process.argv.slice(2);
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-diag-'));
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [ '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--disable-features=HardwareMediaKeyHandling,MediaSessionService,GlobalMediaControls', '--headless=new', '--disable-gpu',
    '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--enable-unsafe-extension-debugging', 'about:blank' ],
    { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let port;
for ( let i = 0; i < 120 && !port; i++ ) { await sleep(150); try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map();
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if ( m.id && pend.has(m.id) ) { pend.get(m.id)(m); pend.delete(m.id); } });
const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const ext = (await send('Extensions.loadUnpacked', { path: path.resolve(extDir) })).result.id;
await sleep(Number(waitArg || 15000));
async function tab(url, background = false) {
    const { result: { targetId } } = await send('Target.createTarget', { url, background });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Runtime.enable', {}, sessionId);
    return { targetId, sessionId };
}
if ( visit ) { const t = await tab(visit); await sleep(8000);
    const r = await send('Runtime.evaluate', { expression: 'location.href', returnByValue: true }, t.sessionId);
    console.log('visited ->', r.result?.result?.value); }
const p = await tab(`chrome-extension://${ext}/crucible/about.html`, true);
await sleep(2000);
const expr = `(async()=>{const d=chrome.declarativeNetRequest;
 const dyn=await d.getDynamicRules(); const ses=await d.getSessionRules();
 const sb=r=>r.action.type==='redirect'&&JSON.stringify(r.action).includes('strictblock');
 let mr=null; try{mr=(await d.getMatchedRules({minTimeStamp:1})).rulesMatchedInfo.length}catch(e){mr='ERR '+e.message}
 return JSON.stringify({enabled:await d.getEnabledRulesets(), allUrls:await chrome.permissions.contains({origins:['<all_urls>']}),
  dynamic:dyn.length, dynamicStrict:dyn.filter(sb).length, session:ses.length, sessionStrict:ses.filter(sb).length,
  strictDomains:[...dyn,...ses].filter(sb).reduce((n,r)=>n+((r.condition.requestDomains||[]).length),0),
  hasCrucibleDomain:[...dyn,...ses].filter(sb).some(r=>(r.condition.requestDomains||[]).includes('blocker-test.gocruciblesecurity.com')),
  matchedAll:mr, tally:(await chrome.storage.local.get('crucibleTally')).crucibleTally||null});})()`;
const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, p.sessionId);
console.log(r.result?.result?.value || JSON.stringify(r.result?.exceptionDetails || r.error));
ws.close(); chrome.kill(); await sleep(600); fs.rmSync(prof, { recursive: true, force: true });
