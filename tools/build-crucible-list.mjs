/*******************************************************************************
 * tools/build-crucible-list.mjs v1.0.0 — compile lists/crucible-scam.txt (+ optional remote source) into
 * the two ruleset files the blocking engine expects:
 *   rulesets/main/crucible-scam.json        block sub-resource loads from listed domains
 *   rulesets/strictblock/crucible-scam.json send a direct visit to the warning page
 * plus a hosts-style export (crucible-scam.hosts) that the desktop DNS Shield and the Firefox build reuse.
 * Remote source: env CRUCIBLE_SCAM_SOURCE_URL = a public, read-only newline list (no key in any file).
 * Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes
 * Usage:   node tools/build-crucible-list.mjs <outDir>
 ******************************************************************************/
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HOST = /^(?=.{1,253}$)(?!-)[a-z0-9-]{1,63}(\.(?!-)[a-z0-9-]{1,63})+$/;

export function parseList(text) {
    const out = new Set();
    for ( let line of text.split(/\r?\n/) ) {
        line = line.replace(/#.*/, '').trim().toLowerCase();
        if ( line === '' ) { continue; }
        line = line.replace(/^(0\.0\.0\.0|127\.0\.0\.1)\s+/, '').replace(/^\|\|/, '').replace(/\^.*$/, '');
        if ( HOST.test(line) ) { out.add(line); }
    }
    return [ ...out ].sort();
}

export function toRules(domains) {
    if ( domains.length === 0 ) { return { main: [], strict: [] }; }
    return {
        main: [ { id: 1, action: { type: 'block' }, condition: { requestDomains: domains } } ],
        strict: [ {
            id: 1,
            action: { type: 'redirect', redirect: { regexSubstitution: '/strictblock.html#\\0' } },
            // Same shape as upstream strict-block rules: main_frame is REQUIRED (without it a direct visit
            // is never matched — found in testing 2026-11-11).
            condition: { regexFilter: '^https?://.*', requestDomains: domains, resourceTypes: [ 'main_frame' ] },
        } ],
    };
}

async function main() {
    const outDir = process.argv[2];
    if ( !outDir ) { console.error('usage: build-crucible-list.mjs <outDir>'); process.exit(2); }
    const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
    let text = fs.readFileSync(path.join(root, 'lists/crucible-scam.txt'), 'utf8');
    const src = process.env.CRUCIBLE_SCAM_SOURCE_URL;
    if ( src ) {
        const r = await fetch(src);
        if ( !r.ok ) { throw new Error(`remote list HTTP ${r.status}`); }
        text += '\n' + await r.text();
    }
    const domains = parseList(text);
    const { main, strict } = toRules(domains);
    fs.mkdirSync(path.join(outDir, 'rulesets/main'), { recursive: true });
    fs.mkdirSync(path.join(outDir, 'rulesets/strictblock'), { recursive: true });
    fs.writeFileSync(path.join(outDir, 'rulesets/main/crucible-scam.json'), JSON.stringify(main));
    fs.writeFileSync(path.join(outDir, 'rulesets/strictblock/crucible-scam.json'), JSON.stringify(strict));
    fs.writeFileSync(path.join(outDir, 'crucible-scam.hosts'), domains.map(d => `0.0.0.0 ${d}`).join('\n') + '\n');
    console.log(`crucible-scam: ${domains.length} domain(s)`);
    return domains.length;
}

if ( fileURLToPath(import.meta.url) === path.resolve(process.argv[1]) ) { main(); }
