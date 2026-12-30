/*******************************************************************************
 * crucible/yt-audio-guard.js v1.0.0 — CRUCiBLE Ad & Tracker Blocker: silence the YouTube ad-slot audio glitch
 * Purpose: when a blocked YouTube ad slot makes the player cut playback (media source swapped / reloaded,
 *          jump to the end of an ad, playback-rate jump), the audio buffer is cut mid-stream and you hear a
 *          short static/crackle. This mutes the <video> the instant BEFORE that cut and restores the user's exact
 *          prior mute state only after the video is playing again ('seeked' when a seek was involved, then
 *          'playing', then +150 ms). A 2 s safety timer always restores it, so a video is never left muted.
 *          Only `muted` is touched — the user's volume level is never read-modified-written.
 * Runs:    MAIN world, document_start, all frames, YouTube hosts only, and only while YouTube is being filtered
 *          (registered by js/scripting-manager.js, patched in tools/apply-overlay.mjs 4a2/4d2; off = not injected).
 * Author:  CRUCiBLE CAPiTAL SYSTEMS LLC (Claude Opus 5.5 for Wyatt Shaw), 2026-11-15 · License: GPLv3
 * Replaces: nothing · Related: tools/apply-overlay.mjs (adds the manifest entry), tools/test-yt-audio-guard.mjs
 * Deactivate-safe: yes (removing the manifest entry removes it; it changes no stored settings)
 ******************************************************************************/
(() => {
    'use strict';
    if ( window.__crucibleYtAudioGuard ) { return; }
    window.__crucibleYtAudioGuard = true;

    const RESTORE_DELAY_MS = 150;
    const SAFETY_MS = 2000;
    const P = HTMLMediaElement.prototype;
    const d = k => Object.getOwnPropertyDescriptor(P, k);
    const mutedD = d('muted'), srcD = d('src'), timeD = d('currentTime'), rateD = d('playbackRate');
    const getMuted = v => mutedD.get.call(v);
    const state = new WeakMap();      // video -> { prev, needSeeked, sawSeeked, rate, own, safety, t }
    const log = [];                   // small ring buffer for diagnostics (tools/test-yt-audio-guard.mjs)
    const note = (what, v) => {
        log.push([ Math.round(performance.now()), what, v ? +timeD.get.call(v).toFixed(2) : null ]);
        if ( log.length > 60 ) { log.shift(); }
    };
    Object.defineProperty(window, '__crucibleYtAudioGuardLog', { value: log });

    const setMuted = (v, x) => {
        const st = state.get(v);
        if ( st ) { st.own = true; }
        try { mutedD.set.call(v, x); } finally { if ( st ) { st.own = false; } }
    };
    const inAd = v => {
        const p = v.closest && v.closest('.html5-video-player');
        return !!(p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')));
    };
    // "Audible right now": the cut would be heard. Paused / not-yet-started videos need no guard.
    const audible = v => v instanceof HTMLVideoElement && !v.paused && v.readyState > 2 && timeD.get.call(v) > 0.2;

    function guard(v, why, opts = {}) {
        let st = state.get(v);
        if ( !st ) {
            st = { prev: getMuted(v), needSeeked: false, sawSeeked: false, rate: false, own: false, safety: 0, t: 0 };
            state.set(v, st);
            if ( !st.prev ) { setMuted(v, true); }
        }
        if ( opts.seek ) { st.needSeeked = true; st.sawSeeked = false; }
        if ( opts.rate ) { st.rate = true; }
        clearTimeout(st.t);
        clearTimeout(st.safety);
        st.safety = setTimeout(() => restore(v, 'safety'), SAFETY_MS);
        note('mute:' + why, v);
    }
    function restore(v, why) {
        const st = state.get(v);
        if ( !st ) { return; }
        clearTimeout(st.t); clearTimeout(st.safety);
        state.delete(v);
        if ( getMuted(v) !== st.prev ) { mutedD.set.call(v, st.prev); }
        note('restore:' + why, v);
    }
    function scheduleRestore(v) {
        const st = state.get(v);
        if ( !st || (st.needSeeked && !st.sawSeeked) || st.rate || v.paused ) { return; }
        clearTimeout(st.t);
        st.t = setTimeout(() => restore(v, 'playing'), RESTORE_DELAY_MS);
    }

    // Media events don't bubble, but a capturing listener on the document still sees them.
    document.addEventListener('seeked', e => { const st = state.get(e.target); if ( st ) { st.sawSeeked = true; scheduleRestore(e.target); } }, true);
    document.addEventListener('playing', e => { if ( state.has(e.target) ) { scheduleRestore(e.target); } }, true);
    document.addEventListener('ratechange', e => {
        const v = e.target, st = state.get(v);
        if ( st && st.rate && rateD.get.call(v) <= 2 ) { st.rate = false; scheduleRestore(v); }
    }, true);
    // If the user (or the player UI on the user's behalf) changes mute while we hold it, their choice wins.
    document.addEventListener('volumechange', e => {
        const v = e.target, st = state.get(v);
        if ( st && !st.own && !getMuted(v) ) { st.prev = false; restore(v, 'user'); }
    }, true);

    // ---- the cut points: mute synchronously BEFORE the original call runs ----
    Object.defineProperty(P, 'src', Object.assign({}, srcD, {
        set(x) {
            if ( audible(this) && String(x) !== srcD.get.call(this) ) { guard(this, 'src'); }
            return srcD.set.call(this, x);
        },
    }));
    const load = P.load;
    P.load = function() { if ( audible(this) ) { guard(this, 'load'); } return load.apply(this, arguments); };
    const removeAttribute = Element.prototype.removeAttribute;
    Element.prototype.removeAttribute = function(name) {
        if ( this instanceof HTMLMediaElement && String(name).toLowerCase() === 'src' && audible(this) ) { guard(this, 'rm-src'); }
        return removeAttribute.apply(this, arguments);
    };
    Object.defineProperty(P, 'currentTime', Object.assign({}, timeD, {
        set(x) {
            const from = timeD.get.call(this), to = +x, dur = this.duration;
            // A skip, not a user scrub: a jump while the ad slot is showing, or a jump to (near) the very end.
            if ( audible(this) && Math.abs(to - from) > 1 && (inAd(this) || (isFinite(dur) && to >= dur - 0.5)) ) {
                guard(this, 'seek', { seek: true });
            }
            return timeD.set.call(this, x);
        },
    }));
    Object.defineProperty(P, 'playbackRate', Object.assign({}, rateD, {
        set(x) {
            if ( audible(this) && +x > 2 ) { guard(this, 'rate', { rate: true }); }
            return rateD.set.call(this, x);
        },
    }));

    // The ad slot itself (player marks it before/while it swaps media): mute for its duration.
    const watchPlayer = p => {
        if ( p.__crucibleObs ) { return; }
        p.__crucibleObs = new MutationObserver(() => {
            const v = p.querySelector('video');
            if ( !v ) { return; }
            if ( inAd(v) ) { if ( !v.paused ) { guard(v, 'ad-class'); } }
            else if ( state.has(v) ) { scheduleRestore(v); }
        });
        p.__crucibleObs.observe(p, { attributes: true, attributeFilter: [ 'class' ] });
    };
    new MutationObserver(() => { document.querySelectorAll('.html5-video-player').forEach(watchPlayer); })
        .observe(document, { childList: true, subtree: true });
})();
