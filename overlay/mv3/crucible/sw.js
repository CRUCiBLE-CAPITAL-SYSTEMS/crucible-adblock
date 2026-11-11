/*******************************************************************************
 * crucible/sw.js v1.1.0 — CRUCiBLE Ad & Tracker Blocker (MV3) service worker wrapper
 * Purpose:   Loads the upstream blocking engine unchanged, then keeps the on-device all-time
 *            "requests blocked" tally (crucible/tally.js) current every 3 minutes. Nothing leaves the device.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11
 * License:   GPLv3 (same as the upstream engine — see LICENSE.txt and crucible/about.html)
 * Replaces:  v1.0.0 (message-based tally; the stock background answered our message first with nothing)
 * Deactivate-safe: yes — point manifest.background back at /js/background.js
 ******************************************************************************/

import '/js/background.js';
import { tally } from '/crucible/tally.js';

const ALARM = 'crucible-tally';

chrome.alarms.get(ALARM).then(a => {
    if ( a === undefined ) { chrome.alarms.create(ALARM, { periodInMinutes: 3 }); }
});
chrome.alarms.onAlarm.addListener(a => { if ( a.name === ALARM ) { tally(); } });
