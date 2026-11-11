/*******************************************************************************
 * crucible/welcome.js v1.0.0 — first-run sign-up / sign-in for the free CRUCiBLE account
 * Author: CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-11 · License: GPLv3
 * Replaces: nothing · Deactivate-safe: yes
 ******************************************************************************/
import { getSession, signIn, signUp } from '/crucible/account.js';

const $ = s => document.querySelector(s);
let mode = 'up';

function setMode(m) {
    mode = m;
    $('#t-up').classList.toggle('on', m === 'up');
    $('#t-in').classList.toggle('on', m === 'in');
    $('#go').textContent = m === 'up' ? 'Create free account' : 'Sign in';
    $('#pw').autocomplete = m === 'up' ? 'new-password' : 'current-password';
    $('#terms').hidden = m !== 'up';
    $('#msg').textContent = '';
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
            const r = await signUp(email, pw);
            if ( r.session ) { showSignedIn(r.session); return; }
            setMode('in');
            $('#email').value = email;
            msg.className = 'ok';
            msg.textContent = 'Check your email for a confirmation link, then sign in here.';
        } else {
            showSignedIn(await signIn(email, pw));
        }
    } catch (e) {
        msg.className = 'err';
        msg.textContent = /confirm/i.test(e.message) ? 'Please confirm your email first (check your inbox), then sign in.'
            : /invalid login|invalid credentials/i.test(e.message) ? 'Wrong email or password.'
            : /already registered|already exists/i.test(e.message) ? 'That email already has an account — use Sign in.'
            : `Could not ${mode === 'up' ? 'create the account' : 'sign in'}: ${e.message}`;
    } finally {
        $('#go').disabled = false;
    }
});

getSession().then(s => { if ( s ) { showSignedIn(s); } });
