/*******************************************************************************
 * tools/add-allow-auth.mjs v1.0.0 (2026-11-22) — add the built-in sign-in & security ALLOW ruleset to a built
 * extension folder (a dist/ build OR an installed unpacked copy). Idempotent.
 *   • rulesets/main/crucible-allow-auth.json (tools/build-allow-auth.mjs)
 *   • manifest.json: registered, enabled, FIRST in rule_resources
 *   • js/ruleset-manager.js: enableRulesets() always keeps it on (no user setting can turn it off)
 *   • crucible/non-block-ids.json: its rules are not counted as blocks
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw) · License: GPLv3 · Deactivate-safe: yes
 * Usage: node tools/add-allow-auth.mjs <extensionDir>
 ******************************************************************************/
import fs from 'node:fs';
import path from 'node:path';
import { ALLOW_ID, buildRules } from './build-allow-auth.mjs';

const dir = process.argv[2];
if ( !dir ) { console.error('usage: add-allow-auth.mjs <extensionDir>'); process.exit(2); }
const p = f => path.join(dir, f);
const m = JSON.parse(fs.readFileSync(p('manifest.json'), 'utf8'));
const rules = buildRules();
// The Gecko engine (Android Safe Browser) rejects a WHOLE rule that names a request type it does not know, which
// silently dropped 13 of the 15 allow rules. Leave those two types out there.
if ( m.browser_specific_settings?.gecko ) {
    for ( const r of rules ) {
        r.condition.resourceTypes = r.condition.resourceTypes.filter(t => t !== 'webtransport' && t !== 'webbundle');
    }
}
fs.writeFileSync(p(`rulesets/main/${ALLOW_ID}.json`), JSON.stringify(rules));
const res = m.declarative_net_request.rule_resources.filter(r => r.id !== ALLOW_ID);
res.unshift({ id: ALLOW_ID, enabled: true, path: `/rulesets/main/${ALLOW_ID}.json` });
m.declarative_net_request.rule_resources = res;
fs.writeFileSync(p('manifest.json'), JSON.stringify(m, null, 1));

const rmPath = p('js/ruleset-manager.js');
let rm = fs.readFileSync(rmPath, 'utf8');
const ANCHOR = 'async function enableRulesets(ids) {\n    const afterIds = new Set(ids);\n';
if ( !rm.includes(`afterIds.add('${ALLOW_ID}')`) ) {
    if ( !rm.includes(ANCHOR) ) { console.error('ruleset-manager.js: enableRulesets anchor not found'); process.exit(1); }
    rm = rm.replace(ANCHOR, ANCHOR + `    afterIds.add('${ALLOW_ID}'); // CRUCiBLE: sign-in & security allow-list is always on\n`);
    fs.writeFileSync(rmPath, rm);
}

const nbPath = p('crucible/non-block-ids.json');
const nb = fs.existsSync(nbPath) ? JSON.parse(fs.readFileSync(nbPath, 'utf8')) : {};
nb[ALLOW_ID] = rules.map(r => r.id);
fs.writeFileSync(nbPath, JSON.stringify(nb));
console.log(`${ALLOW_ID}: ${rules.length} allow rules added to ${dir}`);
