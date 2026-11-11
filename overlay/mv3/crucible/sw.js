/*******************************************************************************
 * crucible/sw.js v1.2.0 — CRUCiBLE Ad & Tracker Blocker (MV3) service worker wrapper
 * Purpose:   Loads the upstream blocking engine unchanged, then:
 *            - account gate (Wyatt 2026-11-11): blocking runs only while signed in to a FREE CRUCiBLE account.
 *              Signed out -> the engine's default mode is set to "no filtering" (network AND in-page hiding off);
 *              signed in -> the user's previous mode comes back. First install opens the sign-in screen.
 *            - keeps the on-device all-time "blocked" tally current (crucible/tally.js). Nothing leaves the device.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11
 * License:   GPLv3 (same as the upstream engine — see LICENSE.txt and crucible/about.html)
 * Replaces:  v1.1.0 (no account gate)
 * Deactivate-safe: yes — point manifest.background back at /js/background.js
 ******************************************************************************/

import '/js/background.js';
import { getDefaultFilteringMode, setDefaultFilteringMode } from '/js/mode-manager.js';
import { registerContentScripts } from '/js/scripting-manager.js';
import { registerUserScripts } from '/js/compiled-filters.js';
import { tally } from '/crucible/tally.js';
import { getSession, SESSION_KEY } from '/crucible/account.js';

const ALARM = 'crucible-tally';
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
        const session = await getSession();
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
        if ( d.reason === 'install' && !(await getSession()) ) {
            chrome.tabs.create({ url: chrome.runtime.getURL('/crucible/welcome.html') });
        }
    }, 1500);
});
chrome.runtime.onStartup.addListener(( ) => { setTimeout(applyGate, 1500); });
chrome.storage.onChanged.addListener((ch, area) => { if ( area === 'local' && SESSION_KEY in ch ) { applyGate(); } });

chrome.alarms.get(ALARM).then(a => {
    if ( a === undefined ) { chrome.alarms.create(ALARM, { periodInMinutes: 3 }); }
});
chrome.alarms.onAlarm.addListener(a => {
    if ( a.name === ALARM ) { tally(); applyGate(); }   // also re-checks/refreshes the session
});
setTimeout(applyGate, 3000);   // every worker start (MV3 workers restart often)
