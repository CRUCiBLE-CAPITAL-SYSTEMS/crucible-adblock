/*******************************************************************************
 * tools/test-chrome.mjs v1.0.0 — local evidence run for the CRUCiBLE Ad & Tracker Blocker in Chrome.
 * Launches a throwaway Chrome profile (never the user's), loads the unpacked build, visits test pages,
 * saves screenshots and counts requests Chrome reports as blocked by the extension. Run once WITHOUT the
 * extension (mode=baseline) and once WITH it (mode=ext) for a before/after.
 * Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes (temp profile, deleted on exit)
 * Usage:   node tools/test-chrome.mjs <baseline|ext> <extDir> <outDir>
 ******************************************************************************/
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [ mode, extDir, outDir ] = process.argv.slice(2);
fs.mkdirSync(outDir, { recursive: true });
const PAGES = [
    [ 'adblock-tester', 'https://adblock-tester.com/', 30000 ],
    [ 'canyoublockit', 'https://canyoublockit.com/extreme-test/', 20000 ],
    [ 'news-site', 'https://www.cnn.com/', 15000 ],
    [ 'youtube', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', 20000 ],
    [ 'scam-selftest', 'https://blocker-test.gocruciblesecurity.com/', 6000 ],
];
const AD_HOST = /doubleclick|googlesyndication|googleadservices|adservice|adnxs|amazon-adsystem|taboola|outbrain|criteo|pubmatic|rubiconproject|openx|casalemedia|moatads|scorecardresearch|chartbeat|quantserve|\/pagead\/|\/api\/stats\/ads|\/ptracking|youtube\.com\/get_midroll/;

const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-ext-'));
const args = [ '--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${prof}`,
    '--no-first-run', '--no-default-browser-check', '--window-size=1280,1000', '--enable-unsafe-extension-debugging' ];
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [ '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--disable-features=HardwareMediaKeyHandling,MediaSessionService,GlobalMediaControls', ...args, 'about:blank' ], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let port;
for ( let i = 0; i < 120 && !port; i++ ) {
    await sleep(150);
    try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {}
}
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map(); const handlers = [];
ws.addEventListener('message', e => {
    const m = JSON.parse(e.data);
    if ( m.id && pend.has(m.id) ) { pend.get(m.id)(m); pend.delete(m.id); } else { handlers.forEach(h => h(m)); }
});
const send = (method, params = {}, sessionId) => new Promise(r => {
    const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId }));
});
const report = { mode, at: new Date().toISOString(), chrome: ver.Browser, pages: {} };

let extId = null;
if ( mode === 'ext' ) {
    const r = await send('Extensions.loadUnpacked', { path: path.resolve(extDir) });
    if ( r.error ) { console.error('loadUnpacked failed:', r.error.message); chrome.kill(); process.exit(1); }
    extId = r.result.id;
    report.extId = extId;
    await sleep(8000);   // let the service worker enable its rulesets
}

async function openTab(url = 'about:blank', background = false) {
    const { result: { targetId } } = await send('Target.createTarget', { url, background });
    const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
    await send('Page.enable', {}, sessionId);
    await send('Network.enable', {}, sessionId);
    await send('Runtime.enable', {}, sessionId);
    return { targetId, sessionId };
}
const shot = async (sessionId, file) => {
    const r = await send('Page.captureScreenshot', { format: 'png' }, sessionId);
    if ( r.result ) { fs.writeFileSync(path.join(outDir, file), Buffer.from(r.result.data, 'base64')); }
};
const evalJ = async (s, expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, s)).result?.result?.value;

for ( const [ name, url, wait ] of PAGES ) {
    const tab = await openTab();
    const reqs = new Map(); let blocked = 0, adReq = 0, adBlocked = 0;
    const h = m => {
        if ( m.sessionId !== tab.sessionId ) { return; }
        if ( m.method === 'Network.requestWillBeSent' ) {
            reqs.set(m.params.requestId, m.params.request.url);
            if ( AD_HOST.test(m.params.request.url) ) { adReq++; }
        }
        if ( m.method === 'Network.loadingFailed' && /BLOCKED_BY_CLIENT/.test(m.params.errorText || '') ) {
            blocked++;
            if ( AD_HOST.test(reqs.get(m.params.requestId) || '') ) { adBlocked++; }
        }
    };
    handlers.push(h);
    await send('Page.navigate', { url }, tab.sessionId);
    await sleep(wait);
    const info = JSON.parse(await evalJ(tab.sessionId, `JSON.stringify({u:location.href,t:document.title,
        ytAdShowing:!!document.querySelector('.html5-video-player.ad-showing'),
        score:((document.body&&document.body.innerText||'').match(/(\\d{1,3})\\s*points out of 100/i)||[])[1]||null})`) || '{}');
    await shot(tab.sessionId, `${mode}-${name}.png`);
    report.pages[name] = { url, landed: info.u, title: info.t, requests: reqs.size, blockedByClient: blocked,
        adOrTrackerRequests: adReq, adOrTrackerBlocked: adBlocked, ytAdShowing: info.ytAdShowing, pageScore: info.score };
    if ( mode === 'ext' && name === 'news-site' ) {
        const pop = await openTab(`chrome-extension://${extId}/popup.html`, true);
        await sleep(4000);
        await send('Emulation.setDeviceMetricsOverride', { width: 360, height: 620, deviceScaleFactor: 2, mobile: false }, pop.sessionId);
        await sleep(800);
        await shot(pop.sessionId, `${mode}-popup-on-news-site.png`);
        report.popup = JSON.parse(await evalJ(pop.sessionId, `JSON.stringify({page:(document.querySelector('#cr-page')||{}).textContent,
            all:(document.querySelector('#cr-all')||{}).textContent, state:(document.querySelector('#cr-state')||{}).textContent,
            host:(document.querySelector('#cr-host')||{}).textContent,
            chromeNoteShown:!(document.querySelector('#cr-chrome-note')||{hidden:true}).hidden,
            chromeNote:(document.querySelector('#cr-chrome-note span')||{}).textContent})`) || '{}');
        // Per-site switch: OFF -> the page reloads with nothing blocked; ON -> blocking resumes.
        const flip = async ( ) => {
            blocked = 0;
            await evalJ(pop.sessionId, `(()=>{const b=document.querySelector('#cr-site');b.click();return b.checked;})()`);
            await sleep(14000);
            return { state: await evalJ(pop.sessionId, `document.querySelector('#cr-state').textContent`), blockedAfterReload: blocked };
        };
        report.siteToggle = { off: await flip(), on: await flip() };
        await shot(pop.sessionId, `${mode}-popup-after-toggle.png`);
        await send('Target.closeTarget', { targetId: pop.targetId });
    }
    handlers.splice(handlers.indexOf(h), 1);
    await send('Target.closeTarget', { targetId: tab.targetId });
}

fs.writeFileSync(path.join(outDir, `${mode}-report.json`), JSON.stringify(report, null, 1));
ws.close(); chrome.kill(); await sleep(800);
fs.rmSync(prof, { recursive: true, force: true });
for ( const [ k, v ] of Object.entries(report.pages) ) {
    console.log(`${mode} ${k}: req=${v.requests} blocked=${v.blockedByClient} adReq=${v.adOrTrackerRequests} adBlocked=${v.adOrTrackerBlocked} ytAd=${v.ytAdShowing} score=${v.pageScore} landed=${(v.landed || '').slice(0, 70)}`);
}
if ( report.popup ) { console.log('popup', JSON.stringify(report.popup)); }
if ( report.siteToggle ) { console.log('siteToggle', JSON.stringify(report.siteToggle)); }
