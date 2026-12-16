/*******************************************************************************
 * tools/test-youtube.mjs v1.0.0 — YouTube video-ad evidence run (throwaway Chrome profile, never the user's)
 *   Mode "baseline": no extension. Mode "ext": extension loaded + stand-in signed-in session (gate open).
 *   For each video: load watch page, let it play ~25 s, record
 *     - ad-showing / ad-interrupting class on the player (a video ad is playing)
 *     - ytInitialPlayerResponse.adPlacements / playerAds count (ads the server attached to the page)
 *     - ad network requests seen (pagead, doubleclick, /api/stats/ads, get_midroll)
 *   and a screenshot at ~6 s (pre-roll window).
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes (temp profile)
 * Usage: node tools/test-youtube.mjs <baseline|ext> <extDir> <outDir>
 ******************************************************************************/
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [ mode, extDir, outDir ] = process.argv.slice(2);
const VIDEOS = (process.env.YT_VIDEOS || 'dQw4w9WgXcQ,kJQP7kiw5Fk,9bZkp7q19f0,JGwWNGJdvx8,RgKAFK5djSk,OPf0YbXqDm0').split(',');
fs.mkdirSync(outDir, { recursive: true });
const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'crucible-yt-'));
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const chrome = spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', [ '--use-mock-keychain', '--password-store=basic', '--mute-audio', '--disable-features=HardwareMediaKeyHandling,MediaSessionService,GlobalMediaControls', '--headless=new', '--disable-gpu',
    '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--window-size=1280,900', `--user-agent=${UA}`,
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--enable-unsafe-extension-debugging', 'about:blank' ], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));
let port;
for ( let i = 0; i < 120 && !port; i++ ) { await sleep(150); try { port = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch {} }
const ver = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
await new Promise(r => ws.addEventListener('open', r));
let id = 0; const pend = new Map(); const listeners = [];
ws.addEventListener('message', e => { const m = JSON.parse(e.data); if ( m.id && pend.has(m.id) ) { pend.get(m.id)(m); pend.delete(m.id); } else if ( m.method ) { listeners.forEach(f => f(m)); } });
const send = (method, params = {}, sessionId) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params, sessionId })); });
const ev = async (s, expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }, s)).result?.result?.value;
const shot = async (s, f) => { const r = await send('Page.captureScreenshot', { format: 'png' }, s); if ( r.result ) { fs.writeFileSync(path.join(outDir, f), Buffer.from(r.result.data, 'base64')); } };

if ( mode === 'ext' ) {
    const ext = (await send('Extensions.loadUnpacked', { path: path.resolve(extDir) })).result.id;
    await sleep(8000);
    const { result: { targetId } } = await send('Target.createTarget', { url: `chrome-extension://${ext}/crucible/about.html`, background: true });
    const s = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
    await send('Runtime.enable', {}, s); await sleep(1500);
    await ev(s, `chrome.storage.local.set({crucibleSession:{access_token:'test',refresh_token:'test',expires_at:Date.now()+864e5,
        user:{id:'00000000-0000-0000-0000-000000000000',email:'gate-test@example.com'}}}).then(()=>1)`);
    await sleep(6000);
    console.error('filtering mode:', await ev(s, `chrome.runtime.sendMessage({what:'getDefaultFilteringMode'})`));
}

const AD_RE = /\/pagead\/|doubleclick\.net|\/api\/stats\/ads|get_midroll|googleads\.g\.|\/ptracking|youtube\.com\/pagead/;
const report = [];
for ( const v of VIDEOS ) {
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const s = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
    await send('Runtime.enable', {}, s); await send('Page.enable', {}, s); await send('Network.enable', {}, s);
    const adReqs = new Set(); const failed = new Set(); const reqUrl = new Map();
    const L = m => {
        if ( m.sessionId !== s ) { return; }
        if ( m.method === 'Network.requestWillBeSent' ) { reqUrl.set(m.params.requestId, m.params.request.url); if ( AD_RE.test(m.params.request.url) ) { adReqs.add(m.params.request.url.slice(0, 90)); } }
        if ( m.method === 'Network.loadingFailed' && /BLOCKED_BY_CLIENT/.test(m.params.errorText || '') ) { failed.add((reqUrl.get(m.params.requestId) || '').slice(0, 90)); }
    };
    listeners.push(L);
    await send('Page.navigate', { url: `https://www.youtube.com/watch?v=${v}` }, s);
    let sawAd = false; const samples = [];
    for ( let t = 0; t < 25; t += 1 ) {
        await sleep(1000);
        const st = await ev(s, `(()=>{const p=document.querySelector('#movie_player');const vid=document.querySelector('video');
            return {ad: !!(p && (p.classList.contains('ad-showing')||p.classList.contains('ad-interrupting'))),
              t: vid ? Math.round(vid.currentTime) : null, paused: vid ? vid.paused : null,
              badge: !!document.querySelector('.ytp-ad-badge, .ytp-ad-simple-ad-badge, .ytp-ad-text, .ytp-ad-player-overlay')}})()`);
        if ( st && (st.ad || st.badge) ) { sawAd = true; }
        samples.push(st);
        if ( t === 6 ) { await shot(s, `yt-${mode}-${v}.png`); }
    }
    const meta = await ev(s, `(()=>{const r=window.ytInitialPlayerResponse||{};return {title:(r.videoDetails||{}).title||document.title,
        adPlacements:(r.adPlacements||[]).length, playerAds:(r.playerAds||[]).length,
        playable:(r.playabilityStatus||{}).status||null}})()`);
    listeners.splice(listeners.indexOf(L), 1);
    const last = samples.filter(Boolean).at(-1) || {};
    report.push({ video: v, ...meta, videoAdSeenOnPlayer: sawAd, playbackSecondsAt25s: last.t, paused: last.paused,
        adRequests: adReqs.size, blockedByExtension: failed.size, adRequestSample: [ ...adReqs ].slice(0, 4) });
    console.error(JSON.stringify(report.at(-1)));
    await send('Target.closeTarget', { targetId });
}
fs.writeFileSync(path.join(outDir, `yt-${mode}-report.json`), JSON.stringify(report, null, 1));
ws.close(); chrome.kill(); await sleep(800); fs.rmSync(prof, { recursive: true, force: true });
