/*******************************************************************************
 * tools/strip-embargoed.mjs v1.0.0 — keep U.S.-embargoed sites out of the blocker
 * Purpose: Apple rejected the CRUCiBLE Security iOS app (Guideline 5, 2026-12-17) because the Safari
 *          blocker's compiled rules contained Iranian web addresses (offerdaily.ir, l.vrgl.ir, ...).
 *          Two modes:
 *            lists <dir>  — rewrite the cached filter-list texts the engine compiles from: drop embargoed
 *                           hostnames from a rule's domain list (a.com,b.ir##.ad -> a.com##.ad); drop the
 *                           whole rule when the embargoed name is its target or nothing is left.
 *            check <dir>  — fail (exit 1) if any file under a built extension still names an embargoed
 *                           domain. build.sh runs it on every Safari build so this cannot come back.
 *          Embargoed TLDs: .ir (Iran), .cu (Cuba), .sy (Syria), .kp (North Korea). The Persian list
 *          (irn-0) is excluded from the Safari build entirely by build.sh.
 * Usage:   node tools/strip-embargoed.mjs lists <mv3-data/target>   |   node tools/strip-embargoed.mjs check <dist/target>
 * Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-12-29 · License: GPLv3
 * Replaces: nothing · Related: build.sh
 * Deactivate-safe: yes (removing the build.sh lines restores stock lists; only filter lines for
 *          embargoed sites are affected)
 ******************************************************************************/
import fs from 'node:fs';
import path from 'node:path';

const TLD = '(?:ir|cu|sy|kp)';
// a hostname label sequence ending in an embargoed TLD, not followed by more hostname characters
const HOST = new RegExp(`(?<![a-z0-9_-])(?:[a-z0-9-]+\\.)+${TLD}(?![a-z0-9_.-]*[a-z0-9_-])`, 'i');
const HOST_G = new RegExp(HOST.source, 'gi');
const isBad = s => HOST.test(s.replace(/^~/, '').replace(/^\*\./, ''));
// other names the reviewers flagged that are not on embargoed TLDs
// Iranian-run sites on other endings, and sites of the embargoed regions (Crimea, Donetsk, Luhansk), found by audit
// 2026-12-30. Names count only inside a hostname.
const EXTRA = new RegExp([
    'hamtamovie\\.', 'offerdaily\\.', 'vrgl\\.',
    '(?<![a-z0-9-])(?:aparat\\.com|mehrnews\\.com|presstv\\.(?:com|co\\.uk)|varzesh3\\.com|namnak\\.com|yektanet\\.com|clickyab\\.com|najva\\.com|sabavision\\.com|torob\\.com|adro\\.co|allcrimea\\.net)(?![a-z0-9-])',
    '(?<![a-z0-9-])(?:tehrantimes\\.com|downloadha\\.com|farsroid\\.com|c-inform\\.info|zadonbass\\.org)(?![a-z0-9-])',
    '(?<![a-z])iran[a-z0-9-]*\\.(?:com|net|org|info|news|ru|su|ua|tv|co|me)(?![a-z0-9-])',
    '(?<![a-z0-9-])[a-z0-9-]*(?:crimea|krym|sevastopol|donbass|donetsk|lugansk|luhansk)[a-z0-9-]*(?:\\.2bb)?\\.(?:com|net|org|info|news|name|ru|su|ua|tv|co|me)(?![a-z0-9-])',
].join('|'), 'i');

function cleanLine(line) {
    if ( !HOST.test(line) && !EXTRA.test(line) ) { return line; }
    if ( line.startsWith('!') || line.startsWith('[') ) { return null; }   // comments
    // cosmetic / scriptlet: domains##body, domains#@#body, #?#, #$#, #%#
    const m = /^([^#]*?)(#@?[?$%]?#.*)$/.exec(line);
    if ( m ) {
        const [ , left, body ] = m;
        if ( HOST.test(body) || EXTRA.test(body) ) { return null; }
        if ( left === '' ) { return line; }
        const kept = left.split(',').filter(d => !isBad(d) && !EXTRA.test(d));
        if ( kept.length === 0 ) { return null; }
        // only exceptions (~x) left would widen a site-specific rule into a generic one
        if ( kept.every(d => d.startsWith('~')) ) { return null; }
        return kept.join(',') + body;
    }
    // network: pattern$options
    const i = line.lastIndexOf('$');
    const pattern = i > 0 ? line.slice(0, i) : line;
    const opts = i > 0 ? line.slice(i + 1) : '';
    if ( HOST.test(pattern) || EXTRA.test(pattern) ) { return null; }
    const out = [];
    for ( const o of opts.split(',') ) {
        const d = /^(domain|from|to|denyallow)=(.*)$/.exec(o);
        if ( !d ) {
            if ( HOST.test(o) || EXTRA.test(o) ) { return null; }
            out.push(o); continue;
        }
        const kept = d[2].split('|').filter(x => !isBad(x) && !EXTRA.test(x));
        if ( kept.length === 0 || kept.every(x => x.startsWith('~')) ) { return null; }
        out.push(`${d[1]}=${kept.join('|')}`);
    }
    return `${pattern}$${out.join(',')}`;
}

function walk(dir) {
    const files = [];
    for ( const e of fs.readdirSync(dir, { withFileTypes: true }) ) {
        const p = path.join(dir, e.name);
        if ( e.isDirectory() ) { files.push(...walk(p)); } else { files.push(p); }
    }
    return files;
}

const [ mode, dir ] = process.argv.slice(2);
if ( !dir || !fs.existsSync(dir) ) { console.error('usage: strip-embargoed.mjs <lists|check> <dir>'); process.exit(2); }

if ( mode === 'lists' ) {
    let changed = 0, dropped = 0, edited = 0;
    for ( const f of walk(dir) ) {
        if ( path.basename(f) === 'secret.txt' ) { continue; }
        const text = fs.readFileSync(f, 'utf8');
        if ( !HOST.test(text) && !EXTRA.test(text) ) { continue; }
        const lines = text.split('\n');
        const out = [];
        for ( const l of lines ) {
            const c = cleanLine(l);
            if ( c === null ) { dropped++; continue; }
            if ( c !== l ) { edited++; }
            out.push(c);
        }
        fs.writeFileSync(f, out.join('\n'));
        changed++;
    }
    console.log(`strip-embargoed: ${changed} list(s) changed, ${dropped} rule(s) dropped, ${edited} rule(s) narrowed`);
} else if ( mode === 'check' ) {
    const hits = [];
    for ( const f of walk(dir) ) {
        if ( !/\.(js|json|html|txt|css|plist)$/i.test(f) ) { continue; }
        const text = fs.readFileSync(f, 'utf8');
        for ( const m of text.matchAll(HOST_G) ) { hits.push(`${path.relative(dir, f)}: ${m[0]}`); }
        const x = text.match(EXTRA);
        if ( x ) { hits.push(`${path.relative(dir, f)}: ${x[0]}`); }
    }
    if ( hits.length ) {
        console.error(`strip-embargoed check FAILED: ${hits.length} embargoed name(s)\n` + hits.slice(0, Number(process.env.SHOW || 40)).join('\n'));
        process.exit(1);
    }
    console.log('strip-embargoed check: 0 embargoed names');
} else {
    console.error('mode must be lists or check'); process.exit(2);
}
