/*******************************************************************************
 * crucible/account.js v2.0.0 — free CRUCiBLE SECURiTY account for the Ad & Tracker Blocker
 * v2.0.0 (2026-11-20, Wyatt: separate account per app): sign-in resolves the Crucible Security login through the
 *            app-auth function; sign-up happens on the website (email -> code -> password), never on the shared login.
 * Purpose:   Wyatt 2026-11-11: blocking needs a FREE account (no card, no paywall). Same signup as the website
 *            (same auth project, same metadata: platform 'crucible-security', selected_tier 'free') so the
 *            welcome email and the signup alert fire exactly as for a website signup. The session is kept on
 *            this device (chrome.storage.local) and refreshed automatically, so users sign in once.
 *            Nothing about browsing is ever sent — only the email/password the user types, to our auth service.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces:  nothing (new)
 * Deactivate-safe: yes — without a session the extension simply does not block (gate in crucible/sw.js)
 ******************************************************************************/

// Public, row-level-security-protected client values — the same ones the website ships in js/auth.js.
export const AUTH_URL = 'https://zpsdffdluphqnwnmoshn.supabase.co/auth/v1';
const PUBLIC_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inpwc2RmZmRsdXBocW53bm1vc2huIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzQ1NDU5NTIsImV4cCI6MjA5MDEyMTk1Mn0.PurPTTCNB7of35EUu4ZtozKTK3NFAAyQV45Hec7TewU';
export const SITE = 'https://www.gocruciblesecurity.com';
const APP_AUTH_URL = 'https://zpsdffdluphqnwnmoshn.supabase.co/functions/v1/app-auth';
export const SESSION_KEY = 'crucibleSession';   // { access_token, refresh_token, expires_at (ms), user: {id, email} }

const headers = extra => Object.assign({ 'Content-Type': 'application/json', apikey: PUBLIC_KEY }, extra || {});

async function call(path, body, extraHeaders) {
    const r = await fetch(`${AUTH_URL}${path}`, { method: 'POST', headers: headers(extraHeaders), body: JSON.stringify(body || {}) });
    let data = {};
    try { data = await r.json(); } catch {}
    if ( !r.ok ) {
        const msg = data.msg || data.error_description || data.message || data.error || `HTTP ${r.status}`;
        throw new Error(msg);
    }
    return data;
}

function browserName() {
    if ( navigator.brave ) { return 'brave'; }
    const b = (navigator.userAgentData && navigator.userAgentData.brands || []).map(x => x.brand).join(' ');
    if ( /Edge/.test(b) ) { return 'edge'; }
    if ( /Opera/.test(b) ) { return 'opera'; }
    if ( /Chrome/.test(b) ) { return 'chrome'; }
    return /Firefox/.test(navigator.userAgent) ? 'firefox' : 'other';
}

async function saveSession(d) {
    if ( !d || !d.access_token ) { return null; }
    const s = {
        access_token: d.access_token,
        refresh_token: d.refresh_token,
        expires_at: Date.now() + (Number(d.expires_in) || 3600) * 1000,
        // the person's real email (new per-app accounts sign in with an internal address)
        user: { id: d.user && d.user.id, email: d.user && ((d.user.user_metadata && d.user.user_metadata.contact_email) || d.user.email) },
    };
    await chrome.storage.local.set({ [SESSION_KEY]: s });
    return s;
}

/** Sign-up is on the website (email -> code -> create password): a Crucible Security account of its own. */
export async function signUp() {
    throw new Error('use_website');
}

/** The Crucible Security login for this email (same answer shape for every email — reveals nothing). */
async function resolveLogin(email) {
    try {
        const r = await fetch(APP_AUTH_URL, { method: 'POST', headers: headers(),
            body: JSON.stringify({ action: 'resolve', platform: 'crucible-security', email: String(email).trim().toLowerCase() }) });
        const j = await r.json();
        return (r.ok && j.login) || email;
    } catch { return email; }
}

export async function signIn(email, password) {
    return saveSession(await call('/token?grant_type=password', { email: await resolveLogin(email), password }));
}

export async function signOut() {
    const s = (await chrome.storage.local.get(SESSION_KEY))[SESSION_KEY];
    await chrome.storage.local.remove(SESSION_KEY);
    if ( s && s.access_token ) {
        try { await call('/logout', {}, { Authorization: `Bearer ${s.access_token}` }); } catch {}
    }
}

/** Valid session or null. Refreshes when within 5 minutes of expiry; a revoked/invalid refresh signs out. */
export async function getSession() {
    const s = (await chrome.storage.local.get(SESSION_KEY))[SESSION_KEY];
    if ( !s || !s.refresh_token ) { return null; }
    if ( s.expires_at - Date.now() > 5 * 60 * 1000 ) { return s; }
    try {
        return await saveSession(await call('/token?grant_type=refresh_token', { refresh_token: s.refresh_token }));
    } catch (e) {
        if ( /invalid|revoked|not found|expired/i.test(String(e.message)) ) {
            await chrome.storage.local.remove(SESSION_KEY);
            return null;
        }
        return s;   // offline / temporary error: keep the user signed in, try again later
    }
}

// 2026-12-06 (Wyatt: the blocker is for paid subscribers). Without the desktop app, the extension asks the database
// itself: the signed-in user's own crucible_subscriptions row (readable, not writable, by that user). Paid = any paid tier ("Pro" $20/mo is stored as watch),
// Pro or Enterprise, active or trialing (comp grants included). The last answer is kept 10 minutes; offline, a
// previous "paid" for the same user is kept up to 7 days so a paying user is not locked out by a bad connection.
const REST_URL = AUTH_URL.replace('/auth/v1', '/rest/v1');
const PAID_KEY = 'crucibleEntitlement';
export async function isPaid(session) {
    if ( !session || !session.access_token || !session.user ) { return false; }
    const uid = session.user.id;
    const prev = (await chrome.storage.local.get(PAID_KEY))[PAID_KEY] || {};
    if ( prev.uid === uid && Date.now() - prev.at < 10 * 60 * 1000 ) { return prev.paid === true; }
    try {
        const r = await fetch(`${REST_URL}/crucible_subscriptions?owner_id=eq.${encodeURIComponent(uid)}&select=tier,status`,
            { headers: { apikey: PUBLIC_KEY, Authorization: `Bearer ${session.access_token}` } });
        if ( !r.ok ) { throw new Error(`HTTP ${r.status}`); }
        const row = (await r.json())[0] || {};
        const paid = ['watch', 'pro', 'enterprise', 'guard', 'high_seat'].includes(String(row.tier || '').toLowerCase())   // "Pro" $20/mo = tier watch
            && ['active', 'trialing'].includes(String(row.status || '').toLowerCase());
        await chrome.storage.local.set({ [PAID_KEY]: { uid, paid, tier: row.tier || 'free', at: Date.now() } });
        return paid;
    } catch {
        return prev.uid === uid && prev.paid === true && Date.now() - prev.at < 7 * 864e5;
    }
}

