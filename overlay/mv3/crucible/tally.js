/*******************************************************************************
 * crucible/tally.js v1.0.0 — shared on-device "blocked since install" tally (service worker + popup).
 * Counts only rules that actually block (allow/header rules excluded via non-block-ids.json). Chrome
 * rate-limits the lookup, so a skipped window makes the total an honest "at least". Nothing leaves the device.
 * Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: the message-based tally in sw.js v1.0.0 (the stock background answered first with nothing)
 * Deactivate-safe: yes
 ******************************************************************************/

export const KEY = 'crucibleTally';     // { total, since, lastTs }
const LOCK = 'crucibleTallyLock';

let nonBlock = null;
export async function loadNonBlock() {
    if ( nonBlock !== null ) { return nonBlock; }
    try {
        const raw = await (await fetch('/crucible/non-block-ids.json')).json();
        nonBlock = new Map(Object.entries(raw).map(([ k, v ]) => [ k, new Set(v) ]));
    } catch {
        nonBlock = new Map();
    }
    return nonBlock;
}

export function isBlock(info, nb) {
    const ids = nb.get(info.rule.rulesetId);
    return ids === undefined || ids.has(info.rule.ruleId) === false;
}

export async function countBlocks(filter) {
    const res = await chrome.declarativeNetRequest.getMatchedRules(filter);
    const nb = await loadNonBlock();
    let n = 0, maxTs = 0;
    for ( const info of res.rulesMatchedInfo || [] ) {
        if ( info.timeStamp > maxTs ) { maxTs = info.timeStamp; }
        if ( isBlock(info, nb) ) { n += 1; }
    }
    return { n, maxTs };
}

// Add new blocks since the last tally. A 10-second session lock stops the worker and popup double-counting.
export async function tally() {
    const now = Date.now();
    const lk = (await chrome.storage.session.get(LOCK))[LOCK];
    if ( lk && now - lk < 10000 ) { return (await chrome.storage.local.get(KEY))[KEY] || null; }
    await chrome.storage.session.set({ [LOCK]: now });
    try {
        const st = (await chrome.storage.local.get(KEY))[KEY] || { total: 0, since: now, lastTs: 0 };
        try {
            const { n, maxTs } = await countBlocks({ minTimeStamp: st.lastTs + 1 });
            st.total += n;
            if ( maxTs > st.lastTs ) { st.lastTs = maxTs; }
        } catch {
            // quota — keep the old total ("at least")
        }
        await chrome.storage.local.set({ [KEY]: st });
        return st;
    } finally {
        await chrome.storage.session.remove(LOCK);
    }
}
