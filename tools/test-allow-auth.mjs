/*******************************************************************************
 * tools/test-allow-auth.mjs v1.0.0 (2026-11-22) — regression test: the blocker must never block sign-in.
 * Evaluates EVERY enabled ruleset of a built extension the way Chrome's declarativeNetRequest picks a winner
 * (highest priority; allow beats block on a tie) for the requests Instagram, Facebook, Google, Apple, Microsoft,
 * X and LinkedIn make while you log in (integrity pings, CAPTCHA, sign-in hosts) → each must be ALLOWED.
 * Trackers on OTHER sites must stay BLOCKED (fbevents.js / facebook.com/tr / doubleclick on a news site).
 * Fails the build (exit 1) on any miss. Born from the 2026-11-22 Instagram login loop (EasyPrivacy #6361 / #4456).
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw) · License: GPLv3 · Deactivate-safe: yes
 * Usage: node tools/test-allow-auth.mjs <extensionDir>
 ******************************************************************************/
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2];
if ( !dir ) { console.error('usage: test-allow-auth.mjs <extensionDir>'); process.exit(2); }
const MUST_ALLOW = [
    // Instagram login (the 2026-11-22 incident)
    [ 'https://www.instagram.com/ajax/bz', 'www.instagram.com', 'xmlhttprequest' ],
    [ 'https://www.instagram.com/logging/falco', 'www.instagram.com', 'xmlhttprequest' ],
    [ 'https://www.instagram.com/api/v1/web/accounts/login/ajax/', 'www.instagram.com', 'xmlhttprequest' ],
    [ 'https://www.instagram.com/auth_platform/recaptcha/', 'www.instagram.com', 'main_frame' ],
    [ 'https://static.cdninstagram.com/rsrc.php/x.js', 'www.instagram.com', 'script' ],
    [ 'https://graph.instagram.com/logging_client_events', 'www.instagram.com', 'xmlhttprequest' ],
    // Facebook / Meta login
    [ 'https://www.facebook.com/ajax/bz', 'www.facebook.com', 'xmlhttprequest' ],
    [ 'https://www.facebook.com/login/device-based/regular/login/', 'www.facebook.com', 'main_frame' ],
    [ 'https://static.xx.fbcdn.net/rsrc.php/y.js', 'www.facebook.com', 'script' ],
    [ 'https://accountscenter.meta.com/', 'www.instagram.com', 'sub_frame' ],
    // CAPTCHA anywhere
    [ 'https://www.google.com/recaptcha/api.js', 'www.instagram.com', 'script' ],
    [ 'https://www.google.com/recaptcha/enterprise.js', 'shop.example', 'script' ],
    [ 'https://www.gstatic.com/recaptcha/releases/abc/recaptcha__en.js', 'shop.example', 'script' ],
    [ 'https://www.recaptcha.net/recaptcha/api2/anchor', 'shop.example', 'sub_frame' ],
    [ 'https://hcaptcha.com/1/api.js', 'shop.example', 'script' ],
    [ 'https://challenges.cloudflare.com/turnstile/v0/api.js', 'shop.example', 'script' ],
    // Google sign-in
    [ 'https://accounts.google.com/gsi/client', 'shop.example', 'script' ],
    [ 'https://accounts.google.com/v3/signin/identifier', 'accounts.google.com', 'main_frame' ],
    [ 'https://play.google.com/log?format=json', 'accounts.google.com', 'xmlhttprequest' ],
    // Apple, Microsoft, X, LinkedIn sign-in
    [ 'https://appleid.apple.com/auth/authorize', 'shop.example', 'sub_frame' ],
    [ 'https://idmsa.apple.com/appleauth/auth/signin', 'appleid.apple.com', 'xmlhttprequest' ],
    [ 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', 'shop.example', 'main_frame' ],
    [ 'https://aadcdn.msauth.net/shared/1.0/content/js/ConvergedLogin.js', 'login.microsoftonline.com', 'script' ],
    [ 'https://x.com/i/api/1.1/onboarding/task.json', 'x.com', 'xmlhttprequest' ],
    [ 'https://api.x.com/1.1/jot/client_event.json', 'x.com', 'xmlhttprequest' ],
    [ 'https://www.linkedin.com/checkpoint/lg/login-submit', 'www.linkedin.com', 'main_frame' ],
    [ 'https://www.linkedin.com/li/track', 'www.linkedin.com', 'xmlhttprequest' ],
];
const MUST_BLOCK = [
    [ 'https://connect.facebook.net/en_US/fbevents.js', 'www.cnn.com', 'script' ],
    [ 'https://www.facebook.com/tr?id=1&ev=PageView', 'www.cnn.com', 'image' ],
    [ 'https://www.google-analytics.com/g/collect', 'www.cnn.com', 'ping' ],
    [ 'https://securepubads.g.doubleclick.net/tag/js/gpt.js', 'www.cnn.com', 'script' ],
];

const reg = h => h.split('.').slice(-2).join('.');
const dm = (h, l) => (l || []).some(d => h === d || h.endsWith('.' + d));
function ure(f) {
    let s = f, re = '', ds = false, as = false, ae = false;
    if ( s.startsWith('||') ) { ds = true; s = s.slice(2); } else if ( s.startsWith('|') ) { as = true; s = s.slice(1); }
    if ( s.endsWith('|') ) { ae = true; s = s.slice(0, -1); }
    for ( const c of s ) re += c === '*' ? '.*' : c === '^' ? '(?:[^A-Za-z0-9_\\-.%]|$)' : c.replace(/[.+?${}()|[\]\\/]/g, '\\$&');
    if ( ds ) re = '^[a-z]+:\\/\\/(?:[^\\/?#]*\\.)?' + re; else if ( as ) re = '^' + re;
    if ( ae ) re += '$';
    return new RegExp(re, 'i');
}
const m = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
const rules = [];
for ( const r of m.declarative_net_request.rule_resources.filter(r => r.enabled) ) {
    try { for ( const x of JSON.parse(fs.readFileSync(path.join(dir, r.path), 'utf8')) ) rules.push([ r.id, x ]); } catch { /* missing optional file */ }
}
const RANK = { allow: 4, block: 3, upgradeScheme: 2, redirect: 1 };
function verdict(url, init, type) {
    const host = new URL(url).hostname;
    let best = null;
    for ( const [ id, r ] of rules ) {
        const c = r.condition || {}, a = (r.action || {}).type;
        if ( !RANK[a] ) continue;
        if ( c.resourceTypes && !c.resourceTypes.includes(type) ) continue;
        if ( c.excludedResourceTypes && c.excludedResourceTypes.includes(type) ) continue;
        if ( c.domainType === 'thirdParty' && reg(host) === reg(init) ) continue;
        if ( c.domainType === 'firstParty' && reg(host) !== reg(init) ) continue;
        if ( c.initiatorDomains && !dm(init, c.initiatorDomains) ) continue;
        if ( dm(init, c.excludedInitiatorDomains) ) continue;
        if ( c.requestDomains && !dm(host, c.requestDomains) ) continue;
        if ( dm(host, c.excludedRequestDomains) ) continue;
        if ( c.urlFilter && !ure(c.urlFilter).test(url) ) continue;
        if ( c.regexFilter ) { try { if ( !new RegExp(c.regexFilter, 'i').test(url) ) continue; } catch { continue; } }
        const p = r.priority || 1;
        if ( !best || p > best.p || (p === best.p && RANK[a] > RANK[best.a]) ) best = { p, a, id, rid: r.id };
    }
    return best;
}
let fail = 0;
for ( const [ u, i, t ] of MUST_ALLOW ) {
    const b = verdict(u, i, t), ok = !b || b.a === 'allow';
    if ( !ok ) fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'} allowed  ${u} on ${i}${b ? ` (${b.id} #${b.rid} ${b.a})` : ''}`);
}
for ( const [ u, i, t ] of MUST_BLOCK ) {
    const b = verdict(u, i, t), ok = !!b && b.a !== 'allow';
    if ( !ok ) fail++;
    console.log(`${ok ? 'PASS' : 'FAIL'} blocked  ${u} on ${i}${b ? ` (${b.id} #${b.rid} ${b.a})` : ''}`);
}
console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
