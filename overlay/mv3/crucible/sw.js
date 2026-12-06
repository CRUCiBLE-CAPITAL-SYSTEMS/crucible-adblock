/*******************************************************************************
 * crucible/sw.js v1.3.0 — CRUCiBLE Ad & Tracker Blocker (MV3) service worker wrapper
 * Purpose:   Loads the upstream blocking engine unchanged, then:
 *            - account gate (Wyatt 2026-11-11): blocking runs only while signed in to a FREE CRUCiBLE account.
 *              Signed out -> the engine's default mode is set to "no filtering" (network AND in-page hiding off);
 *              signed in -> the user's previous mode comes back. First install opens the sign-in screen.
 *            - keeps the on-device all-time "blocked" tally current (crucible/tally.js). Nothing leaves the device.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11
 * License:   GPLv3 (same as the upstream engine — see LICENSE.txt and crucible/about.html)
 * Replaces:  v1.2.0 (extension-only sign-in)
 * v1.3.0:    desktop-app link (crucible/bridge.js). App present -> the app decides: blocking runs only while the
 *            user is signed in IN THE APP and the app's Blocker switch is on. No app -> the extension's own sign-in.
 * Deactivate-safe: yes — point manifest.background back at /js/background.js
 ******************************************************************************/

import '/js/background.js';
import { getDefaultFilteringMode, setDefaultFilteringMode } from '/js/mode-manager.js';
import { registerContentScripts } from '/js/scripting-manager.js';
import { registerUserScripts } from '/js/compiled-filters.js';
import { tally } from '/crucible/tally.js';
import { getSession, isPaid, SESSION_KEY } from '/crucible/account.js';
import { askApp, APP_KEY } from '/crucible/bridge.js';

const ALARM = 'crucible-tally';
const APP_ALARM = 'crucible-app';    // ask the desktop app every 30 s (the shortest alarm Chrome allows)
const GATE = 'crucibleGate';        // { gated: bool, savedLevel: number }
const OPTIMAL = 2;

async function setMode(level) {
    const before = await getDefaultFilteringMode();
    const after = await setDefaultFilteringMode(level);
    if ( after !== before ) { await Promise.all([ registerContentScripts(), registerUserScripts() ]); }
    return after;
}

let gating = Promise.resolve();
export function applyGate() {
    gating = gating.then(async ( ) => {
        const app = await askApp(((await chrome.storage.local.get('crucibleTally')).crucibleTally || {}).total);
        // 2026-12-06: paid plans only — the app's answer already includes the paid check; alone, ask the database.
        const own = app.present ? null : await getSession();
        const session = app.present ? (app.signed_in && app.enabled) : (own && await isPaid(own));
        const g = (await chrome.storage.local.get(GATE))[GATE] || { gated: false, savedLevel: OPTIMAL };
        if ( !session && !g.gated ) {
            const cur = await getDefaultFilteringMode();
            await setMode(0);
            await chrome.storage.local.set({ [GATE]: { gated: true, savedLevel: cur > 0 ? cur : OPTIMAL } });
        } else if ( session && g.gated ) {
            await setMode(g.savedLevel > 0 ? g.savedLevel : OPTIMAL);
            await chrome.storage.local.set({ [GATE]: { gated: false, savedLevel: g.savedLevel } });
        }
    }).catch(( ) => {});
    return gating;
}

chrome.runtime.onInstalled.addListener(d => {
    // Let the engine finish its own first-run setup, then gate and show the sign-in screen.
    setTimeout(async ( ) => {
        await applyGate();
        const app = (await chrome.storage.local.get(APP_KEY))[APP_KEY] || {};
        if ( d.reason === 'install' && !app.present && !(await getSession()) ) {
            chrome.tabs.create({ url: chrome.runtime.getURL('/crucible/welcome.html') });
        }
    }, 1500);
});
chrome.runtime.onStartup.addListener(( ) => { setTimeout(applyGate, 1500); });
chrome.storage.onChanged.addListener((ch, area) => { if ( area === 'local' && SESSION_KEY in ch ) { applyGate(); } });
// (APP_KEY changes are written BY applyGate itself, so they are not a trigger — that would loop.)
void APP_KEY;

chrome.alarms.get(ALARM).then(a => {
    if ( a === undefined ) { chrome.alarms.create(ALARM, { periodInMinutes: 3 }); }
});
chrome.alarms.get(APP_ALARM).then(a => {
    if ( a === undefined ) { chrome.alarms.create(APP_ALARM, { periodInMinutes: 0.5 }); }
});
chrome.alarms.onAlarm.addListener(a => {
    if ( a.name === ALARM ) { tally(); applyGate(); }   // also re-checks/refreshes the session
    if ( a.name === APP_ALARM ) { tally().finally(applyGate); }   // app switch / sign-in changes land within ~30 s
});
setTimeout(applyGate, 3000);   // every worker start (MV3 workers restart often)
