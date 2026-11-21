/*******************************************************************************
 * crucible/welcome.js v2.0.0 — first-run sign-up / sign-in for the free CRUCiBLE account
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes
 ******************************************************************************/
import { getSession, signIn } from '/crucible/account.js';

const $ = s => document.querySelector(s);
let mode = 'up';

function setMode(m) {
    mode = m;
    $('#t-up').classList.toggle('on', m === 'up');
    $('#t-in').classList.toggle('on', m === 'in');
    $('#go').textContent = m === 'up' ? 'Create free account on our website' : 'Sign in';
    // v2.0.0: the password is only asked for when signing in (sign-up sets it on the website).
    $('#pw-row').hidden = m === 'up';
    $('#pw').required = m === 'in';
    $('#terms').hidden = m !== 'up';
    $('#msg').textContent = '';
}

// v2.0.0 (2026-11-20, Wyatt: separate account per app): new accounts are created on the website (email code →
// password), which makes a Crucible Security account of its own; then sign in here. Same for every email.
function finishOnWebsite(email) {
    try { window.open('https://www.gocruciblesecurity.com/signup?utm_source=extension', '_blank', 'noopener'); } catch (e) { /* ignore */ }
    setMode('in');
    $('#email').value = email;
    setTimeout(( ) => { $('#msg').className = 'ok'; }, 0);
    return 'Finish creating your account on our website — it just opened in a new tab. We email you a code there. Then sign in here with that email and password.';
}

function showSignedIn(s) {
    $('#form').hidden = true;
    $('#who').textContent = s.user.email || 'your account';
    $('#signed-in').hidden = false;
}

$('#t-up').addEventListener('click', ( ) => setMode('up'));
$('#t-in').addEventListener('click', ( ) => setMode('in'));
$('#form').addEventListener('submit', async ev => {
    ev.preventDefault();
    const email = $('#email').value.trim(), pw = $('#pw').value;
    const msg = $('#msg');
    $('#go').disabled = true;
    msg.className = '';
    msg.textContent = mode === 'up' ? 'Creating your free account…' : 'Signing in…';
    try {
        if ( mode === 'up' ) {
            msg.className = 'ok';
            msg.textContent = finishOnWebsite(email);
        } else {
            showSignedIn(await signIn(email, pw));
        }
    } catch (e) {
        msg.className = 'err';
        msg.textContent = /confirm/i.test(e.message) ? 'Please confirm your email first (check your inbox), then sign in.'
            : /invalid login|invalid credentials/i.test(e.message) ? 'Wrong email or password.'
            : `Could not ${mode === 'up' ? 'create the account' : 'sign in'}: ${e.message}`;
    } finally {
        $('#go').disabled = false;
    }
});

getSession().then(s => { if ( s ) { showSignedIn(s); } });
