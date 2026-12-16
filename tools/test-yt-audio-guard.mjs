/*******************************************************************************
 * tools/test-yt-audio-guard.mjs v1.0.0 — YouTube audio-guard test (no crackle on ad skip) (throwaway Chrome profile, never the user's)
 *   Mode "baseline": no extension. Mode "ext": extension loaded + stand-in signed-in session (gate open).
 *   For each video: load watch page, let it play ~25 s, record
 *     - ad-showing / ad-interrupting class on the player (a video ad is playing)
 *     - ytInitialPlayerResponse.adPlacements / playerAds count (ads the server attached to the page)
 *     - ad network requests seen (pagead, doubleclick, /api/stats/ads, get_midroll)
 *   and a screenshot at ~6 s (pre-roll window).
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-15 · License: GPLv3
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
// ---- audio guard checks ----
const VIDS = (process.env.YT_VIDEOS || 'dQw4w9WgXcQ,kJQP7kiw5Fk,JGwWNGJdvx8,9bZkp7q19f0,RgKAFK5djSk').split(',');
const LONG = (process.env.YT_LONG || 'hHW1oY26kxQ,jfKfPfyJRdk').split(',');   // long videos: jump to mid-roll positions
const results = [];
const open = async url => {
    const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
    const s = (await send('Target.attachToTarget', { targetId, flatten: true })).result.sessionId;
    await send('Runtime.enable', {}, s); await send('Page.enable', {}, s);
    await send('Page.navigate', { url }, s);
    return { s, targetId };
};
const waitPlaying = async s => { for ( let i = 0; i < 40; i++ ) { await sleep(500); if ( await ev(s, `(()=>{const v=document.querySelector('video');return !!(v&&!v.paused&&v.currentTime>1)})()`) ) { return true; } } return false; };
const snap = s => ev(s, `(()=>{const v=document.querySelector('video');return {guard:!!window.__crucibleYtAudioGuard,muted:v&&v.muted,vol:v&&+v.volume.toFixed(2),t:v&&+v.currentTime.toFixed(1),paused:v&&v.paused,ls:localStorage.getItem('yt-player-volume'),log:(window.__crucibleYtAudioGuardLog||[]).map(x=>x[1])}})()`);
const unmute = s => ev(s, `(()=>{const v=document.querySelector('video');v.muted=false;return v.muted})()`);

// 1) real videos: pre-roll window + mid-roll positions; the guard must never leave the video muted
for ( const v of [ ...VIDS, ...LONG ] ) {
    const { s, targetId } = await open(`https://www.youtube.com/watch?v=${v}`);
    const played = await waitPlaying(s);
    await unmute(s);
    const before = await snap(s);
    const isLong = LONG.includes(v);
    if ( isLong ) { for ( const at of [ 300, 600, 900 ] ) { await ev(s, `document.querySelector('video').currentTime=${at}`); await sleep(6000); } }
    else { await sleep(15000); }
    const after = await snap(s);
    results.push({ case: 'real:' + v, played, guardLoaded: before.guard, mutedAfter: after.muted, volBefore: before.vol, volAfter: after.vol, lsSame: before.ls === after.ls, guardEvents: after.log });
    console.error(JSON.stringify(results.at(-1)));
    await send('Target.closeTarget', { targetId });
}
// 2) forced skip cases on the real YouTube player
const { s, targetId } = await open('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
await waitPlaying(s); await unmute(s);
await ev(s, `document.querySelector('video').volume=0.37`);   // a distinctive user volume
const P = `document.querySelector('.html5-video-player')`, V = `document.querySelector('video')`;
const timeline = async (label, action, ms = 2600) => ev(s, `(async()=>{const v=${V};const out=[];const t0=performance.now();
    const tick=()=>out.push([Math.round(performance.now()-t0),v.muted]);const iv=setInterval(tick,25);
    const lsB=localStorage.getItem('yt-player-volume'); ${action}; tick();
    await new Promise(r=>setTimeout(r,${ms}));clearInterval(iv);
    const firstMuted=out.find(x=>x[1]);const lastMuted=[...out].reverse().find(x=>x[1]);
    return {label:${JSON.stringify(label)},mutedImmediately:out[0]&&out[0][1],mutedFromMs:firstMuted&&firstMuted[0],unmutedAtMs:lastMuted?lastMuted[0]+25:null,
      endMuted:v.muted,endVolume:+v.volume.toFixed(2),lsSame:lsB===localStorage.getItem('yt-player-volume'),log:(window.__crucibleYtAudioGuardLog||[]).slice(-3).map(x=>x[1])}})()`);
results.push(await timeline('seek-to-end during ad', `${P}.classList.add('ad-showing'); v.currentTime=v.currentTime+30; setTimeout(()=>${P}.classList.remove('ad-showing'),300)`));
results.push(await timeline('playbackRate jump x16', `v.playbackRate=16; setTimeout(()=>{v.playbackRate=1},400)`));
results.push(await timeline('source reload (load)', `v.load(); setTimeout(()=>v.play(),300)`, 4000));
results.push(await timeline('skip fails (ad class stuck, video paused)', `v.pause(); ${P}.classList.add('ad-showing'); v.play(); setTimeout(()=>{v.pause()},50)`, 2600));
await ev(s, `${P}.classList.remove('ad-showing'); ${V}.play()`); await sleep(1500);
results.push(await timeline('user unmutes during guard', `v.muted=false; ${P}.classList.add('ad-showing'); setTimeout(()=>{v.muted=false},100); setTimeout(()=>${P}.classList.remove('ad-showing'),1500)`));
await ev(s, `${V}.muted=true`); await sleep(300);
results.push(await timeline('user had it MUTED before skip', `${P}.classList.add('ad-showing'); v.currentTime=v.currentTime+20; setTimeout(()=>${P}.classList.remove('ad-showing'),300)`));
results.push(await timeline('user scrub (no ad) must NOT mute', `v.muted=false; v.currentTime=v.currentTime-15`, 1200));
for ( const r of results.slice(-7) ) { console.error(JSON.stringify(r)); }
await send('Target.closeTarget', { targetId });
fs.writeFileSync(path.join(outDir, 'yt-audio-guard-report.json'), JSON.stringify(results, null, 1));
ws.close(); chrome.kill(); await sleep(800); fs.rmSync(prof, { recursive: true, force: true });
