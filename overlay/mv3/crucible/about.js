/*******************************************************************************
 * crucible/about.js v1.0.0 — fills the About page: version + one row per bundled filter list (name,
 * home/license link) read from the built rulesets, so attributions can never drift from what ships.
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes
 ******************************************************************************/
(async ( ) => {
    document.getElementById('ver').textContent = chrome.runtime.getManifest().version;
    const tb = document.querySelector('#lists tbody');
    let rows = [];
    try { rows = await (await fetch('/rulesets/ruleset-details.json')).json(); } catch {}
    for ( const r of rows ) {
        const tr = document.createElement('tr');
        const a = document.createElement('td');
        a.textContent = r.name || r.id;
        const b = document.createElement('td');
        if ( r.homeURL ) {
            const link = document.createElement('a');
            link.href = r.homeURL; link.target = '_blank'; link.rel = 'noopener';
            link.textContent = r.homeURL.replace(/^https?:\/\//, '');
            b.append(link);
        } else {
            b.textContent = r.id === 'crucible-scam' ? 'CRUCiBLE SECURiTY (this project)' : '';
        }
        tr.append(a, b);
        tb.append(tr);
    }
})();
