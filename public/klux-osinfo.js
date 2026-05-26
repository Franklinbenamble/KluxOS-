// klux-osinfo.js — OS-LEVEL USER INFO RENDERER.
//
// "We can see they're bio that they set in OS level, also can view they're
// nationalities by flag that they set, and also they're profile pic" —
// this module is the one place that decides how every social surface in
// KluxOS (Tuning, Klux Messenger, FindSomeone, FoxEmail, Pessenger, the
// chat room user list) presents a user. If you want to change how a user
// is shown anywhere, you change it here.
//
// Surface contract: pass a "profile" plain object with the fields you
// happen to have (e.g. from /api/users-list, /api/guild/users, or the
// public_user shape on the server). Missing fields render gracefully.
//
//   profile = {
//     username, bio, avatar, flag, role,
//     guilds?: [{ id, name, color, role, token }],
//   }

(function () {
  if (window.KluxOSInfo) return;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g,
      c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  // The role tag is the single bit of visual language that says "this person
  // is a moderator / the developer". Same colours everywhere across the OS:
  //   dev → orange (#E67A1F), mod → purple (#7C3FBF).
  function roleTag(role) {
    role = (role || 'user').toLowerCase();
    if (role === 'dev') {
      return '<span class="klux-role-tag klux-role-dev" title="Developer">DEV</span>';
    }
    if (role === 'mod') {
      return '<span class="klux-role-tag klux-role-mod" title="Moderator">MOD</span>';
    }
    return '';
  }

  // Avatar selection. Mod gets the shield SVG, dev gets the pixel-fox;
  // everyone else uses their own avatar (or a default user glyph if none).
  // `context` lets the caller opt out of role-based overrides (e.g. on the
  // user's own "My account" pane we always want their actual avatar).
  function avatarUrl(profile, context) {
    if (!profile) return '/icons/user-app.svg';
    const role = (profile.role || 'user').toLowerCase();
    const respectRole = context !== 'self';
    if (respectRole && role === 'dev') return '/aero/dev-fox.svg';
    if (respectRole && role === 'mod') return '/aero/tuning-shield.svg';
    return profile.avatar || '/icons/user-app.svg';
  }

  // The user's "primary guild" = the one where they currently have the
  // highest token value. Each guild membership entry carries a token
  // (0..100); we pick the highest-token one as the badge to display.
  function primaryGuild(profile) {
    const gs = (profile && profile.guilds) || [];
    if (!gs.length) return null;
    return gs.slice().sort((a, b) =>
      (b.token || 0) - (a.token || 0))[0];
  }

  function guildBadge(profile) {
    const g = primaryGuild(profile);
    if (!g) return '';
    const color = esc(g.color || '#1F70CC');
    const rank  = esc(g.role || 'Member');
    const token = (g.token == null) ? '?' : String(g.token);
    return `<span class="klux-guild-badge" style="border-color:${color};color:${color}"
              title="Guild: ${esc(g.name)} — ${rank}, token ${token}">
              &#127754; ${esc(g.name)} &middot; <i>${rank}</i> &middot; t${token}
            </span>`;
  }

  function flag(code) {
    if (typeof kluxFlagHtml === 'function') return kluxFlagHtml(code);
    return '';
  }

  // ---- public renderers ----

  // Compact one-liner: avatar small + name + role tag + flag.
  // Used inside lists (chat user list, FindSomeone row left side, etc.).
  function renderInline(profile, context) {
    if (!profile) return '';
    return `<span class="klux-inline">
      <img class="klux-inline-avatar" src="${esc(avatarUrl(profile, context))}" alt="">
      <span class="klux-inline-name klux-name-${esc((profile.role || 'user').toLowerCase())}">${esc(profile.username || '?')}</span>
      ${roleTag(profile.role)}
      ${flag(profile.flag)}
    </span>`;
  }

  // Card: avatar bigger, name + role + flag, then bio + guild badge.
  // Used in Tuning broadcasts, FindSomeone detail pane, Pessenger profile,
  // and anywhere a fuller view of the user makes sense.
  function renderCard(profile, context) {
    if (!profile) return '';
    // Bio is server-sanitized (sanitize_broadcast_html), so we render it as
    // HTML — supports jiggle/dance/drunk spans + per-character fonts/colors.
    const bio = (profile.bio || '').slice(0, 1200);
    return `<div class="klux-card">
      <img class="klux-card-avatar" src="${esc(avatarUrl(profile, context))}" alt="">
      <div class="klux-card-body">
        <div class="klux-card-head">
          <span class="klux-card-name klux-name-${esc((profile.role || 'user').toLowerCase())}">${esc(profile.username || '?')}</span>
          ${roleTag(profile.role)}
          ${flag(profile.flag)}
        </div>
        ${bio ? `<div class="klux-card-bio klux-bio-rich">${bio}</div>` : ''}
        ${guildBadge(profile) || ''}
      </div>
    </div>`;
  }

  // Just the name + role tag + flag, no avatar. Useful in dense lists where
  // the avatar lives somewhere else (e.g. broadcast metadata strip).
  function renderName(profile) {
    if (!profile) return '';
    return `<span class="klux-name klux-name-${esc((profile.role || 'user').toLowerCase())}">${esc(profile.username || '?')}</span>`
         + roleTag(profile.role)
         + flag(profile.flag);
  }

  window.KluxOSInfo = {
    roleTag, avatarUrl, primaryGuild, guildBadge,
    renderInline, renderCard, renderName,
  };

  // =========================================================================
  // KluxProfile — clickable username → profile-card modal.
  //
  // Wired across Tuning, Klux Messenger, Pessenger, and FoxEmail. Replaces
  // the old behavior (clicking a username jumped to the bio) with a modal
  // showing the full OS-level profile + a button to open the user inside
  // the FindSomeone app for guild/friend actions.
  //
  //   KluxProfile.open('Alice');     // fetches /api/me?username=Alice
  //   KluxProfile.openFromProfile(p); // when you already have the object
  //
  // The modal lazy-creates on first use and is reused thereafter. Banned
  // users are shown as their masked name (BANNED####) with no avatar/bio,
  // matching the masking applied across Tuning and other surfaces.
  // =========================================================================
  let profileModal = null;

  function ensureProfileModal() {
    if (profileModal) return profileModal;
    profileModal = document.createElement('div');
    profileModal.id = 'klux-profile-modal';
    profileModal.style.cssText =
      'position:fixed;inset:0;z-index:99000;display:none;' +
      'align-items:center;justify-content:center;' +
      'background:rgba(8,18,40,0.55);backdrop-filter:blur(4px);' +
      '-webkit-backdrop-filter:blur(4px);';
    profileModal.innerHTML =
      '<div class="klux-profile-window" style="' +
        'width:min(440px,92vw);font-family:Tahoma,sans-serif;' +
        'background:linear-gradient(180deg,rgba(255,255,255,0.96),rgba(225,238,252,0.92));' +
        'border:1px solid rgba(255,255,255,0.7);border-radius:12px;' +
        'box-shadow:0 20px 60px rgba(0,20,60,0.55),inset 0 1px 0 rgba(255,255,255,0.8);' +
        'overflow:hidden">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;' +
          'padding:8px 14px;color:#fff;font-weight:bold;' +
          'background:linear-gradient(180deg,#1F70CC,#15539B)">' +
          '<span>&#128100; Profile</span>' +
          '<button class="klux-profile-close" type="button" style="' +
            'background:transparent;border:0;color:#fff;font-size:16px;cursor:pointer">&#10005;</button>' +
        '</div>' +
        '<div class="klux-profile-body" style="padding:14px 16px;min-height:140px;color:#1c1c1c;font-size:13px;line-height:1.5"></div>' +
        '<div class="klux-profile-foot" style="' +
          'padding:10px 14px;display:flex;gap:8px;justify-content:flex-end;' +
          'background:linear-gradient(180deg,rgba(225,238,252,0.55),rgba(200,225,245,0.55))">' +
          '<button class="btn klux-profile-find" type="button">&#128270; Open in FindSomeone</button>' +
          '<button class="btn klux-profile-msg" type="button">&#9993; Message</button>' +
          '<button class="btn klux-profile-dismiss" type="button">Close</button>' +
        '</div>' +
      '</div>';
    document.body.appendChild(profileModal);
    const close = () => { profileModal.style.display = 'none'; };
    profileModal.querySelector('.klux-profile-close').onclick = close;
    profileModal.querySelector('.klux-profile-dismiss').onclick = close;
    profileModal.addEventListener('click', (ev) => {
      if (ev.target === profileModal) close();
    });
    return profileModal;
  }

  // Try every reasonable way to open another app — we may be inside an
  // iframe so the OS shell lives at window.top, or inside the OS shell
  // itself where the open* functions are defined on this window. Falls
  // back to navigating away.
  function openAppByName(name, fallbackUrl) {
    const fns = ['openFindSomeone', 'openMessenger', 'openFoxEmail'];
    const map = {
      findsomeone: 'openFindSomeone',
      messenger:   'openMessenger',
      foxemail:    'openFoxEmail',
    };
    const fnName = map[name];
    const tries = [window, window.parent, window.top];
    for (const w of tries) {
      try {
        if (w && typeof w[fnName] === 'function') {
          w[fnName]();
          return true;
        }
      } catch (e) {}
    }
    if (fallbackUrl) {
      try { window.open(fallbackUrl, '_blank'); return true; } catch (e) {}
    }
    return false;
  }

  function paintProfile(profile) {
    const m = ensureProfileModal();
    const body = m.querySelector('.klux-profile-body');
    body.innerHTML = renderCard(profile);
    const findBtn = m.querySelector('.klux-profile-find');
    const msgBtn  = m.querySelector('.klux-profile-msg');
    findBtn.onclick = () => {
      m.style.display = 'none';
      // Hand the username off to FindSomeone via localStorage so it can
      // pre-focus the matching row.
      try { localStorage.setItem('kluxFindSomeonePending', profile.username || ''); } catch (e) {}
      openAppByName('findsomeone', '/findsomeone.html');
    };
    msgBtn.onclick = () => {
      m.style.display = 'none';
      try { localStorage.setItem('kluxComposePendingTo', profile.username || ''); } catch (e) {}
      openAppByName('messenger', '/messenger.html');
    };
    m.style.display = 'flex';
  }

  function openFromProfile(profile) {
    if (!profile || !profile.username) return;
    paintProfile(profile);
  }

  function open(username) {
    if (!username) return;
    const m = ensureProfileModal();
    m.querySelector('.klux-profile-body').innerHTML =
      '<div style="padding:24px;text-align:center;color:#3a4a64">Loading profile…</div>';
    m.style.display = 'flex';
    fetch('/api/me?username=' + encodeURIComponent(username))
      .then(r => r.json())
      .then(d => {
        if (d && d.user) paintProfile(d.user);
        else m.querySelector('.klux-profile-body').innerHTML =
          '<div style="padding:24px;text-align:center;color:#7a0d0d">User not found.</div>';
      })
      .catch(e => {
        m.querySelector('.klux-profile-body').innerHTML =
          '<div style="padding:24px;text-align:center;color:#7a0d0d">Could not load: ' + (e.message || e) + '</div>';
      });
  }

  window.KluxProfile = { open, openFromProfile };
})();
