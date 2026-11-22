/*******************************************************************************
 * tools/build-allow-auth.mjs v1.0.0 (2026-11-22) — built-in "sign-in & security" ALLOW ruleset.
 * Why: EasyPrivacy rules 6361 (||instagram.com/ajax/bz) and 4456 (||instagram.com/logging/) blocked Instagram's
 *      own integrity calls; Instagram then treated Wyatt's Chrome as a bot (reCAPTCHA loop, no login).
 * Rule: a blocker must NEVER block a site's own login / integrity / security calls, or the CAPTCHA services.
 *   1. CAPTCHA + challenge services — allowed from every page.
 *   2. Sign-in families (Meta, Google, Apple, Microsoft, X, LinkedIn) — the family's domains are allowed ONLY when
 *      the page itself is that family (first-party). Their trackers on OTHER sites stay blocked
 *      (e.g. connect.facebook.net/…/fbevents.js on a news site).
 *   3. Identity-provider sign-in hosts (OAuth popups / iframes) — allowed from every page.
 * Priority 2000000 beats every block rule; the ruleset is not in the user's list and the ruleset manager always
 * keeps it on (apply-overlay step 3c), so a user setting cannot break sign-in.
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw) · License: GPLv3 · Deactivate-safe: yes
 * Usage: node tools/build-allow-auth.mjs <extensionDir>   (writes rulesets/main/crucible-allow-auth.json)
 ******************************************************************************/
import fs from 'node:fs';
import path from 'node:path';

export const ALLOW_ID = 'crucible-allow-auth';
const P = 2000000;
const ALL_TYPES = [ 'main_frame', 'sub_frame', 'stylesheet', 'script', 'image', 'font', 'object', 'xmlhttprequest',
    'ping', 'csp_report', 'media', 'websocket', 'webtransport', 'webbundle', 'other' ];

export const CAPTCHA_FILTERS = [ '||google.com/recaptcha/', '||gstatic.com/recaptcha/', '||recaptcha.net^',
    '||www.recaptcha.net^', '||hcaptcha.com^', '||challenges.cloudflare.com^', '||apple.com/appleauth/' ];
export const FAMILIES = {
    meta: [ 'instagram.com', 'cdninstagram.com', 'facebook.com', 'facebook.net', 'fbcdn.net', 'fbsbx.com', 'meta.com',
        'messenger.com', 'threads.net', 'whatsapp.com' ],
    google: [ 'google.com', 'accounts.google.com', 'gstatic.com', 'googleapis.com', 'googleusercontent.com', 'youtube.com' ],
    apple: [ 'apple.com', 'icloud.com', 'cdn-apple.com', 'mzstatic.com' ],
    microsoft: [ 'microsoft.com', 'microsoftonline.com', 'live.com', 'msauth.net', 'msftauth.net', 'office.com', 'outlook.com', 'xbox.com' ],
    x: [ 'x.com', 'twitter.com', 'twimg.com' ],
    linkedin: [ 'linkedin.com', 'licdn.com' ],
};
// Dedicated sign-in hosts: everything they load is sign-in, so all request types are allowed from any page.
export const IDP_HOSTS = [ 'accounts.google.com', 'appleid.apple.com', 'idmsa.apple.com', 'appleid.cdn-apple.com',
    'login.microsoftonline.com', 'login.live.com', 'aadcdn.msauth.net', 'aadcdn.msftauth.net',
    'accountscenter.meta.com', 'auth.meta.com' ];
// Shared hosts that also serve trackers (facebook.com/tr …): only their sign-in popups/iframes, never a pixel.
export const IDP_FRAME_HOSTS = [ 'www.facebook.com', 'm.facebook.com', 'api.x.com', 'x.com', 'www.linkedin.com' ];

export function buildRules() {
    const rules = [];
    let id = 1;
    for ( const f of CAPTCHA_FILTERS ) {
        rules.push({ id: id++, priority: P, action: { type: 'allow' }, condition: { urlFilter: f, resourceTypes: ALL_TYPES } });
    }
    for ( const doms of Object.values(FAMILIES) ) {
        rules.push({ id: id++, priority: P, action: { type: 'allow' },
            condition: { requestDomains: doms, initiatorDomains: doms, resourceTypes: ALL_TYPES } });
    }
    rules.push({ id: id++, priority: P, action: { type: 'allow' },
        condition: { requestDomains: IDP_HOSTS, resourceTypes: [ 'main_frame', 'sub_frame', 'script', 'xmlhttprequest', 'stylesheet', 'image', 'font', 'other' ] } });
    rules.push({ id: id++, priority: P, action: { type: 'allow' },
        condition: { requestDomains: IDP_FRAME_HOSTS, resourceTypes: [ 'main_frame', 'sub_frame' ] } });
    return rules;
}

if ( import.meta.url === `file://${process.argv[1]}` ) {
    const out = process.argv[2];
    if ( !out ) { console.error('usage: build-allow-auth.mjs <extensionDir>'); process.exit(2); }
    const rules = buildRules();
    fs.writeFileSync(path.join(out, 'rulesets/main', ALLOW_ID + '.json'), JSON.stringify(rules));
    console.log(`${ALLOW_ID}: ${rules.length} allow rule(s)`);
}
