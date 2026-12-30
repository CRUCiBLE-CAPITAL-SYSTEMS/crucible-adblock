/*******************************************************************************
 * crucible/android.js v1.0.0 — link to the CRUCiBLE SECURiTY Android app's Safe Browser (Android build only)
 * Purpose:   The app holds a port open to the extension so the browser screen can
 *              - turn blocking off / on for one site (the engine's own per-site filtering mode), and
 *              - apply a sign-in or blocker-switch change at once (instead of at the next 30 s check).
 *            Account state still goes through crucible/bridge.js (askApp) exactly as on desktop and iPhone.
 *            Nothing about browsing leaves the phone: the port ends inside the app itself.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude for Wyatt Shaw), 2026-12-29 · License: GPLv3
 * Replaces:  nothing · Deactivate-safe: yes (drop it from background.scripts in tools/apply-overlay.mjs)
 ******************************************************************************/

import { getDefaultFilteringMode, getFilteringMode, setFilteringMode } from '/js/mode-manager.js';
import { registerContentScripts } from '/js/scripting-manager.js';
import { applyGate } from '/crucible/sw.js';
import { HOST } from '/crucible/bridge.js';

const port = chrome.runtime.connectNative(HOST);

async function state(host) {
    const level = host ? await getFilteringMode(host) : await getDefaultFilteringMode();
    return { host: host || '', blocking: level > 0, gate: (await getDefaultFilteringMode()) > 0 };
}

async function handle(msg) {
    if ( msg.what === 'sync' ) {            // sign-in or blocker switch changed in the app
        await applyGate();
    } else if ( msg.what === 'setSite' ) {
        const def = await getDefaultFilteringMode();
        await setFilteringMode(msg.host, msg.on ? def : 0);   // "on" = follow the default, never more than the account allows
        await registerContentScripts();
    }
    port.postMessage(Object.assign({ what: 'state', id: msg.id }, await state(msg.host)));
}

let queue = Promise.resolve();
port.onMessage.addListener(msg => { queue = queue.then(( ) => handle(msg)).catch(reason => {
    step(`${msg.what} failed: ${reason}`);   // still answer, so the app never waits forever
    port.postMessage({ what: 'state', id: msg.id, host: msg.host || '', blocking: false, gate: false });
}); });

// First start: wait for the account gate and the engine's in-page scripts before the app loads its first page.
const step = what => port.postMessage({ what: 'log', text: `${what} +${Math.round(performance.now())}ms` });   // the app prints these in test builds only
queue = queue.then(async ( ) => {
    step('start');
    await applyGate();
    step('account gate applied, default mode ' + await getDefaultFilteringMode());
    await registerContentScripts();
    step('in-page scripts registered');
}).catch(reason => { step(`failed: ${reason}`); }).then(( ) => { port.postMessage({ what: 'ready' }); });
