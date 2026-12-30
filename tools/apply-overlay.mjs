/*******************************************************************************
 * tools/apply-overlay.mjs v1.3.0 (v1.3.0: sign-in & security allow-list; v1.2.0: CRUCiBLE build number in the version; v1.1.0: manifest key + nativeMessaging) — turn a stock MV3 build into the CRUCiBLE Ad & Tracker Blocker.
 * Steps (upstream code is copied, never edited in place):
 *   1. copy the stock build to the output dir
 *   2. add crucible/ (popup panel, counter worker, About page) + CRUCiBLE icons
 *   3. compile the CRUCiBLE scam list into a ruleset; register it (enabled) + enable LAN-intrusion block
 *   4. manifest: background worker -> crucible/sw.js, homepage, author
 *   5. rebrand user-visible strings in every locale (vendor names stay only on the About/license page)
 *   6. popup.html: load the CRUCiBLE panel
 *   7. non-block-ids.json: allow/header rule ids, so counters only count real blocks
 *   8. ship third-party license texts the stock build omits
 *   9. report any vendor name still visible in UI files (build fails if one is found)
 * Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes (writes only the output dir)
 * Usage:   node tools/apply-overlay.mjs <stockBuildDir> <outDir> <upstreamRepoDir>
 ******************************************************************************/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

const [ stock, out, upstream ] = process.argv.slice(2);
if ( !stock || !out || !upstream ) {
    console.error('usage: apply-overlay.mjs <stockBuildDir> <outDir> <upstreamRepoDir>'); process.exit(2);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const rd = f => JSON.parse(fs.readFileSync(path.join(out, f), 'utf8'));
const wr = (f, o) => fs.writeFileSync(path.join(out, f), typeof o === 'string' ? o : JSON.stringify(o, null, 1));

const NAME = 'CRUCiBLE Ad & Tracker Blocker';
const SHORT = 'CRUCiBLE Blocker';
const DESC = 'Free ad, tracker, malware and scam blocker from CRUCiBLE SECURiTY. Your browsing never leaves your device.';
const HOME = 'https://www.gocruciblesecurity.com/blocker';
const EXTRA_ON = [ 'block-lan' ];

// 1
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(stock, out, { recursive: true });
fs.rmSync(path.join(out, 'log.txt'), { force: true });

// 2
fs.cpSync(path.join(root, 'overlay/mv3/crucible'), path.join(out, 'crucible'), { recursive: true });
for ( const f of fs.readdirSync(path.join(root, 'overlay/img/png')) ) {
    fs.copyFileSync(path.join(root, 'overlay/img/png', f), path.join(out, 'img', f));
}

// 3
execFileSync('node', [ path.join(root, 'tools/build-crucible-list.mjs'), out ], { stdio: 'inherit' });
fs.renameSync(path.join(out, 'crucible-scam.hosts'), path.join(out, 'crucible/crucible-scam.hosts'));
const nScam = rd('rulesets/main/crucible-scam.json').reduce((n, r) => n + r.condition.requestDomains.length, 0);
const details = rd('rulesets/ruleset-details.json').filter(d => d.id !== 'crucible-scam');
for ( const d of details ) { if ( EXTRA_ON.includes(d.id) ) { d.enabled = true; } }
details.unshift({
    id: 'crucible-scam', name: 'CRUCiBLE – Scam & phishing sites', group: 'malware', enabled: true,
    homeURL: HOME,
    filters: { total: nScam, accepted: nScam, rejected: 0 },
    rules: { total: nScam ? 1 : 0, plain: nScam ? 1 : 0, regex: 0, strictblock: nScam ? 1 : 0, rejected: 0 },
    css: { generic: 0, specific: 0 },
});
wr('rulesets/ruleset-details.json', details);

// 4
const m = rd('manifest.json');
// v1.3.0 (2026-11-13): Safari (and Firefox) use background.scripts; Chromium uses a service worker — keep each shape.
const isSafari = !!(m.browser_specific_settings && m.browser_specific_settings.safari);
m.background = m.background && Array.isArray(m.background.scripts)
    ? Object.assign({}, m.background, { scripts: [ '/crucible/sw.js' ] })
    : { service_worker: '/crucible/sw.js', type: 'module' };
m.homepage_url = HOME;
m.short_name = SHORT;
m.author = 'CRUCiBLE CAPiTAL SYSTEMS LLC';
// 4d (2026-11-15) — YouTube audio guard: mutes the <video> just before a blocked ad slot cuts playback, restores the
//     user's exact mute state after it plays again (no crackle). MAIN world so it sees the player's media calls.
//     No new permission: host_permissions is already <all_urls>.
// 4d2 (2026-12-30) — the guard is no longer a fixed manifest script: it is registered with the in-page ad scripts in
//     js/scripting-manager.js (see 4a2), only where YouTube is being filtered, so "blocking off" runs nothing of ours.
m.content_scripts = (m.content_scripts || []).filter(c => !(c.js || []).includes('/crucible/yt-audio-guard.js'));
const res = m.declarative_net_request.rule_resources.filter(r => r.id !== 'crucible-scam');
for ( const r of res ) { if ( EXTRA_ON.includes(r.id) ) { r.enabled = true; } }
res.unshift({ id: 'crucible-scam', enabled: true, path: '/rulesets/main/crucible-scam.json' });
m.declarative_net_request.rule_resources = res;
delete m.update_url;
// 4a2 (2026-12-30) — with blocking off everywhere (signed out, or the app's switch) the engine's list of allowed sites is
//     empty, and it then registers its in-page ad scripts (YouTube included) for EVERY site. Register none, so "off"
//     is really off. All targets (found on Android; the same engine code ships in Safari and Chromium).
{
    const sm = path.join(out, 'js/scripting-manager.js');
    const smSrc = fs.readFileSync(sm, 'utf8');
    const WORLD = "    for ( const world of [ 'ISOLATED', 'MAIN' ] ) {\n        const js = [];";
    if ( !smSrc.includes('CRUCiBLE: off means off') ) {
        if ( !smSrc.includes(WORLD) ) { console.error('scripting-manager.js: scriptlet anchor not found'); process.exit(1); }
        fs.writeFileSync(sm, smSrc.replace(WORLD,
            "    if ( !hasBroadHostPermission && permissionGrantedHostnames.length === 0 ) { return; } // CRUCiBLE: off means off\n" + WORLD));
    }
    // YouTube audio guard: register it only for the YouTube hosts that are being filtered (optimal/complete).
    const s2 = fs.readFileSync(sm, 'utf8');
    const TOOLBAR = '        registerToolbarIconToggler(context),\n    ]);';
    const REG = 'export async function registerContentScripts() {';
    if ( !s2.includes('CRUCiBLE: yt guard') ) {
        if ( !s2.includes(TOOLBAR) || !s2.includes(REG) ) { console.error('scripting-manager.js: yt guard anchor not found'); process.exit(1); }
        const fn = [
            '// CRUCiBLE: yt guard — run /crucible/yt-audio-guard.js only on YouTube hosts that are filtered (not off/basic).',
            'export function crucibleYtGuardMatches(fm) {',
            '    const under = (set, d) => [ ...set ].some(h => h === d || h.endsWith(`.${d}`) || d.endsWith(`.${h}`));',
            "    const allOn = fm.optimal.has('all-urls') || fm.complete.has('all-urls');",
            '    const out = [];',
            "    for ( const d of [ 'youtube.com', 'youtube-nocookie.com' ] ) {",
            '        const off = under(fm.none, d) || under(fm.basic, d);',
            '        const on = under(fm.optimal, d) || under(fm.complete, d);',
            '        if ( on || (allOn && !off) ) { out.push(`*://*.${d}/*`, `*://${d}/*`); }',
            '    }',
            '    return out;',
            '}',
            'function registerCrucibleYtGuard(context) {',
            '    const matches = crucibleYtGuardMatches(context.filteringModeDetails);',
            '    if ( matches.length === 0 ) { return; }',
            "    context.toAdd.push({ id: 'crucible-yt-guard', js: [ '/crucible/yt-audio-guard.js' ], matches,",
            "        allFrames: true, runAt: 'document_start', world: 'MAIN' });",
            '}',
            '',
        ].join('\n');
        fs.writeFileSync(sm, s2.replace(REG, fn + REG).replace(TOOLBAR,
            '        registerToolbarIconToggler(context),\n        registerCrucibleYtGuard(context),\n    ]);'));
    }
}
// 4b (2026-11-11, desktop-app link) — fixed extension ID (public key; the private key is kept off-repo in
//     ~/.crucible-keys, needed for the store upload) + permission to talk to the app's local connector.
if ( !isSafari ) { m.key = fs.readFileSync(path.join(root, 'overlay/manifest-key.txt'), 'utf8').trim(); }   // Chromium fixed ID only
m.permissions = Array.from(new Set([ ...(m.permissions || []), 'nativeMessaging' ]));
// 4c (2026-11-12) — CRUCiBLE build number as the 4th version part, so every CRUCiBLE release is a NEW version
//     (the app re-stages the extension only when the version changes). overlay/build-number.txt: bump per release.
m.version = `${m.version.split('.').slice(0, 3).join('.')}.${fs.readFileSync(path.join(root, 'overlay/build-number.txt'), 'utf8').trim()}`;
wr('manifest.json', m);

// 5
const BRAND = [
    [ /uBlock Origin Lite/g, SHORT ], [ /uBO Lite/g, SHORT ], [ /uBlock Origin/g, SHORT ],
    [ /\buBOL\b/g, SHORT ], [ /\buBO\b/g, SHORT ], [ /\buBlock₀?/g, SHORT ],
];
for ( const loc of fs.readdirSync(path.join(out, '_locales')) ) {
    const f = `_locales/${loc}/messages.json`;
    const msgs = rd(f);
    for ( const [ k, v ] of Object.entries(msgs) ) {
        if ( typeof v.message !== 'string' ) { continue; }
        if ( k === 'extName' ) { v.message = NAME; continue; }
        if ( k === 'extShortName' ) { v.message = SHORT; continue; }
        if ( k === 'extShortDesc' && loc === 'en' ) { v.message = DESC; continue; }
        for ( const [ re, to ] of BRAND ) { v.message = v.message.replace(re, to); }
    }
    wr(f, msgs);
}

// 5b — user-visible text and links in the stock pages (ids/classes/file names are internal and stay)
const LINKS = [
    [ 'https://github.com/uBlockOrigin/uBOL-home/wiki/Privacy-policy', 'https://www.gocruciblesecurity.com/privacy-policy' ],
    [ 'https://github.com/uBlockOrigin/uBOL-home/releases', 'https://github.com/CRUCiBLE-CAPITAL-SYSTEMS/crucible-adblock/releases' ],
    [ 'https://github.com/uBlockOrigin/uBOL-home/wiki', HOME ],
    [ 'https://github.com/gorhill/uBlock/wiki/Strict-blocking', HOME ],
    [ 'href="https://github.com/gorhill/uBlock" data-i18n="aboutCode"', 'href="https://github.com/CRUCiBLE-CAPITAL-SYSTEMS/crucible-adblock" data-i18n="aboutCode"' ],
];
// Contributor / translation / filter-list credits in the settings "About" tab are attribution and stay.
const CREDITS = [ 'https://github.com/gorhill/uBlock/graphs/contributors', 'https://crowdin.com/project/ublock',
    'https://github.com/uBlockOrigin/uAssets/graphs/contributors' ];
for ( const f of fs.readdirSync(out).filter(f => f.endsWith('.html')) ) {
    let t = fs.readFileSync(path.join(out, f), 'utf8');
    for ( const [ a, b ] of LINKS ) { t = t.split(a).join(b); }
    t = t.replace(/<title>([^<]*)<\/title>/g, (s, x) => `<title>${x.replace(/uBO Lite|uBlock Origin Lite|uBO/g, SHORT)}</title>`)
         .replace(/alt="uBO Lite"/g, `alt="${SHORT}"`);
    fs.writeFileSync(path.join(out, f), t);
}
fs.copyFileSync(path.join(root, 'overlay/img/crucible-blocker.svg'), path.join(out, 'img/ublock.svg'));

// 6
let html = fs.readFileSync(path.join(out, 'popup.html'), 'utf8');
if ( !html.includes('crucible/popup-addon') ) {
    html = html.replace('</head>', '<link rel="stylesheet" href="crucible/popup-addon.css">\n</head>')
               .replace('</body>', '<script src="crucible/popup-addon.js" type="module"></script>\n</body>');
}
wr('popup.html', html);

// 7
const nonBlock = {};
for ( const r of m.declarative_net_request.rule_resources ) {
    const rules = JSON.parse(fs.readFileSync(path.join(out, r.path), 'utf8'));
    const ids = rules.filter(x => x.action.type !== 'block' && x.action.type !== 'redirect').map(x => x.id);
    if ( ids.length ) { nonBlock[r.id] = ids; }
}
wr('crucible/non-block-ids.json', JSON.stringify(nonBlock));
// 7b (2026-11-22) — built-in sign-in & security allow-list (Instagram login incident): always on, top priority.
execFileSync('node', [ path.join(root, 'tools/add-allow-auth.mjs'), out ], { stdio: 'inherit' });

// 8
fs.mkdirSync(path.join(out, 'crucible/licenses'), { recursive: true });
fs.copyFileSync(path.join(upstream, 'src/img/fontawesome/LICENSE.txt'), path.join(out, 'crucible/licenses/font-awesome-4.7.LICENSE.txt'));
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(out, 'LICENSE.txt'));

// 9 — vendor names must not show anywhere a user looks (About/licenses and code comments excepted)
const visible = [];
const skip = /\/(crucible\/about\.html|crucible\/licenses\/|lib\/|rulesets\/|web_accessible_resources\/|js\/|LICENSE|README)/;
const walk = d => {
    for ( const e of fs.readdirSync(d, { withFileTypes: true }) ) {
        const p = path.join(d, e.name);
        if ( e.isDirectory() ) { walk(p); continue; }
        const rel = '/' + path.relative(out, p);
        // Displayed text lives only in pages, the manifest and translations (other JSON is rule data).
        if ( skip.test(rel) || !(/\.html$/.test(e.name) || rel === '/manifest.json' || rel.startsWith('/_locales/')) ) { continue; }
        let t = fs.readFileSync(p, 'utf8');
        if ( rel.startsWith('/_locales/') ) {          // only what is displayed, not translator notes
            t = Object.values(JSON.parse(t)).map(v => v.message || '').join('\n');
        } else if ( e.name.endsWith('.html') ) {       // ids, classes and file paths are never displayed
            t = t.replace(/\s(id|class|src|data-[a-z-]+)="[^"]*"/g, '');
            for ( const c of CREDITS ) { t = t.split(c).join(''); }
        }
        const hit = t.match(/uBlock|uBO(L| Lite)?\b|gorhill|uBOL-home/);
        if ( hit ) { visible.push(`${rel}: "${hit[0]}"`); }
    }
};
walk(out);
if ( visible.length ) {
    console.error('VENDOR NAMES STILL VISIBLE:\n  ' + visible.join('\n  '));
    process.exit(1);
}
console.log(`overlay OK -> ${out}  (scam domains ${nScam}, rulesets ${res.length}, non-block lists ${Object.keys(nonBlock).length})`);
