/*******************************************************************************
 * crucible/popup-addon.js v1.3.0 — CRUCiBLE Ad & Tracker Blocker popup panel
 * Purpose:   One-screen CRUCiBLE panel on top of the stock popup: blocked on this page + all-time,
 *            big on/off for this site, "Report a broken site" (to CRUCiBLE, hostname only, user-initiated),
 *            a one-time Chrome-only limits notice, and the free-bonus link to the paid security tiers.
 *            Free with a FREE account (Wyatt 2026-11-11): signed out -> a create-account/sign-in card instead of
 *            the panel (blocking is off until sign-in, see crucible/sw.js); signed in -> email + Sign out.
 * Author:    CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11
 * License:   GPLv3
 * Replaces:  the stock popup's "Report" button (which filed a public issue with the upstream project)
 * v1.3.0:    desktop-app link: with the app present, the app is the sign-in (no extension login, no sign-out
 *            here) and its Blocker switch can pause this browser.
 * v1.2.0:    account card + signed-in footer (free account required).
 * v1.3.0:    2026-12-06 paid plans only (Pro): locked cards say so, with an Upgrade link.
 * v1.4.0:    2026-12-07 "Report a problem" link on every card (opens gocruciblesecurity.com/report-problem with only
 *            the blocker version and on/off state, which the person sees before sending).
 * v1.1.0:    counts come from crucible/tally.js directly (message reply was swallowed by the stock background)
 * Deactivate-safe: yes — remove the two crucible/popup-addon.* tags from popup.html
 ******************************************************************************/

import { countBlocks, tally } from '/crucible/tally.js';
import { getSession, isPaid, signOut, SITE } from '/crucible/account.js';
import { askApp } from '/crucible/bridge.js';
const CHROME_NOTE = 'Chrome limits ad blockers. Blocking is weaker, especially on YouTube. For full protection use Firefox, Edge or Brave.';
const NOTE_KEY = 'crucibleChromeNoteSeen';

const $ = s => document.querySelector(s);
const send = msg => chrome.runtime.sendMessage(msg);
const fmt = n => Number(n || 0).toLocaleString();

// Google Chrome only — not Edge, Brave, Opera, Vivaldi (all Chromium too).
async function isGoogleChrome() {
    if ( navigator.brave && typeof navigator.brave.isBrave === 'function' ) { return false; }
    const brands = (navigator.userAgentData && navigator.userAgentData.brands || []).map(b => b.brand);
    if ( brands.length === 0 ) { return false; }
    if ( brands.some(b => /Edge|Opera|Vivaldi|Brave|Yandex/i.test(b)) ) { return false; }
    return brands.some(b => b === 'Google Chrome');
}

// "Report a problem" (2026-12-07): opens the website form; only the blocker version + on/off ride along, shown before sending.
function problemLink(on) {
    const v = encodeURIComponent(chrome.runtime.getManifest().version || '');
    return `<a class="cr-problem" href="${SITE}/report-problem?src=blocker&v=${v}&on=${on ? 1 : 0}" target="_blank" rel="noopener"
      style="display:block;margin-top:8px;font-size:12px">🐞 Report a problem</a>`;
}

function panel() {
    const el = document.createElement('section');
    el.id = 'crucible-panel';
    el.innerHTML = `
      <div class="cr-head"><img src="/img/icon_32.png" alt=""><span>CRUCiBLE <b>Ad &amp; Tracker Blocker</b></span>
        <span class="cr-free">PRO</span></div>
      <div id="cr-chrome-note" class="cr-note" hidden><span></span><button type="button" id="cr-note-ok">Got it</button></div>
      <div class="cr-counts">
        <div><b id="cr-page">—</b><span>blocked on this page</span></div>
        <div><b id="cr-all">—</b><span>blocked since install<small id="cr-atleast"> (at least)</small></span></div>
      </div>
      <label class="cr-toggle"><input type="checkbox" id="cr-site"><span class="cr-track"></span>
        <span class="cr-label">Protection on <b id="cr-host">this site</b>: <i id="cr-state">…</i></span></label>
      <div class="cr-actions">
        <button type="button" id="cr-report">Report a broken site</button>
        <a id="cr-about" href="/crucible/about.html" target="_blank">About &amp; licenses</a>
      </div>
      <a class="cr-upsell" href="${SITE}/pricing?utm_source=blocker" target="_blank" rel="noopener">
        Part of your CRUCiBLE SECURiTY plan — see everything it protects →</a>
      <div class="cr-acct">Signed in as <b id="cr-email"></b> · <a href="#" id="cr-signout">Sign out</a></div>
      ${problemLink(true)}`;
    return el;
}

function signedOutCard() {
    const el = document.createElement('section');
    el.id = 'crucible-panel';
    el.innerHTML = `
      <div class="cr-head"><img src="/img/icon_32.png" alt=""><span>CRUCiBLE <b>Ad &amp; Tracker Blocker</b></span>
        <span class="cr-free">PRO</span></div>
      <p class="cr-gate">Blocking is <b>off</b>. The Ad &amp; Tracker Blocker is part of CRUCiBLE SECURiTY <b>Pro</b>
        ($20/mo). Sign in with your plan's account and ads, trackers and scam sites are blocked right away.</p>
      <button type="button" id="cr-signin" class="cr-cta">Sign in</button>
      <a class="cr-upsell" href="${SITE}/pricing?utm_source=blocker&utm_campaign=locked" target="_blank" rel="noopener">See plans and upgrade →</a>
      ${problemLink(false)}`;
    return el;
}

async function currentTab() {
    const [ tab ] = await chrome.tabs.query({ active: true, currentWindow: true });
    return tab;
}

async function pageCount(tabId) {
    try {
        return (await countBlocks({ tabId })).n;
    } catch {
        return null;   // API quota — show "—" rather than a made-up number
    }
}

function notPaidCard() {
    const el = document.createElement('section');
    el.id = 'crucible-panel';
    el.innerHTML = `
      <div class="cr-head"><img src="/img/icon_32.png" alt=""><span>CRUCiBLE <b>Ad &amp; Tracker Blocker</b></span>
        <span class="cr-free">PRO</span></div>
      <p class="cr-gate">Blocking is <b>off</b>. The Ad &amp; Tracker Blocker is part of CRUCiBLE SECURiTY <b>Pro</b> ($20/mo). Your account is on the free plan.</p>
      <a class="cr-cta" href="${SITE}/pricing?utm_source=blocker&utm_campaign=upgrade" target="_blank" rel="noopener">Upgrade</a>
      ${problemLink(false)}`;
    return el;
}

function appCard(app) {
    const el = document.createElement('section');
    el.id = 'crucible-panel';
    const why = !app.signed_in
        ? 'Open the <b>CRUCiBLE SECURiTY</b> app on this computer and sign in (Protection tab). Blocking turns on here automatically.'
        : app.paid === false
            ? `The Ad &amp; Tracker Blocker is part of CRUCiBLE SECURiTY <b>Pro</b> ($20/mo), and your account is on the free plan. <a href="${SITE}/pricing?utm_source=blocker&utm_campaign=upgrade" target="_blank" rel="noopener">Upgrade</a>`
            : 'Blocking is switched off in the <b>CRUCiBLE SECURiTY</b> app. Turn on <b>Ad &amp; Tracker Blocker</b> in the app\'s Protection tab.';
    el.innerHTML = `
      <div class="cr-head"><img src="/img/icon_32.png" alt=""><span>CRUCiBLE <b>Ad &amp; Tracker Blocker</b></span>
        <span class="cr-free">PRO</span></div>
      <p class="cr-gate">Blocking is <b>off</b>. ${why}</p>
      ${problemLink(false)}`;
    return el;
}

async function main() {
    const tl = await chrome.storage.local.get('crucibleTally');
    const app = await askApp((tl.crucibleTally || {}).total);
    if ( app.present && !(app.signed_in && app.enabled) ) {
        document.body.prepend(appCard(app));
        return;
    }
    const session = app.present ? { user: { email: app.email }, viaApp: true } : await getSession();
    if ( !session ) {
        document.body.prepend(signedOutCard());   // (#uBO-popup-panel is the <html> element, not a container)
        $('#cr-signin').addEventListener('click', ( ) => {
            chrome.tabs.create({ url: chrome.runtime.getURL('/crucible/welcome.html') });
            window.close();
        });
        return;
    }
    if ( !session.viaApp && !(await isPaid(session)) ) {
        document.body.prepend(notPaidCard());
        return;
    }
    document.body.prepend(panel());   // (#uBO-popup-panel is the <html> element, not a container)
    $('#cr-email').textContent = session.user.email || '';
    if ( session.viaApp ) {        // one sign-in: it lives in the app, so sign out there
        $('#cr-signout').replaceWith(Object.assign(document.createElement('span'), { textContent: 'via the CRUCiBLE SECURiTY app' }));
    } else {
        $('#cr-signout').addEventListener('click', async ev => {
            ev.preventDefault();
            await signOut();
            window.close();
        });
    }
    const tab = await currentTab();
    let url = null;
    try { url = new URL(tab.url); } catch {}
    const hostname = url && /^https?:$/.test(url.protocol) ? url.hostname : '';

    // Counts
    const pc = tab ? await pageCount(tab.id) : null;
    $('#cr-page').textContent = pc === null ? '—' : fmt(pc);
    const st = await tally().catch(( ) => null);
    $('#cr-all').textContent = st ? fmt(st.total) : '—';

    // Per-site on/off (off = filtering mode 0 "no filtering"; on = the user's default mode)
    const siteBox = $('#cr-site');
    if ( hostname === '' ) {
        siteBox.disabled = true;
        $('#cr-host').textContent = 'this page';
        $('#cr-state').textContent = 'not available here';
    } else {
        $('#cr-host').textContent = hostname;
        const details = await send({ what: 'popupPanelData', origin: url.origin, hostname }).catch(( ) => null);
        const level = details && typeof details.level === 'number' ? details.level : 1;
        siteBox.checked = level > 0;
        $('#cr-state').textContent = siteBox.checked ? 'ON' : 'OFF';
        siteBox.addEventListener('change', async ( ) => {
            siteBox.disabled = true;
            let target = 0;
            if ( siteBox.checked ) {
                const def = await send({ what: 'getDefaultFilteringMode' }).catch(( ) => 1);
                target = typeof def === 'number' && def > 0 ? def : 1;
            }
            const actual = await send({ what: 'setFilteringMode', hostname, level: target }).catch(( ) => level);
            siteBox.checked = actual > 0;
            $('#cr-state').textContent = siteBox.checked ? 'ON' : 'OFF';
            siteBox.disabled = false;
            chrome.tabs.reload(tab.id);
        });
    }

    // Report a broken site: to CRUCiBLE, hostname only, only when the user clicks.
    $('#cr-report').addEventListener('click', ( ) => {
        const u = new URL(`${SITE}/contact`);
        u.searchParams.set('topic', 'blocker-broken-site');
        if ( hostname ) { u.searchParams.set('site', hostname); }
        chrome.tabs.create({ url: u.href });
        window.close();
    });
    const stock = document.querySelector('#gotoReport');
    if ( stock ) { stock.style.display = 'none'; }

    // One-time Chrome limits notice (Google Chrome only).
    if ( await isGoogleChrome() ) {
        const seen = (await chrome.storage.local.get(NOTE_KEY))[NOTE_KEY];
        if ( !seen ) {
            const n = $('#cr-chrome-note');
            n.querySelector('span').textContent = CHROME_NOTE;
            n.hidden = false;
            $('#cr-note-ok').addEventListener('click', async ( ) => {
                await chrome.storage.local.set({ [NOTE_KEY]: Date.now() });
                n.hidden = true;
            });
        }
    }
}

main();
