/*******************************************************************************
 * crucible/bridge.js v1.0.2 — link to the CRUCiBLE SECURiTY desktop app (one install, one sign-in)
 * Purpose:   Wyatt 2026-11-11: the blocker is BUILT INTO the desktop app. When the app is on this computer it
 *            installs a small local connector (browser "native messaging" host com.cruciblesecurity.bridge).
 *            The extension asks it, every ~30 s and on start:
 *              -> { what:'hello', browser, version, blocked }       (blocked = on-device all-time tally only)
 *              <- { app:'crucible-security', signed_in, email, enabled }
 *            The app is then the ONLY sign-in: no password or login token ever reaches the extension, and the app's
 *            on/off switch pauses or resumes blocking here. Without the app (no connector) the extension falls
 *            back to its own free-account sign-in (crucible/account.js).
 *            Nothing about browsing is sent — only the browser name, extension version and the blocked count,
 *            and only to the app on this same computer.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces:  nothing (new)
 * v1.0.1:    a failed call is retried twice (1.5 s apart) before "no app"; the browser's error text is kept
 *            (crucibleApp.err) for diagnosis. Fresh installs sometimes fail the very first call.
 * v1.0.2:    10 s per attempt (was 4 s): the app's runtime can take several seconds on its very first start after
 *            install (macOS checks a new app once), which paused blocking ~20 s right after install.
 * v1.1.0:    the app's allowed sites -> per-site allow rules (own domain only; ad-serving sites excluded).
 * Deactivate-safe: yes — no connector => askApp() returns null and the extension behaves exactly as v1.2.0
 ******************************************************************************/

export const HOST = 'com.cruciblesecurity.bridge';
export const APP_KEY = 'crucibleApp';   // last reply: { present, signed_in, email, enabled, ts }

export function browserName() {
    if ( navigator.brave ) { return 'brave'; }
    const b = (navigator.userAgentData && navigator.userAgentData.brands || []).map(x => x.brand).join(' ');
    if ( /Edge/.test(b) ) { return 'edge'; }
    if ( /Opera/.test(b) ) { return 'opera'; }
    if ( /Chrome/.test(b) ) { return 'chrome'; }
    return /Firefox/.test(navigator.userAgent) ? 'firefox' : 'other';
}

let lastErr = '';
function nativeCallOnce(msg, ms = 10000) {
    return new Promise(resolve => {
        let done = false;
        const t = setTimeout(( ) => { if ( !done ) { done = true; lastErr = 'timeout'; resolve(null); } }, ms);
        try {
            chrome.runtime.sendNativeMessage(HOST, msg, reply => {
                if ( done ) { return; }
                done = true; clearTimeout(t);
                const e = chrome.runtime.lastError;     // "host not found" when the app is not installed
                lastErr = e ? String(e.message || e).slice(0, 160) : '';
                resolve(reply && reply.app === 'crucible-security' ? reply : null);
            });
        } catch (e) {
            lastErr = String(e && e.message || e).slice(0, 160);
            if ( !done ) { done = true; clearTimeout(t); resolve(null); }
        }
    });
}

async function nativeCall(msg) {
    for ( let i = 0; i < 3; i++ ) {
        const r = await nativeCallOnce(msg);
        if ( r ) { return r; }
        if ( /not found|forbidden/i.test(lastErr) ) { return null; }   // no app installed: don't wait
        await new Promise(res => setTimeout(res, 1500));
    }
    return null;
}

/** Ask the desktop app. Returns the stored state ({present:false} when there is no app). */
export async function askApp(blocked) {
    const reply = await nativeCall({
        what: 'hello', browser: browserName(), version: chrome.runtime.getManifest().version,
        blocked: Number.isFinite(blocked) ? blocked : null,
    });
    const st = reply
        ? { present: true, signed_in: reply.signed_in === true, email: String(reply.email || ''),
            enabled: reply.enabled !== false, paid: typeof reply.paid === 'boolean' ? reply.paid : null, ts: Date.now() }
        : { present: false, err: lastErr, ts: Date.now() };
    if ( reply && Array.isArray(reply.allow) ) { try { await applyAllow(reply.allow); } catch { /* keep blocking as is */ } }
    const prev = (await chrome.storage.local.get(APP_KEY))[APP_KEY];
    if ( !prev || JSON.stringify({ ...prev, ts: 0 }) !== JSON.stringify({ ...st, ts: 0 }) ) {
        await chrome.storage.local.set({ [APP_KEY]: st });
    }
    return st;
}

// v1.1.0 (2026-12-04, Wyatt: suggested allowed sites): the app's allowed sites, passed by the connector.
// Each site becomes ONE high-priority "allow" rule for requests TO that site's own domain. Ads and trackers that a
// page loads from OTHER domains are still blocked, and blocking is never switched off anywhere else.
// Sites whose own domain also serves the ads (YouTube, Google, Facebook…) are never allowed here — their pages keep
// full ad blocking (the Shield still lets the site itself through).
export const ALLOW_BASE = 4000000;          // dynamic rule ids 4000000..4000499 belong to this list only
const KEEP_BLOCKING = /(^|\.)(youtube\.com|youtube-nocookie\.com|google\.com|googlesyndication\.com|doubleclick\.net|facebook\.com|instagram\.com|tiktok\.com|twitch\.tv|x\.com|twitter\.com|reddit\.com|amazon\.com)$/;
export function allowSites(list) {
    return [ ...new Set((Array.isArray(list) ? list : []).map(s => String(s).toLowerCase().trim())
        .filter(s => /^[a-z0-9.-]{1,253}$/.test(s) && s.includes('.') && !KEEP_BLOCKING.test(s))) ].sort().slice(0, 500);
}
export async function applyAllow(list) {
    const sites = allowSites(list);
    const prev = (await chrome.storage.local.get('crucibleAllow')).crucibleAllow || [];
    if ( JSON.stringify(prev) === JSON.stringify(sites) ) { return sites; }
    const old = (await chrome.declarativeNetRequest.getDynamicRules()).filter(r => r.id >= ALLOW_BASE && r.id < ALLOW_BASE + 500);
    await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds: old.map(r => r.id),
        addRules: sites.map((d, i) => ({ id: ALLOW_BASE + i, priority: 1000000, action: { type: 'allow' },
                                         condition: { requestDomains: [ d ] } })),
    });
    await chrome.storage.local.set({ crucibleAllow: sites });
    return sites;
}

export async function lastApp() {
    return (await chrome.storage.local.get(APP_KEY))[APP_KEY] || { present: false };
}
