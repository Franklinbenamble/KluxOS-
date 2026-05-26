#!/usr/bin/env python3
"""Klux Chat Y2K - LAN-based chat with self-hosting (stdlib only).

Run:    python app.py
Open:   http://localhost:3000  (browser opens automatically)
"""

import ast
import base64
import hashlib
import json
import mimetypes
import os
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
import urllib.parse
import urllib.request
import webbrowser
import html as html_mod
from html.parser import HTMLParser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import atexit
import klux_tunnel

atexit.register(klux_tunnel.stop)

UI_PORT = int(os.environ.get('PORT') or 3000)
CHAT_PORT = 4000
DISCOVERY_PORT = 41848

DEV_USERNAME = 'Avrillen'
DEV_PASSWORD = '266789'

# Unique per running app instance. Used to de-dup LAN broadcasts.
DEVICE_ID = secrets.token_hex(8)

if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
    # We're running as a PyInstaller-built .exe. Read-only resources live in
    # the temp extraction dir (sys._MEIPASS); everything writable lives next to
    # the .exe itself so the user can find / back up their data.
    RESOURCE_ROOT = sys._MEIPASS
    APP_DIR = os.path.dirname(os.path.abspath(sys.executable))
else:
    RESOURCE_ROOT = os.path.dirname(os.path.abspath(__file__))
    APP_DIR = RESOURCE_ROOT

ROOT = APP_DIR
PUBLIC_DIR = os.path.join(RESOURCE_ROOT, 'public')
ACCOUNTS_FILE = os.path.join(APP_DIR, 'accounts.json')
UPLOADS_DIR = os.path.join(APP_DIR, 'uploads')
DATA_DIR = os.path.join(APP_DIR, 'data')
GLOBAL_BANS_FILE = os.path.join(DATA_DIR, 'global_bans.json')
GLOBAL_KICKS_FILE = os.path.join(DATA_DIR, 'global_kicks.json')
GLOBAL_MUTES_FILE = os.path.join(DATA_DIR, 'global_mutes.json')
GLOBAL_ROLES_FILE = os.path.join(DATA_DIR, 'global_roles.json')
GIPHY_CONFIG_FILE = os.path.join(DATA_DIR, 'giphy_config.json')
GUILDS_FILE = os.path.join(DATA_DIR, 'guilds.json')
DEFAULTS_DIR = os.path.join(ROOT, 'defaults')
SOUNDS_DIR = os.path.join(ROOT, 'sounds')
WALLPAPER_DIR = os.path.join(ROOT, 'wallpaperdefault')
ICONS_DIR = os.path.join(ROOT, 'icons')
VISITOR_FILE = os.path.join(DATA_DIR, 'visitor_count.json')
DEBUG_MAIL_FILE = os.path.join(DATA_DIR, 'debug_mail.json')
API_KEYS_FILE = os.path.join(DATA_DIR, 'api_keys.json')
BROADCASTS_FILE = os.path.join(DATA_DIR, 'broadcasts.json')
BROADCAST_QUOTA_FILE = os.path.join(DATA_DIR, 'broadcast_quota.json')
APP_LOG = []

os.makedirs(UPLOADS_DIR, exist_ok=True)
os.makedirs(DATA_DIR, exist_ok=True)
os.makedirs(DEFAULTS_DIR, exist_ok=True)
os.makedirs(SOUNDS_DIR, exist_ok=True)
os.makedirs(WALLPAPER_DIR, exist_ok=True)
os.makedirs(WALLPAPER_DIR, exist_ok=True)
os.makedirs(ICONS_DIR, exist_ok=True)

# When running as a frozen .exe, seed user-data folders by copying any
# bundled icons/defaults/sounds out of _MEIPASS so the user can drop in their
# own replacements next to the .exe.
if getattr(sys, 'frozen', False) and RESOURCE_ROOT != APP_DIR:
    import shutil as _shutil
    for _dst, _src in [
        (ICONS_DIR,    os.path.join(RESOURCE_ROOT, 'icons')),
        (DEFAULTS_DIR, os.path.join(RESOURCE_ROOT, 'defaults')),
        (SOUNDS_DIR,   os.path.join(RESOURCE_ROOT, 'sounds')),
    ]:
        if not os.path.isdir(_src):
            continue
        for _f in os.listdir(_src):
            _sp, _dp = os.path.join(_src, _f), os.path.join(_dst, _f)
            if os.path.isfile(_sp) and not os.path.exists(_dp):
                try: _shutil.copy2(_sp, _dp)
                except OSError: pass
os.makedirs(ICONS_DIR, exist_ok=True)

# ============ ROLES / RANKS ============
# Dev is highest; Mod outranks Owner (owner cannot touch mod).
RANKS = {'dev': 100, 'mod': 90, 'owner': 70, 'privileged': 30, 'user': 10}
GRANTABLE_PRIVILEGES = {'ban', 'kick'}
RESERVED_ROLE_NAMES = {'dev', 'developer', 'mod', 'moderator', 'owner', 'admin', 'administrator', 'user'}

def log(line):
    ts = time.strftime('%H:%M:%S')
    APP_LOG.append(f"[{ts}] {line}")
    if len(APP_LOG) > 200:
        del APP_LOG[:len(APP_LOG) - 200]
    print(line)

# ============ ACCOUNTS ============
accounts_lock = threading.Lock()

_accounts_cache = None   # last successfully-loaded accounts; safety net against
                          # transient disk read failures clobbering real data

def load_accounts():
    """Read accounts.json with strong protection against accidental data loss.

    Failure modes we have to defend against:
      - File locked momentarily by antivirus / cloud sync / another thread
      - Bad encoding (BOM) from a hand-edit in Notepad
      - Partial / corrupt JSON
    On *transient* OS errors we fall back to the in-memory cache so the next
    save() doesn't write an empty list (which is what was deleting people's
    second accounts after a few minutes of constant updates)."""
    global _accounts_cache
    if not os.path.exists(ACCOUNTS_FILE):
        with open(ACCOUNTS_FILE, 'w', encoding='utf-8') as f:
            json.dump({'accounts': []}, f, indent=2)
    try:
        with open(ACCOUNTS_FILE, 'r', encoding='utf-8-sig') as f:
            data = json.load(f)
        if not isinstance(data, dict) or not isinstance(data.get('accounts'), list):
            raise ValueError('accounts.json has the wrong shape')
        _accounts_cache = data    # refresh authoritative cache
        return data
    except OSError as e:
        # File locked / temporary I/O error. DO NOT back up — that would
        # destroy real data. Hand back the last good cache.
        if _accounts_cache is not None:
            log(f'[accounts] transient read error ({e}); using in-memory cache')
            return _accounts_cache
        log(f'[accounts] disk read failed and no cache yet: {e}')
        return {'accounts': []}
    except (json.JSONDecodeError, ValueError) as e:
        # Real structural corruption. Back up, but prefer the cache if we
        # have one so the user's second-account is not erased.
        backup = ACCOUNTS_FILE + '.broken-' + time.strftime('%Y%m%d-%H%M%S')
        try:
            os.rename(ACCOUNTS_FILE, backup)
            log(f'[accounts] WARNING accounts.json was corrupt ({e}); backed up to {backup}')
        except OSError:
            log(f'[accounts] WARNING accounts.json corrupt ({e}); could not rename')
        if _accounts_cache is not None:
            # Re-persist the cached good copy so save_accounts() later doesn't
            # think it has to start from {accounts: []}.
            try:
                save_accounts(_accounts_cache)
                log('[accounts] re-persisted from in-memory cache')
            except OSError: pass
            return _accounts_cache
        return {'accounts': []}

def save_accounts(data):
    global _accounts_cache
    if isinstance(data, dict):
        for a in data.get('accounts', []):
            if not a.get('last_modified'):
                a['last_modified'] = time.time()
    tmp = ACCOUNTS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2)
    os.replace(tmp, ACCOUNTS_FILE)
    _accounts_cache = data   # keep cache in sync with what's on disk

def bump_modified(acc):
    """Call before save_accounts whenever a specific account's fields change."""
    acc['last_modified'] = time.time()

# ============ DM HTML sanitizer ============
DM_ALLOWED_TAGS = {'b', 'i', 'u', 'em', 'strong', 'br', 'p', 'div', 'span', 'font',
                   'img', 'a', 'audio', 'video',
                   'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'}
DM_ALLOWED_ATTRS = {
    'span':  {'style', 'class'},
    'div':   {'style', 'class'},
    'p':     {'style', 'class'},
    'font':  {'face', 'color', 'size'},
    'img':   {'src', 'alt', 'width', 'height', 'style'},
    'a':     {'href', 'target', 'rel'},
    'audio': {'src', 'controls', 'preload'},
    'video': {'src', 'controls', 'preload', 'width', 'height', 'style'},
}
DM_SAFE_STYLE_PROPS = {'color', 'font-family', 'font-weight', 'font-style',
                       'text-decoration', 'font-size', 'max-width', 'max-height',
                       'width', 'height'}
# Same expressive set as the broadcast sanitizer — jiggle/dance/nausea are
# CSS animation classes, harmless even if mis-applied.
DM_SAFE_CLASSES = {'jiggle', 'dance', 'nausea-text', 'broadcast-bold', 'broadcast-italic'}

class _DMSanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
    def _attr_ok(self, tag, k, v):
        if k not in DM_ALLOWED_ATTRS.get(tag, set()):
            return None
        # HTMLParser passes None for boolean attrs like <video controls>.
        # Allow `controls` / `preload` to come through as bare booleans.
        if v is None and k in ('controls', 'preload'):
            return ''
        if not isinstance(v, str):
            return None
        if tag in ('img', 'a', 'audio', 'video') and k in ('src', 'href'):
            v_low = v.strip().lower()
            ok = (v_low.startswith('/uploads/') or v_low.startswith('/server-uploads/')
                  or v_low.startswith('http://') or v_low.startswith('https://')
                  or (k == 'src' and tag == 'img' and v_low.startswith('data:image/')))
            if not ok:
                return None
        if k == 'class':
            safe = [c for c in v.split() if c in DM_SAFE_CLASSES]
            if not safe:
                return None
            v = ' '.join(safe)
        elif k == 'style':
            safe = []
            for rule in v.split(';'):
                pair = rule.split(':', 1)
                if len(pair) != 2: continue
                prop = pair[0].strip().lower()
                val  = pair[1].strip()
                if prop in DM_SAFE_STYLE_PROPS and '<' not in val and '"' not in val:
                    safe.append(f'{prop}: {val}')
            if not safe:
                return None
            v = '; '.join(safe)
        v = v.replace('"', '&quot;')
        return v
    def handle_starttag(self, tag, attrs):
        if tag not in DM_ALLOWED_TAGS: return
        parts = [tag]
        for k, v in attrs:
            v2 = self._attr_ok(tag, (k or '').lower(), v)
            if v2 is None: continue
            parts.append(f'{k}="{v2}"')
        self.out.append('<' + ' '.join(parts) + '>')
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in {'img', 'br'} and tag in DM_ALLOWED_TAGS:
            self.out.append(f'</{tag}>')
    def handle_endtag(self, tag):
        if tag not in DM_ALLOWED_TAGS: return
        self.out.append(f'</{tag}>')
    def handle_data(self, data):
        self.out.append(data.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))

def sanitize_dm_html(s):
    s = (s or '')[:50000]
    p = _DMSanitizer()
    try:
        p.feed(s)
        p.close()
    except Exception:
        return ''
    return ''.join(p.out)

def hash_password(password, salt=None):
    if salt is None:
        salt = secrets.token_hex(16)
    h = hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'),
                            salt.encode('utf-8'), 120_000)
    return f"{salt}${h.hex()}"

def verify_password(password, stored):
    try:
        salt, _ = stored.split('$', 1)
    except ValueError:
        return False
    return hash_password(password, salt) == stored

def _os_ban_active(acc):
    """Return the ban dict if this account is OS-banned, else None."""
    ban = acc.get('os_ban') if acc else None
    return ban if (ban and ban.get('banned')) else None

def _os_timeout_active(acc):
    """Return the timeout dict if this account is currently timed out, else None.
    Auto-expires when `until` has passed (but the field stays on the record
    until /api/heartbeat or /api/os-mod/list sweeps it)."""
    to = acc.get('os_timeout') if acc else None
    if not to or not to.get('timed_out'):
        return None
    if to.get('until', 0) and time.time() >= to['until']:
        return None
    return to

def _banned_display_name(ban):
    """BANNED0001 ... BANNED9999"""
    n = int(ban.get('banned_id') or 1)
    n = max(1, min(9999, n))
    return f'BANNED{n:04d}'

def public_user(acc):
    ban = _os_ban_active(acc)
    to  = _os_timeout_active(acc)
    if ban:
        return {
            'username': _banned_display_name(ban),
            'bio':      ban.get('reason') or '(banned by a moderator)',
            'avatar':   '',
            'role':     'user',
            'status':   'offline',
            'flag':     '',
            'friends':         [],
            'friendRequestsIn':  [],
            'friendRequestsOut': [],
            'os_ban': {
                'by': ban.get('by'), 'by_role': ban.get('by_role'),
                'reason': ban.get('reason'), 'ts': ban.get('ts'),
            },
        }
    base = {
        'username': acc['username'],
        'bio': acc.get('bio', ''),
        'avatar': acc.get('avatar', ''),
        'role': acc.get('role', 'user'),
        'status': acc.get('status', 'online'),
        'flag': acc.get('flag', ''),                  # ISO-2; blank = Antarctica at display time
        'friends': list(acc.get('friends', [])),
        'friendRequestsIn': list(acc.get('friendRequestsIn', [])),
        'friendRequestsOut': list(acc.get('friendRequestsOut', [])),
    }
    if to:
        base['os_timeout'] = {
            'by': to.get('by'), 'by_role': to.get('by_role'),
            'reason': to.get('reason') or '', 'ts': to.get('ts'),
            'until': to.get('until'),
        }
    return base

def seed_dev_account():
    with accounts_lock:
        db = load_accounts()
        existing = next((a for a in db['accounts']
                         if a['username'].lower() == DEV_USERNAME.lower()), None)
        if existing:
            if existing.get('role') != 'dev':
                existing['role'] = 'dev'
                bump_modified(existing)
                save_accounts(db)
                log(f"[seed] upgraded '{DEV_USERNAME}' to role=dev")
            return
        acc = {
            'username': DEV_USERNAME,
            'password': hash_password(DEV_PASSWORD),
            'bio': 'Developer of Klux Chat Y2K',
            'avatar': '',
            'role': 'dev',
            'status': 'online',
            'createdAt': time.strftime('%Y-%m-%dT%H:%M:%S'),
            'last_modified': time.time(),
        }
        db['accounts'].append(acc)
        save_accounts(db)
        log(f"[seed] created developer account '{DEV_USERNAME}'")

def dev_auth(data):
    """Accept either an active session token (preferred) or the raw password.
    Lets the dev console keep working after a page refresh, where the
    password isn't in memory anymore but the token is in localStorage."""
    if not isinstance(data, dict):
        return False
    username = data.get('username', '')
    if not username or username.lower() != DEV_USERNAME.lower():
        return False
    # 1) Token path
    token = data.get('token', '')
    if token:
        with active_logins_lock:
            cur = active_logins.get(username.lower())
            if cur and cur.get('token') == token:
                return True
    # 2) Password path (legacy / fallback)
    password = data.get('password', '')
    if password:
        with accounts_lock:
            db = load_accounts()
            acc = next((a for a in db['accounts']
                        if a['username'].lower() == username.lower()), None)
        return bool(acc and verify_password(password, acc['password']))
    return False

# ============ GLOBAL MODERATION (LAN-wide, persistent) ============
global_lock = threading.Lock()
seen_mod_ids = set()

def _load(path, default):
    if not os.path.exists(path):
        return dict(default)
    try:
        # utf-8-sig strips a leading BOM if a Windows tool wrote the file.
        with open(path, 'r', encoding='utf-8-sig') as f:
            return json.load(f)
    except Exception:
        return dict(default)

def _save(path, data):
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(data, f, indent=2)

def _ensure_global_files():
    for p, d in [(GLOBAL_BANS_FILE, {'bans': {}}),
                 (GLOBAL_KICKS_FILE, {'kicks': {}}),
                 (GLOBAL_MUTES_FILE, {'mutes': {}}),
                 (GLOBAL_ROLES_FILE, {'roles': {}, 'assignments': {}})]:
        if not os.path.exists(p):
            _save(p, d)
_ensure_global_files()

def load_global_bans():
    return _load(GLOBAL_BANS_FILE, {'bans': {}})

def load_global_kicks():
    data = _load(GLOBAL_KICKS_FILE, {'kicks': {}})
    now = time.time()
    expired = [u for u, v in data.get('kicks', {}).items()
               if v.get('until_ts', 0) < now]
    if expired:
        for u in expired:
            del data['kicks'][u]
        _save(GLOBAL_KICKS_FILE, data)
    return data

def load_global_mutes():
    data = _load(GLOBAL_MUTES_FILE, {'mutes': {}})
    now = time.time()
    expired = [u for u, v in data.get('mutes', {}).items()
               if v.get('until_ts', 0) < now]
    if expired:
        for u in expired:
            del data['mutes'][u]
        _save(GLOBAL_MUTES_FILE, data)
    return data

def load_global_roles():
    return _load(GLOBAL_ROLES_FILE, {'roles': {}, 'assignments': {}})

def save_global_roles(data):
    _save(GLOBAL_ROLES_FILE, data)

# ===== Pessenger guilds =====
_guilds_lock = threading.Lock()

def load_guilds():
    return _load(GUILDS_FILE, {'guilds': []})

def save_guilds(data):
    _save(GUILDS_FILE, data)

def _auth_user(username, token):
    """Token-based authentication via the active_logins table."""
    if not username or not token:
        return False
    with active_logins_lock:
        cur = active_logins.get(username.lower())
        return bool(cur and cur.get('token') == token)

def _find_guild(db, gid):
    return next((g for g in db['guilds'] if g.get('id') == gid), None)

def _is_guild_member(g, username):
    if not g or not username:
        return False
    return any(m['username'].lower() == username.lower() for m in g.get('members', []))

def _guild_member(g, username):
    return next((m for m in g.get('members', []) if m['username'].lower() == username.lower()), None)

def _user_can_manage_guild(g, username):
    """Returns true if the user is the creator OR has Leader role / max token."""
    if not g or not username:
        return False
    if g.get('creator', '').lower() == username.lower():
        return True
    m = _guild_member(g, username)
    if not m:
        return False
    return m.get('token', 0) >= 100 or m.get('role', '').lower() == 'leader'

def broadcast_guild_sync(guild):
    ev = {
        'type': 'klux-guild', 'id': secrets.token_hex(12),
        'action': 'sync', 'guild': guild, 'ts': time.time(),
    }
    seen_mod_ids.add(ev['id'])
    _udp_broadcast(ev)

def broadcast_guild_delete(guild_id, by):
    ev = {
        'type': 'klux-guild', 'id': secrets.token_hex(12),
        'action': 'delete', 'guild_id': guild_id, 'by': by, 'ts': time.time(),
    }
    seen_mod_ids.add(ev['id'])
    _udp_broadcast(ev)

def handle_incoming_guild(info):
    rid = info.get('id', '')
    if rid:
        if rid in seen_mod_ids:
            return
        seen_mod_ids.add(rid)
    action = info.get('action')
    with _guilds_lock:
        db = load_guilds()
        if action == 'sync':
            g = info.get('guild')
            if not g or not g.get('id'):
                return
            incoming_ts = float(g.get('last_modified', 0) or 0)
            idx = next((i for i, gg in enumerate(db['guilds']) if gg['id'] == g['id']), None)
            if idx is not None:
                if incoming_ts > float(db['guilds'][idx].get('last_modified', 0) or 0):
                    db['guilds'][idx] = g
            else:
                db['guilds'].append(g)
            save_guilds(db)
        elif action == 'delete':
            gid = info.get('guild_id')
            db['guilds'] = [g for g in db['guilds'] if g['id'] != gid]
            save_guilds(db)

def load_giphy_key():
    if not os.path.exists(GIPHY_CONFIG_FILE):
        return ''
    try:
        with open(GIPHY_CONFIG_FILE, 'r', encoding='utf-8-sig') as f:
            return (json.load(f) or {}).get('api_key', '')
    except Exception:
        return ''

def save_giphy_key(key):
    with open(GIPHY_CONFIG_FILE, 'w', encoding='utf-8') as f:
        json.dump({'api_key': key, 'set_at': time.time()}, f)

# ============ Visitor counter (G1) ============
_visitor_lock = threading.Lock()

def _load_visitor_count():
    if not os.path.exists(VISITOR_FILE):
        return 0
    try:
        with open(VISITOR_FILE, 'r', encoding='utf-8-sig') as f:
            data = json.load(f)
            return int(data.get('count', 0))
    except Exception:
        return 0

def _save_visitor_count(n):
    tmp = VISITOR_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump({'count': int(n), 'updated': time.time()}, f)
    os.replace(tmp, VISITOR_FILE)

def _bump_visitor_count():
    with _visitor_lock:
        n = _load_visitor_count() + 1
        _save_visitor_count(n)
        return n

# ---- Debug mail (FoxShell → LobsterJuhanelius_review) ----
_debug_mail_lock = threading.Lock()
def _load_debug_mail():
    try:
        with open(DEBUG_MAIL_FILE, 'r', encoding='utf-8-sig') as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {'messages': []}
    except Exception:
        return {'messages': []}

def _save_debug_mail(db):
    tmp = DEBUG_MAIL_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False, indent=2)
    os.replace(tmp, DEBUG_MAIL_FILE)

# ---- Dev-set API keys (Open-Meteo, Giphy, GitHub) ----
_api_keys_lock = threading.Lock()
def _load_api_keys():
    try:
        with open(API_KEYS_FILE, 'r', encoding='utf-8-sig') as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}

def _save_api_keys(db):
    tmp = API_KEYS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False, indent=2)
    os.replace(tmp, API_KEYS_FILE)

# ---- Tuning (broadcast system) ----
_broadcast_lock = threading.Lock()
BROADCAST_KINDS = ('user', 'dev', 'server', 'cooked', 'transfer')
BROADCAST_KEEP = 200   # newest 200 retained in memory + file

def _load_broadcasts():
    try:
        with open(BROADCASTS_FILE, 'r', encoding='utf-8-sig') as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {'messages': []}
    except Exception:
        return {'messages': []}

def _save_broadcasts(db):
    tmp = BROADCASTS_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False)
    os.replace(tmp, BROADCASTS_FILE)

def _load_broadcast_quota():
    try:
        with open(BROADCAST_QUOTA_FILE, 'r', encoding='utf-8-sig') as f:
            data = json.load(f)
            return data if isinstance(data, dict) else {}
    except Exception:
        return {}

def _save_broadcast_quota(db):
    tmp = BROADCAST_QUOTA_FILE + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f:
        json.dump(db, f, ensure_ascii=False)
    os.replace(tmp, BROADCAST_QUOTA_FILE)

def _today_key():
    # UTC day window so all LAN peers agree
    return time.strftime('%Y-%m-%d', time.gmtime())

def _record_broadcast(entry):
    """Insert a broadcast record at the head and persist. Also send it
    out over the LAN UDP so peers that re-poll /api/tuning/list see it
    even if they were offline a moment ago.
    Returns the persisted entry (with id + ts filled in)."""
    entry.setdefault('id', secrets.token_hex(6))
    entry.setdefault('ts', time.time())
    entry.setdefault('kind', 'server')
    if entry['kind'] not in BROADCAST_KINDS:
        entry['kind'] = 'server'
    with _broadcast_lock:
        db = _load_broadcasts()
        msgs = db.setdefault('messages', [])
        # de-dupe by id (LAN echo) -- last writer wins on field merge
        msgs = [m for m in msgs if m.get('id') != entry['id']]
        msgs.insert(0, entry)
        db['messages'] = msgs[:BROADCAST_KEEP]
        _save_broadcasts(db)
    _udp_broadcast({
        'type': 'klux-broadcast',
        'msg':  entry,
        'from_device': DEVICE_ID,
    })
    return entry

def _handle_incoming_broadcast(info):
    msg = info.get('msg') or {}
    if not msg.get('id') or msg.get('kind') not in BROADCAST_KINDS:
        return
    if info.get('from_device') == DEVICE_ID:
        return
    with _broadcast_lock:
        db = _load_broadcasts()
        msgs = db.setdefault('messages', [])
        if any(m.get('id') == msg['id'] for m in msgs):
            return  # already have it
        msgs.insert(0, msg)
        db['messages'] = msgs[:BROADCAST_KEEP]
        _save_broadcasts(db)

# Allow the rest of the system to drop in a server broadcast cheaply.
def emit_system_broadcast(kind, text_or_html, **extras):
    entry = {'kind': kind, 'from': 'system', 'html': text_or_html}
    entry.update(extras)
    return _record_broadcast(entry)

# ---- Broadcast HTML sanitizer (richer than DM sanitizer) ----
# We keep this in tight lockstep with what tuning.js can emit:
#   - rich text spans with font-family, color, font-weight, font-style,
#     text-decoration, font-size
#   - <span class="jiggle"> for animated text
#   - inline media (img / audio / video) pointing at /uploads/...
BR_ALLOWED_TAGS = {'b', 'i', 'u', 'em', 'strong', 'br', 'p', 'div', 'span', 'font',
                   'img', 'a', 'audio', 'video',
                   'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote'}
BR_ALLOWED_ATTRS = {
    'span':  {'style', 'class'},
    'div':   {'style', 'class'},
    'p':     {'style', 'class'},
    'font':  {'face', 'color', 'size'},
    'img':   {'src', 'alt', 'width', 'height', 'style'},
    'a':     {'href', 'target', 'rel'},
    'audio': {'src', 'controls', 'preload'},
    'video': {'src', 'controls', 'preload', 'width', 'height', 'style'},
}
BR_SAFE_STYLE_PROPS = {'color', 'background-color', 'font-family', 'font-weight',
                       'font-style', 'text-decoration', 'font-size',
                       'max-width', 'max-height', 'width', 'height'}
BR_SAFE_CLASSES = {'jiggle', 'dance', 'nausea-text', 'broadcast-bold', 'broadcast-italic'}

class _BroadcastSanitizer(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.out = []
    def _attr_ok(self, tag, k, v):
        if k not in BR_ALLOWED_ATTRS.get(tag, set()):
            return None
        if v is None and k in ('controls', 'preload'):
            return ''
        if not isinstance(v, str):
            return None
        if tag in ('img', 'a', 'audio', 'video') and k in ('src', 'href'):
            v_low = v.strip().lower()
            ok = (v_low.startswith('/uploads/') or v_low.startswith('/server-uploads/')
                  or v_low.startswith('http://') or v_low.startswith('https://')
                  or (k == 'src' and tag == 'img' and v_low.startswith('data:image/')))
            if not ok:
                return None
        if k == 'class':
            safe = [c for c in v.split() if c in BR_SAFE_CLASSES]
            if not safe:
                return None
            v = ' '.join(safe)
        elif k == 'style':
            safe = []
            for rule in v.split(';'):
                pair = rule.split(':', 1)
                if len(pair) != 2:
                    continue
                prop = pair[0].strip().lower()
                val  = pair[1].strip()
                if prop in BR_SAFE_STYLE_PROPS and '<' not in val and '"' not in val:
                    safe.append(f'{prop}: {val}')
            if not safe:
                return None
            v = '; '.join(safe)
        v = v.replace('"', '&quot;')
        return v
    def handle_starttag(self, tag, attrs):
        if tag not in BR_ALLOWED_TAGS:
            return
        parts = [tag]
        for k, v in attrs:
            v2 = self._attr_ok(tag, (k or '').lower(), v)
            if v2 is None:
                continue
            parts.append(f'{k}="{v2}"')
        self.out.append('<' + ' '.join(parts) + '>')
    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs)
        if tag not in {'img', 'br'} and tag in BR_ALLOWED_TAGS:
            self.out.append(f'</{tag}>')
    def handle_endtag(self, tag):
        if tag not in BR_ALLOWED_TAGS:
            return
        self.out.append(f'</{tag}>')
    def handle_data(self, data):
        self.out.append(data.replace('&', '&amp;').replace('<', '&lt;').replace('>', '&gt;'))

def sanitize_broadcast_html(s):
    s = (s or '')[:20000]
    p = _BroadcastSanitizer()
    try:
        p.feed(s)
        p.close()
    except Exception:
        return ''
    return ''.join(p.out)

def broadcast_giphy_key(key):
    _udp_broadcast({
        'type': 'klux-giphy',
        'id': secrets.token_hex(12),
        'api_key': key,
        'ts': time.time(),
    })

def handle_incoming_giphy(info):
    rid = info.get('id', '')
    if rid and rid in seen_mod_ids:
        return
    if rid:
        seen_mod_ids.add(rid)
    key = info.get('api_key', '')
    if key:
        save_giphy_key(key)
        log(f'[giphy] received API key from LAN peer (…{key[-4:]})')

def broadcast_giphy_request():
    """Ask peers to share the Giphy key with us. Sent on startup if we don't
    already have one stored, so new devices get the key without waiting for the
    dev to manually re-broadcast."""
    _udp_broadcast({
        'type': 'klux-giphy-request',
        'requester': DEVICE_ID,
        'ts': time.time(),
    })

def handle_incoming_giphy_request(info):
    if info.get('requester') == DEVICE_ID:
        return
    key = load_giphy_key()
    if key:
        # Re-broadcast so the new device picks it up
        broadcast_giphy_key(key)

def is_globally_banned(username):
    return username.lower() in load_global_bans().get('bans', {})

def global_kick_remaining(username):
    info = load_global_kicks().get('kicks', {}).get(username.lower())
    if not info:
        return 0
    return max(0, int(info['until_ts'] - time.time()))

def global_mute_remaining(username):
    info = load_global_mutes().get('mutes', {}).get(username.lower())
    if not info:
        return 0
    return max(0, int(info['until_ts'] - time.time()))

def apply_global_action(action, target, by, until_ts=None):
    """Persist a global moderation action to disk."""
    t = target.lower()
    with global_lock:
        if action == 'ban':
            data = load_global_bans()
            data['bans'][t] = {'by': by, 'ts': time.time()}
            _save(GLOBAL_BANS_FILE, data)
        elif action == 'unban':
            data = load_global_bans()
            data['bans'].pop(t, None)
            _save(GLOBAL_BANS_FILE, data)
        elif action == 'kick':
            data = load_global_kicks()
            data['kicks'][t] = {'by': by, 'until_ts': until_ts}
            _save(GLOBAL_KICKS_FILE, data)
        elif action == 'unkick':
            data = load_global_kicks()
            data['kicks'].pop(t, None)
            _save(GLOBAL_KICKS_FILE, data)
        elif action == 'mute':
            data = load_global_mutes()
            data['mutes'][t] = {'by': by, 'until_ts': until_ts}
            _save(GLOBAL_MUTES_FILE, data)
        elif action == 'unmute':
            data = load_global_mutes()
            data['mutes'].pop(t, None)
            _save(GLOBAL_MUTES_FILE, data)

def broadcast_moderation(action, target, by, until_ts=None):
    """Persist locally and broadcast on the LAN so peers store it too."""
    ev = {
        'type': 'klux-mod',
        'id': secrets.token_hex(12),
        'action': action,
        'target': target,
        'by': by,
        'ts': time.time(),
    }
    if until_ts is not None:
        ev['until_ts'] = until_ts
    seen_mod_ids.add(ev['id'])
    apply_global_action(action, target, by, until_ts)
    _udp_broadcast(ev)

def broadcast_role_event(action, payload):
    """LAN-broadcast a global custom-role change."""
    ev = {
        'type': 'klux-role',
        'id': secrets.token_hex(12),
        'action': action,
        'ts': time.time(),
        **payload,
    }
    seen_mod_ids.add(ev['id'])
    _udp_broadcast(ev)

def _udp_broadcast(ev):
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        sock.sendto(json.dumps(ev).encode('utf-8'),
                    ('255.255.255.255', DISCOVERY_PORT))
    except OSError as e:
        log(f'[broadcast] {e}')
    finally:
        try:
            sock.close()
        except OSError:
            pass

def handle_incoming_moderation(info):
    mod_id = info.get('id', '')
    if not mod_id or mod_id in seen_mod_ids:
        return
    seen_mod_ids.add(mod_id)
    if len(seen_mod_ids) > 2000:
        for x in list(seen_mod_ids)[:1500]:
            seen_mod_ids.discard(x)
    action = info.get('action')
    target = info.get('target')
    by = info.get('by', 'unknown')
    until_ts = info.get('until_ts')
    if action and target:
        apply_global_action(action, target, by, until_ts)
        if host_state['server']:
            if action in ('ban', 'kick'):
                disconnect_user(target, f"{target} {'banned' if action == 'ban' else 'kicked'} globally by {by}")
            elif action == 'mute':
                host_emit({'type': 'system', 'text': f"{target} muted globally by {by}"})

def handle_incoming_role_event(info):
    rid = info.get('id', '')
    if not rid or rid in seen_mod_ids:
        return
    seen_mod_ids.add(rid)
    action = info.get('action')
    with global_lock:
        data = load_global_roles()
        if action == 'role-create':
            name = info.get('name')
            privs = info.get('privileges') or []
            if name:
                data['roles'][name] = {'privileges': list(privs)}
        elif action == 'role-delete':
            name = info.get('name')
            if name:
                data['roles'].pop(name, None)
                for u in list(data['assignments'].keys()):
                    if name in data['assignments'][u]:
                        data['assignments'][u] = [r for r in data['assignments'][u] if r != name]
                        if not data['assignments'][u]:
                            del data['assignments'][u]
        elif action == 'role-assign':
            name = info.get('name')
            user = (info.get('user') or '').lower()
            if name and user:
                lst = data['assignments'].get(user, [])
                if name not in lst:
                    lst.append(name)
                data['assignments'][user] = lst
        elif action == 'role-unassign':
            name = info.get('name')
            user = (info.get('user') or '').lower()
            if name and user and user in data['assignments']:
                data['assignments'][user] = [r for r in data['assignments'][user] if r != name]
                if not data['assignments'][user]:
                    del data['assignments'][user]
        save_global_roles(data)
    if host_state['server']:
        host_emit({'type': 'userlist', 'users': host_get_users()})

# ============ SINGLE-LOGIN ENFORCEMENT ============
# Local: who is currently signed in via this device's launcher (one process can have multiple browser tabs).
active_logins = {}              # username_lower -> {token, last_seen, device_id}
active_logins_lock = threading.Lock()
# LAN: usernames seen active on *other* devices (heard via UDP).
lan_active_logins = {}          # username_lower -> {device_id, ts}
lan_active_logins_lock = threading.Lock()
LOGIN_HEARTBEAT_TIMEOUT = 30    # local: seconds without heartbeat → expire
LAN_LOGIN_TIMEOUT = 30          # LAN: seconds without re-announce → expire
                                # (announcer fires every 5s; tolerate ~6 dropped UDP packets)

def is_username_active_elsewhere(username, my_token=None):
    """If username is already logged in (locally with different token, or on another LAN device), return (scope, who)."""
    u = username.lower()
    now = time.time()
    with active_logins_lock:
        local = active_logins.get(u)
        if local and (now - local['last_seen']) < LOGIN_HEARTBEAT_TIMEOUT:
            if my_token is None or local['token'] != my_token:
                return ('local', local.get('device_id', '?'))
    with lan_active_logins_lock:
        lan = lan_active_logins.get(u)
        if lan and (now - lan['ts']) < LAN_LOGIN_TIMEOUT:
            if lan['device_id'] != DEVICE_ID:
                return ('lan', lan['device_id'])
    return None

def broadcast_login_status(username, action):
    """Tell the LAN that <username> is now logged-in / logged-out on this device."""
    _udp_broadcast({
        'type': 'klux-login',
        'action': action,                 # 'login' | 'heartbeat' | 'logout'
        'username': username,
        'device_id': DEVICE_ID,
        'ts': time.time(),
    })

def handle_incoming_login(info):
    action = info.get('action')
    username = (info.get('username') or '').lower()
    device_id = info.get('device_id')
    if not username or not device_id or device_id == DEVICE_ID:
        return
    with lan_active_logins_lock:
        if action == 'logout':
            cur = lan_active_logins.get(username)
            if cur and cur['device_id'] == device_id:
                del lan_active_logins[username]
        else:
            lan_active_logins[username] = {'device_id': device_id, 'ts': time.time()}

def login_announcer(stop_event):
    """Every 5s, re-announce locally active logins so peers don't expire them."""
    while not stop_event.is_set():
        time.sleep(5)
        now = time.time()
        names = []
        with active_logins_lock:
            for u, info in active_logins.items():
                if (now - info['last_seen']) < LOGIN_HEARTBEAT_TIMEOUT:
                    names.append(info.get('username_display', u))
        for u in names:
            broadcast_login_status(u, 'heartbeat')

def login_pruner(stop_event):
    """Expire stale local + LAN login entries."""
    while not stop_event.is_set():
        time.sleep(5)
        now = time.time()
        with active_logins_lock:
            for u in list(active_logins.keys()):
                if (now - active_logins[u]['last_seen']) > LOGIN_HEARTBEAT_TIMEOUT:
                    del active_logins[u]
        with lan_active_logins_lock:
            for u in list(lan_active_logins.keys()):
                if (now - lan_active_logins[u]['ts']) > LAN_LOGIN_TIMEOUT:
                    del lan_active_logins[u]

# ============ ACCOUNT SYNC (LAN-wide) ============
def broadcast_account_sync(acc):
    """Broadcast a new/updated account to the LAN so other devices' accounts.json gets it too."""
    payload = {
        'username': acc['username'],
        'password': acc.get('password', ''),
        'bio': acc.get('bio', ''),
        'avatar': acc.get('avatar', ''),
        'role': acc.get('role', 'user'),
        'status': acc.get('status', 'online'),
        'createdAt': acc.get('createdAt', ''),
        'friends': list(acc.get('friends', [])),
        'friendRequestsIn': list(acc.get('friendRequestsIn', [])),
        'friendRequestsOut': list(acc.get('friendRequestsOut', [])),
        'inbox': list(acc.get('inbox', [])),
        'sent': list(acc.get('sent', [])),
        'guildInvitesIn': list(acc.get('guildInvitesIn', [])),
        'guildJoinRequestsIn': list(acc.get('guildJoinRequestsIn', [])),
        'flag': acc.get('flag', ''),
        'last_modified': float(acc.get('last_modified', 0) or time.time()),
    }
    _udp_broadcast({
        'type': 'klux-account',
        'id': secrets.token_hex(12),
        'account': payload,
        'from_device': DEVICE_ID,
        'ts': time.time(),
    })

def broadcast_account_request():
    """Ask peers to broadcast their accounts. Sent on startup."""
    _udp_broadcast({
        'type': 'klux-account-request',
        'requester': DEVICE_ID,
        'ts': time.time(),
    })

def handle_incoming_account(info):
    rid = info.get('id', '')
    if rid:
        if rid in seen_mod_ids:
            return
        seen_mod_ids.add(rid)
    acc = info.get('account') or {}
    if not acc.get('username') or not acc.get('password'):
        return
    with accounts_lock:
        db = load_accounts()
        existing = next((a for a in db['accounts']
                         if a['username'].lower() == acc['username'].lower()), None)
        if existing:
            # Only adopt fields from the peer if their copy is genuinely newer.
            # Otherwise we'd silently revert local edits whenever a peer
            # rebroadcasts (e.g. on its startup-time account-request handler).
            incoming_ts = float(acc.get('last_modified', 0) or 0)
            local_ts    = float(existing.get('last_modified', 0) or 0)
            if incoming_ts <= local_ts:
                return  # local is the same age or newer — ignore the broadcast
            if not existing.get('password'):
                existing['password'] = acc['password']
            existing['bio']    = acc.get('bio', existing.get('bio', ''))
            if acc.get('avatar'):
                existing['avatar'] = acc['avatar']
            existing['role']   = acc.get('role', existing.get('role', 'user'))
            existing['status'] = acc.get('status', existing.get('status', 'online'))
            if 'friends' in acc:
                existing['friends'] = list(acc['friends'])
            if 'friendRequestsIn' in acc:
                existing['friendRequestsIn'] = list(acc['friendRequestsIn'])
            if 'friendRequestsOut' in acc:
                existing['friendRequestsOut'] = list(acc['friendRequestsOut'])
            if 'inbox' in acc:
                existing['inbox'] = list(acc['inbox'])
            if 'sent' in acc:
                existing['sent'] = list(acc['sent'])
            if 'guildInvitesIn' in acc:
                existing['guildInvitesIn'] = list(acc['guildInvitesIn'])
            if 'guildJoinRequestsIn' in acc:
                existing['guildJoinRequestsIn'] = list(acc['guildJoinRequestsIn'])
            if 'flag' in acc:
                existing['flag'] = acc['flag']
            existing['last_modified'] = incoming_ts
        else:
            db['accounts'].append({
                'username': acc['username'],
                'password': acc['password'],
                'bio': acc.get('bio', ''),
                'avatar': acc.get('avatar', ''),
                'role': acc.get('role', 'user'),
                'status': acc.get('status', 'online'),
                'createdAt': acc.get('createdAt', time.strftime('%Y-%m-%dT%H:%M:%S')),
                'friends': list(acc.get('friends', [])),
                'friendRequestsIn': list(acc.get('friendRequestsIn', [])),
                'friendRequestsOut': list(acc.get('friendRequestsOut', [])),
                'last_modified': float(acc.get('last_modified', 0) or time.time()),
            })
        save_accounts(db)

def handle_incoming_account_request(info):
    requester = info.get('requester')
    if not requester or requester == DEVICE_ID:
        return
    with accounts_lock:
        db = load_accounts()
        accs = list(db['accounts'])
    for acc in accs:
        broadcast_account_sync(acc)

# ============ LAN DISCOVERY ============
discovered = {}
discovered_lock = threading.Lock()

def discovery_listener():
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    try:
        sock.bind(('', DISCOVERY_PORT))
    except OSError as e:
        log(f'[discovery] bind failed: {e}')
        return
    while True:
        try:
            data, addr = sock.recvfrom(2048)
        except OSError:
            continue
        try:
            info = json.loads(data.decode('utf-8'))
        except Exception:
            continue
        t = info.get('type')
        if t == 'klux-role':
            handle_incoming_role_event(info)
            continue
        if t == 'klux-login':
            handle_incoming_login(info)
            continue
        if t == 'klux-account':
            handle_incoming_account(info)
            continue
        if t == 'klux-account-request':
            handle_incoming_account_request(info)
            continue
        if t == 'klux-giphy':
            handle_incoming_giphy(info)
            continue
        if t == 'klux-guild':
            handle_incoming_guild(info)
            continue
        if t == 'klux-giphy-request':
            handle_incoming_giphy_request(info)
            continue
        if t == 'klux-broadcast':
            _handle_incoming_broadcast(info)
            continue
        if t == 'klux-broadcast-delete':
            if info.get('from_device') == DEVICE_ID:
                continue
            mid = info.get('id')
            if not mid:
                continue
            with _broadcast_lock:
                _db = _load_broadcasts()
                _db['messages'] = [m for m in _db.get('messages', []) if m.get('id') != mid]
                _save_broadcasts(_db)
            continue
        if t == 'klux-broadcast-vote':
            if info.get('from_device') == DEVICE_ID:
                continue
            _vmsg = info.get('msg') or {}
            _mid = _vmsg.get('id')
            if not _mid:
                continue
            with _broadcast_lock:
                _db = _load_broadcasts()
                for _m in _db.get('messages', []):
                    if _m.get('id') == _mid:
                        # Adopt the latest vote snapshot wholesale — last writer wins.
                        _m['votes'] = dict(_vmsg.get('votes') or {})
                        _m['up']    = _vmsg.get('up', 0)
                        _m['down']  = _vmsg.get('down', 0)
                        _m['score'] = _vmsg.get('score', 0)
                        break
                _save_broadcasts(_db)
            continue
        if t == 'klux-chat-announce' and info.get('port'):
            key = f"{addr[0]}:{info['port']}"
            with discovered_lock:
                discovered[key] = {
                    'name': info.get('name', 'Unnamed'),
                    'host': info.get('host', 'unknown'),
                    'ip': addr[0],
                    'port': int(info['port']),
                    'users': info.get('users', 0),
                    'ts': time.time(),
                }
        elif t == 'klux-mod':
            handle_incoming_moderation(info)

def discovery_pruner():
    while True:
        time.sleep(3)
        cutoff = time.time() - 8
        with discovered_lock:
            for k in [k for k, v in discovered.items() if v['ts'] < cutoff]:
                del discovered[k]

# ============ HOST STATE ============
host_state = {
    'server': None,
    'announce_stop': None,
    'info': None,
    'owner': None,           # the username of the host
    'events': [],
    'sessions': {},
    'lock': threading.Lock(),
    'event_cond': threading.Condition(),
    'next_seq': 1,
    'bans': {},              # room-level bans:  username_lower -> {by, ts}
    'kicks': {},             # room-level kicks: username_lower -> {by, until_ts}
    'mutes': {},             # room-level mutes: username_lower -> {by, until_ts}
    'mods': set(),           # GLOBAL authentic mods (dev-assigned). Persists if we save; for now session-only.
    'privileges': {},        # username_lower -> set('ban','kick')  (room-level direct grants)
    'room_roles': {},        # role_name -> {'privileges': [list]}  (owner-created custom roles, room-only)
    'role_assignments': {},  # username_lower -> [role names]       (room role assignments)
    'bots': {},              # bot_id -> bot config dict (see bot endpoint)
    'theme': {},             # {bg_image, brightness, opacity, accent} — set by owner/dev/mod
    'dev_invisible': True,   # When True, dev join/leave/actions emit no system messages
    'afk': set(),            # lower-cased usernames currently marked AFK
    'enable_hierarchy': False,  # owner-toggled in Host dialog; default OFF.
                                # When False, clients hide the Hierarchy tab and
                                # do not render role/privilege tags in buddy list.
}
AFK_TIMEOUT_SEC = 15 * 60     # idle threshold before user is auto-marked AFK

def host_emit(event):
    with host_state['event_cond']:
        ev = dict(event)
        ev['seq'] = host_state['next_seq']
        host_state['next_seq'] += 1
        ev['ts'] = ev.get('ts', int(time.time() * 1000))
        host_state['events'].append(ev)
        if len(host_state['events']) > 500:
            host_state['events'] = host_state['events'][-500:]
        host_state['event_cond'].notify_all()

def is_dev_invisible(username):
    """Should events triggered by/about this user be suppressed entirely?
    Yes when the user is the developer and the room has dev_invisible toggled on."""
    if not username:
        return False
    return (host_state.get('dev_invisible', True)
            and username.lower() == DEV_USERNAME.lower())

def emit_room_event(kind, username, fallback_text):
    """Centralized join/leave/afk emitter — colors by role + respects dev invisibility."""
    if is_dev_invisible(username):
        return
    role = effective_role(username)
    host_emit({
        'type': 'system',
        'kind': kind,                # 'join' | 'leave' | 'afk' | 'back' | 'plain'
        'role': role,                # 'dev' (will already be suppressed) | 'mod' | 'owner' | 'privileged' | 'user'
        'username': username,
        'text': fallback_text,       # rendered if client doesn't understand kind
    })

def emit_action_text(actor, text, kind='plain'):
    """Mod-action system message that respects dev invisibility."""
    if is_dev_invisible(actor):
        return
    host_emit({'type': 'system', 'kind': kind, 'text': text})

def effective_role(username):
    """Resolve role with dev > mod > owner > privileged > user."""
    if not username:
        return 'user'
    u = username.lower()
    if u == DEV_USERNAME.lower():
        return 'dev'
    if u in host_state['mods']:
        return 'mod'
    owner = host_state.get('owner') or ''
    if owner and u == owner.lower():
        return 'owner'
    if has_any_privileges(username):
        return 'privileged'
    return 'user'

def has_any_privileges(username):
    u = username.lower()
    if host_state['privileges'].get(u):
        return True
    if host_state['role_assignments'].get(u):
        return True
    gr = load_global_roles()
    if u in gr.get('assignments', {}):
        return True
    return False

def user_privileges(username):
    """Union of all privileges available to user from grants + room roles + global roles."""
    u = username.lower()
    out = set()
    for p in host_state['privileges'].get(u, set()):
        out.add(p)
    for rname in host_state['role_assignments'].get(u, []):
        for p in host_state['room_roles'].get(rname, {}).get('privileges', []):
            out.add(p)
    gr = load_global_roles()
    for rname in gr.get('assignments', {}).get(u, []):
        for p in gr.get('roles', {}).get(rname, {}).get('privileges', []):
            out.add(p)
    return out

def custom_role_tags(username):
    """Custom role names attached to user, room + global combined."""
    u = username.lower()
    tags = []
    for r in host_state['role_assignments'].get(u, []):
        tags.append(r)
    gr = load_global_roles()
    for r in gr.get('assignments', {}).get(u, []):
        if r not in tags:
            tags.append(r)
    return tags

def rank(role):
    return RANKS.get(role, 0)

def can_target(actor_role, target_role):
    """True if actor can act on target. Owner is always immune."""
    if target_role == 'owner':
        return False
    return rank(actor_role) > rank(target_role)

def is_room_banned(username):
    return username.lower() in host_state['bans']

def room_kick_remaining(username):
    info = host_state['kicks'].get(username.lower())
    if not info:
        return 0
    rem = info['until_ts'] - time.time()
    if rem <= 0:
        del host_state['kicks'][username.lower()]
        return 0
    return int(rem)

def room_mute_remaining(username):
    info = host_state['mutes'].get(username.lower())
    if not info:
        return 0
    rem = info['until_ts'] - time.time()
    if rem <= 0:
        del host_state['mutes'][username.lower()]
        return 0
    return int(rem)

def banned_reason(username):
    """Returns (reason, is_global) if banned/kicked, else None."""
    if is_globally_banned(username):
        return ('You are globally banned from Klux Chat', True)
    if is_room_banned(username):
        return ('You are banned from this room', False)
    gk = global_kick_remaining(username)
    if gk:
        return (f'You are globally kicked for {gk}s more', True)
    rk = room_kick_remaining(username)
    if rk:
        return (f'You are kicked from this room for {rk}s more', False)
    return None

def _flag_for(username):
    """Look up the user's flag from accounts.json (LAN-synced)."""
    try:
        with accounts_lock:
            db = load_accounts()
            acc = next((a for a in db['accounts']
                        if a['username'].lower() == username.lower()), None)
        return (acc or {}).get('flag', '') if acc else ''
    except Exception:
        return ''

def host_get_users():
    with host_state['lock']:
        out = []
        owner_lower = (host_state.get('owner') or '').lower()
        for s in host_state['sessions'].values():
            uname = s['user']
            out.append({
                'username': uname,
                'bio': s.get('bio', ''),
                'avatar': s.get('avatar', ''),
                'role': effective_role(uname),
                'is_owner': bool(owner_lower) and uname.lower() == owner_lower,
                'status': s.get('status', 'online'),
                'flag': _flag_for(uname),
                'privileges': sorted(list(user_privileges(uname))),
                'customRoles': custom_role_tags(uname),
            })
        return out

def host_hierarchy():
    """Return ordered hierarchy buckets for the Hierarchy tab."""
    buckets = {'dev': [], 'mod': [], 'owner': [], 'privileged': [], 'user': []}
    owner_lower = (host_state.get('owner') or '').lower()
    with host_state['lock']:
        seen = set()
        for s in host_state['sessions'].values():
            uname = s['user']
            key = uname.lower()
            if key in seen:
                continue
            seen.add(key)
            r = effective_role(uname)
            buckets[r].append({
                'username': uname,
                'bio': s.get('bio', ''),
                'avatar': s.get('avatar', ''),
                'role': r,
                'is_owner': bool(owner_lower) and key == owner_lower,
                'status': s.get('status', 'online'),
                'privileges': sorted(list(user_privileges(uname))),
                'customRoles': custom_role_tags(uname),
            })
    return buckets

def disconnect_user(username, system_msg, actor=None):
    with host_state['lock']:
        to_remove = [sid for sid, s in host_state['sessions'].items()
                     if s['user'].lower() == username.lower()]
        for sid in to_remove:
            del host_state['sessions'][sid]
    if to_remove:
        host_emit({'type': 'force-disconnect', 'username': username})
        if not (actor and is_dev_invisible(actor)):
            host_emit({'type': 'system', 'kind': 'plain', 'text': system_msg})
        host_emit({'type': 'userlist', 'users': host_get_users()})
        transfer_ownership_if_needed(username)

def pick_next_owner(exclude_lower=None):
    """Highest-ranked user currently in the room — used to inherit ownership.
    Priority: dev > mod > privileged-with-most-privs > regular user."""
    rank_order = {'dev': 100, 'mod': 90, 'privileged': 30, 'user': 10}
    with host_state['lock']:
        cands = []
        for s in host_state['sessions'].values():
            uname = s['user']
            if exclude_lower and uname.lower() == exclude_lower:
                continue
            r = effective_role(uname)
            if r == 'owner':
                # the leaving owner; skip (we're transferring AWAY from them)
                continue
            priv_count = len(user_privileges(uname)) if r == 'privileged' else 0
            cands.append((rank_order.get(r, 0), priv_count, uname))
    if not cands:
        return None
    cands.sort(reverse=True, key=lambda c: (c[0], c[1]))
    return cands[0][2]

def transfer_ownership_if_needed(removed_username=None):
    """If the user who just left was the current owner and no other session of
    theirs remains, hand ownership to the next-highest user in the room."""
    if not host_state.get('owner'):
        return
    owner_lower = host_state['owner'].lower()
    if removed_username and removed_username.lower() != owner_lower:
        return
    with host_state['lock']:
        still_here = any(s['user'].lower() == owner_lower
                         for s in host_state['sessions'].values())
    if still_here:
        return
    new_owner = pick_next_owner(exclude_lower=owner_lower)
    old_owner = host_state['owner']
    if new_owner is None:
        host_state['owner'] = None
        host_emit({'type': 'system',
                   'text': f'{old_owner} left — no one is owner of this room right now.'})
        host_emit({'type': 'userlist', 'users': host_get_users()})
        return
    host_state['owner'] = new_owner
    host_emit({'type': 'system',
               'text': f'👑 {old_owner} left — {new_owner} is the new OWNER of this room.'})
    host_emit({'type': 'userlist', 'users': host_get_users()})

def host_session_pruner(stop_event):
    while not stop_event.is_set():
        time.sleep(5)
        now = time.time()
        gone = []
        afk_now = []
        afk_back = []
        with host_state['lock']:
            for sid, s in list(host_state['sessions'].items()):
                # Session timeout
                if now - s['last_seen'] > 30:
                    gone.append(s['user'])
                    del host_state['sessions'][sid]
                    continue
                # AFK detection: 15min since last typing/message
                last_active = s.get('last_active', s['last_seen'])
                uname = s['user']
                u_lower = uname.lower()
                if now - last_active > AFK_TIMEOUT_SEC:
                    if u_lower not in host_state['afk']:
                        host_state['afk'].add(u_lower)
                        afk_now.append(uname)
                else:
                    if u_lower in host_state['afk']:
                        host_state['afk'].discard(u_lower)
                        afk_back.append(uname)
        for u in afk_now:
            emit_room_event('afk', u, f"{u} is now AFK")
        for u in afk_back:
            emit_room_event('back', u, f"{u} is back")
        for u in gone:
            emit_room_event('leave', u, f"{u} timed out")
        if gone:
            host_emit({'type': 'userlist', 'users': host_get_users()})
            for u in gone:
                transfer_ownership_if_needed(u)

def host_announcer(stop_event, info):
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
    except OSError:
        pass
    while not stop_event.is_set():
        with host_state['lock']:
            users = len(host_state['sessions'])
        msg = json.dumps({
            'type': 'klux-chat-announce',
            'name': info['name'],
            'host': info['host'],
            'port': info['port'],
            'guild_id': info.get('guild_id'),
            'users': users,
        }).encode('utf-8')
        try:
            sock.sendto(msg, ('255.255.255.255', DISCOVERY_PORT))
        except OSError:
            pass
        stop_event.wait(2)
    try:
        sock.close()
    except OSError:
        pass

def start_chat_server(name, owner_username, port=None, guild_id=None, enable_hierarchy=False):
    if host_state['server'] is not None:
        raise RuntimeError('Already hosting')
    stop_event = threading.Event()
    port = port or CHAT_PORT
    info = {'name': name, 'host': owner_username, 'port': port, 'ip': primary_ip(),
            'guild_id': guild_id, 'enable_hierarchy': bool(enable_hierarchy)}
    host_state['info'] = info
    host_state['guild_id'] = guild_id
    host_state['enable_hierarchy'] = bool(enable_hierarchy)
    host_state['announce_stop'] = stop_event
    host_state['owner'] = owner_username
    host_state['events'] = []
    host_state['sessions'] = {}
    host_state['next_seq'] = 1
    host_state['bans'] = {}
    host_state['kicks'] = {}
    host_state['mutes'] = {}
    host_state['mods'] = set()
    host_state['privileges'] = {}
    host_state['room_roles'] = {}
    host_state['role_assignments'] = {}
    host_state['bots'] = {}
    host_state['theme'] = {}
    host_state['dev_invisible'] = True   # default: dev is silent on every action
    host_state['afk'] = set()
    server = ThreadingHTTPServer(('', port), ChatHandler)
    host_state['server'] = server
    host_state['active_port'] = port
    threading.Thread(target=server.serve_forever, daemon=True).start()
    threading.Thread(target=host_announcer, args=(stop_event, info), daemon=True).start()
    threading.Thread(target=host_session_pruner, args=(stop_event,), daemon=True).start()
    log(f"[chat-server] hosting '{name}' on :{port} (owner={owner_username})")

def stop_chat_server():
    stopped_port = host_state.get('active_port')
    if host_state['announce_stop']:
        host_state['announce_stop'].set()
    if host_state['server']:
        try:
            host_state['server'].shutdown()
            host_state['server'].server_close()
        except Exception:
            pass
    with host_state['event_cond']:
        host_state['event_cond'].notify_all()
    host_state['server'] = None
    host_state['announce_stop'] = None
    host_state['info'] = None
    host_state['owner'] = None
    host_state['events'] = []
    host_state['sessions'] = {}
    host_state['privileges'] = {}
    host_state['room_roles'] = {}
    host_state['role_assignments'] = {}
    host_state['bots'] = {}
    host_state['active_port'] = None
    # Our LAN announcer just stopped, but `discovered` still holds the entry
    # it broadcast moments ago (the pruner only sweeps every ~3s, cutoff 8s).
    # Purge any rows that were ours so the messenger server list / My Guilds
    # tab can't offer an "Enter" button into a server we just killed.
    if stopped_port:
        with discovered_lock:
            for k in [k for k, v in discovered.items() if v.get('port') == stopped_port]:
                del discovered[k]

def all_ips():
    ips = []
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(('8.8.8.8', 53))
        ip = s.getsockname()[0]
        s.close()
        if not ip.startswith('127.'):
            ips.append(ip)
    except OSError:
        pass
    try:
        for inf in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ip = inf[4][0]
            if ip not in ips and not ip.startswith('127.'):
                ips.append(ip)
    except OSError:
        pass
    return ips

def primary_ip():
    ips = all_ips()
    return ips[0] if ips else '127.0.0.1'

# ============ HTTP UTILS ============
def read_json_body(handler, max_bytes=8 * 1024 * 1024):
    try:
        length = int(handler.headers.get('Content-Length', '0'))
    except ValueError:
        return None
    if length > max_bytes:
        return None
    body = handler.rfile.read(length).decode('utf-8', errors='replace') if length else ''
    if not body:
        return {}
    try:
        return json.loads(body)
    except Exception:
        return None

def send_json(handler, status, obj):
    body = json.dumps(obj).encode('utf-8')
    handler.send_response(status)
    handler.send_header('Content-Type', 'application/json; charset=utf-8')
    handler.send_header('Content-Length', str(len(body)))
    handler.send_header('Access-Control-Allow-Origin', '*')
    handler.send_header('Access-Control-Allow-Headers', 'Content-Type')
    handler.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
    handler.send_header('Cache-Control', 'no-store')
    handler.end_headers()
    try:
        handler.wfile.write(body)
    except (BrokenPipeError, ConnectionResetError):
        pass

def send_static(handler, path):
    if not os.path.isfile(path):
        handler.send_error(404, 'Not found')
        return
    ctype, _ = mimetypes.guess_type(path)
    ctype = ctype or 'application/octet-stream'
    size = os.path.getsize(path)
    handler.send_response(200)
    handler.send_header('Content-Type', ctype)
    handler.send_header('Content-Length', str(size))
    handler.send_header('Access-Control-Allow-Origin', '*')
    handler.send_header('Cache-Control', 'no-store')
    handler.end_headers()
    try:
        with open(path, 'rb') as f:
            while True:
                chunk = f.read(64 * 1024)
                if not chunk:
                    break
                handler.wfile.write(chunk)
    except (BrokenPipeError, ConnectionResetError):
        return

def safe_path(base, rel):
    rel = rel.lstrip('/').replace('\\', '/')
    full = os.path.normpath(os.path.join(base, rel))
    if not full.startswith(os.path.normpath(base)):
        return None
    return full

# ============ LAUNCHER HANDLER ============
class LauncherHandler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[ui] {fmt % args}\n")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        path = url.path
        if path in ('/', '/index.html'):
            return send_static(self, os.path.join(PUBLIC_DIR, 'index.html'))
        if path == '/api/servers':
            with discovered_lock:
                servers = sorted(list(discovered.values()), key=lambda s: s['name'])
            return send_json(self, 200, {'servers': servers})
        if path == '/api/host-status':
            return send_json(self, 200, {
                'hosting': host_state['server'] is not None,
                'info': host_state['info'],
                'users': len(host_state['sessions']),
            })
        if path == '/api/myinfo':
            return send_json(self, 200, {'ips': all_ips(), 'hostname': socket.gethostname()})

        # --- Giphy: status + proxy (uses LAN-shared key set by the dev) ---
        # --- /api/me : public profile + friends/requests for a username
        if path == '/api/me':
            params = urllib.parse.parse_qs(url.query)
            username = (params.get('username', [''])[0] or '').strip()
            if not username:
                return send_json(self, 400, {'error': 'username query param required'})
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts']
                            if a['username'].lower() == username.lower()), None)
            if not acc:
                return send_json(self, 404, {'error': 'unknown user'})
            return send_json(self, 200, {'user': public_user(acc)})

        if path == '/api/giphy/has-key':
            return send_json(self, 200, {'has_key': bool(load_giphy_key())})
        if path == '/api/giphy/search' or path == '/api/giphy/trending':
            key = load_giphy_key()
            if not key:
                return send_json(self, 503, {'error': 'No Giphy API key configured yet. The dev needs to run `giphy-key <key>` in the dev console.'})
            params = urllib.parse.parse_qs(url.query)
            q = (params.get('q', [''])[0]).strip()
            limit = params.get('limit', ['24'])[0]
            rating = params.get('rating', ['pg-13'])[0]
            if path == '/api/giphy/search':
                target = (f'https://api.giphy.com/v1/gifs/search?api_key={urllib.parse.quote(key)}'
                          f'&q={urllib.parse.quote(q)}&limit={urllib.parse.quote(limit)}&rating={urllib.parse.quote(rating)}')
            else:
                target = (f'https://api.giphy.com/v1/gifs/trending?api_key={urllib.parse.quote(key)}'
                          f'&limit={urllib.parse.quote(limit)}&rating={urllib.parse.quote(rating)}')
            try:
                req = urllib.request.Request(target, headers={'Accept': 'application/json'})
                with urllib.request.urlopen(req, timeout=15) as r:
                    body = r.read()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Access-Control-Allow-Origin', '*')
                self.send_header('Cache-Control', 'no-store')
                self.end_headers()
                try:
                    self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError):
                    pass
                return
            except Exception as e:
                return send_json(self, 502, {'error': f'Giphy proxy error: {e}'})

        # --- Default avatar: optional user-supplied image in defaults/ ---
        if path == '/api/defaults':
            avatar_url = None
            try:
                for fn in sorted(os.listdir(DEFAULTS_DIR)):
                    low = fn.lower()
                    if low.startswith('avatar.') and low.rsplit('.', 1)[-1] in ('png','jpg','jpeg','gif','webp','svg'):
                        avatar_url = '/defaults/' + fn
                        break
            except OSError:
                pass
            return send_json(self, 200, {'avatar': avatar_url})
        if path.startswith('/defaults/'):
            sp = safe_path(DEFAULTS_DIR, path[len('/defaults/'):])
            if sp and os.path.isfile(sp):
                return send_static(self, sp)
            return self.send_error(404)

        # --- Sound pack: drop wav/mp3/ogg/m4a into sounds/, expose via /api/sounds
        if path == '/api/sounds':
            mapping = {}
            keys = ('message', 'nudge', 'login', 'logout', 'mention', 'incoming-call', 'send')
            exts = ('mp3', 'wav', 'ogg', 'm4a', 'webm')
            try:
                files = {f.lower(): f for f in os.listdir(SOUNDS_DIR)}
            except OSError:
                files = {}
            for k in keys:
                for ext in exts:
                    name = f'{k}.{ext}'
                    if name in files:
                        mapping[k] = '/sounds/' + files[name]
                        break
            return send_json(self, 200, {'sounds': mapping})
        if path.startswith('/sounds/'):
            sp = safe_path(SOUNDS_DIR, path[len('/sounds/'):])
            # (handler continues below — wallpapers added next)
            pass
        # /api/wallpapers — list default wallpapers from wallpaperdefault/
        if path == '/api/wallpapers':
            items = []
            try:
                for fn in sorted(os.listdir(WALLPAPER_DIR)):
                    low = fn.lower()
                    if low.endswith(('.png', '.jpg', '.jpeg', '.gif', '.webp')):
                        items.append({'name': fn, 'url': '/wallpaperdefault/' + fn})
            except OSError:
                pass
            return send_json(self, 200, {'wallpapers': items})
        if path.startswith('/wallpaperdefault/'):
            sp = safe_path(WALLPAPER_DIR, path[len('/wallpaperdefault/'):])
            if sp and os.path.isfile(sp):
                return send_static(self, sp)
            return self.send_error(404)
        if False:
            sp = safe_path(SOUNDS_DIR, path[len('/sounds/'):])
            if sp and os.path.isfile(sp):
                return send_static(self, sp)
            return self.send_error(404)

        # --- Icons: optional user-supplied / built-in toolbar sprites ---
        if path == '/api/icons':
            icons = {}
            keys = ('paint-brush', 'shield', 'friends', 'envelope', 'plus', 'logo')
            exts = ('png', 'svg', 'gif', 'webp', 'jpg', 'jpeg')
            try:
                files = {f.lower(): f for f in os.listdir(ICONS_DIR)}
            except OSError:
                files = {}
            for k in keys:
                for ext in exts:
                    name = f'{k}.{ext}'
                    if name in files:
                        icons[k] = '/icons/' + files[name]
                        break
            return send_json(self, 200, {'icons': icons})
        if path.startswith('/icons/'):
            sp = safe_path(ICONS_DIR, path[len('/icons/'):])
            if sp and os.path.isfile(sp):
                return send_static(self, sp)
            return self.send_error(404)

        # --- Visitor counter (G1) ---
        if path == '/api/visitor-count':
            return send_json(self, 200, {'count': _load_visitor_count()})

        if path.startswith('/uploads/'):
            sp = safe_path(UPLOADS_DIR, path[len('/uploads/'):])
            if sp:
                return send_static(self, sp)
            return self.send_error(404)
        sp = safe_path(PUBLIC_DIR, path[1:])
        if sp and os.path.isfile(sp):
            return send_static(self, sp)
        self.send_error(404)

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        path = url.path

        if path == '/api/signup':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = (data.get('username') or '').strip()
            password = data.get('password') or ''
            bio = (data.get('bio') or '')[:240]
            if not username or not password:
                return send_json(self, 400, {'error': 'Username and password required'})
            if not (2 <= len(username) <= 24):
                return send_json(self, 400, {'error': 'Username must be 2-24 chars'})
            if username.lower() == DEV_USERNAME.lower():
                return send_json(self, 409, {'error': 'That username is reserved'})
            with accounts_lock:
                db = load_accounts()
                if any(a['username'].lower() == username.lower() for a in db['accounts']):
                    return send_json(self, 409, {'error': 'Username already taken'})
                acc = {
                    'username': username,
                    'password': hash_password(password),
                    'bio': bio,
                    'avatar': '',
                    'role': 'user',
                    'status': 'online',
                    'createdAt': time.strftime('%Y-%m-%dT%H:%M:%S'),
                    'last_modified': time.time(),
                }
                db['accounts'].append(acc)
                save_accounts(db)
            broadcast_account_sync(acc)
            return send_json(self, 200, {'ok': True, 'user': public_user(acc)})

        if path == '/api/login':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = (data.get('username') or '').strip()
            password = data.get('password') or ''
            force = bool(data.get('force'))
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts']
                            if a['username'].lower() == username.lower()), None)
                if not acc:
                    return send_json(self, 401, {'error': 'No such account'})
                if not verify_password(password, acc['password']):
                    return send_json(self, 401, {'error': 'Wrong password'})
            # OS-level ban / timeout — refuse the session, return enough info
            # for the client to render its warning modal.
            ban = _os_ban_active(acc)
            if ban:
                return send_json(self, 403, {
                    'error': f"You are banned from KluxOS by {ban.get('by_role','mod')} {ban.get('by','')}.",
                    'os_ban': {
                        'by': ban.get('by'), 'by_role': ban.get('by_role'),
                        'reason': ban.get('reason'), 'ts': ban.get('ts'),
                        'banned_id': ban.get('banned_id'),
                        'display_name': _banned_display_name(ban),
                    },
                })
            to = _os_timeout_active(acc)
            if to:
                return send_json(self, 403, {
                    'error': f"You are timed-out by {to.get('by_role','mod')} {to.get('by','')}.",
                    'os_timeout': {
                        'by': to.get('by'), 'by_role': to.get('by_role'),
                        'reason': to.get('reason') or '', 'ts': to.get('ts'),
                        'until': to.get('until'),
                    },
                })
            # Single-login enforcement
            existing = is_username_active_elsewhere(username)
            if existing and not force:
                scope, who = existing
                where = 'this device (another tab)' if scope == 'local' else 'another device on the LAN'
                return send_json(self, 423, {
                    'error': f'This account is already signed in on {where}. Use "Take Over" to force the other session out.',
                    'locked': True, 'scope': scope, 'device': who,
                })
            # Issue a session token, register active login, broadcast on LAN
            token = secrets.token_hex(16)
            with active_logins_lock:
                active_logins[username.lower()] = {
                    'token': token,
                    'last_seen': time.time(),
                    'device_id': DEVICE_ID,
                    'username_display': acc['username'],
                }
            broadcast_login_status(acc['username'], 'login')
            # Tuning: announce dev/mod online state to the LAN broadcast feed
            if acc.get('role') in ('dev', 'mod'):
                role_label = 'Developer' if acc['role'] == 'dev' else 'Moderator'
                emit_system_broadcast('server',
                    f"<b>{acc['username']}</b> ({role_label}) just logged in.",
                    subject=acc['username'], event='login')
            return send_json(self, 200, {'ok': True, 'user': public_user(acc), 'token': token})

        if path == '/api/upload':
            # Authenticated launcher-side file upload. Used by:
            #   - Messenger compose DM (image, gif)
            #   - FoxEmail compose (image, gif, audio, video)
            # Saved into uploads/ and served back at /uploads/<file>.
            data = read_json_body(self, max_bytes=160 * 1024 * 1024)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request (max 120MB)'})
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            with active_logins_lock:
                cur = active_logins.get(me.lower())
                if not cur or cur.get('token') != token:
                    return send_json(self, 401, {'error': 'session expired'})
            kind = (data.get('kind') or 'image').lower()
            payload = data.get('data', '')
            if kind not in ('image', 'gif', 'audio', 'video'):
                return send_json(self, 400, {'error': 'kind must be image|gif|audio|video'})
            if not isinstance(payload, str) or not payload.startswith('data:'):
                return send_json(self, 400, {'error': 'data must be a data URL'})
            try:
                header, b64 = payload.split(',', 1)
                raw = base64.b64decode(b64)
            except Exception:
                return send_json(self, 400, {'error': 'invalid data URL'})
            cap = {'image': 10_000_000, 'gif': 30_000_000,
                   'audio': 15_000_000, 'video': 100_000_000}[kind]
            if len(raw) > cap:
                return send_json(self, 400, {'error': f'too large (max {cap//1024} KB)'})
            ext = '.bin'
            if 'image/png' in header: ext = '.png'
            elif 'image/jpeg' in header: ext = '.jpg'
            elif 'image/gif' in header: ext = '.gif'
            elif 'image/webp' in header: ext = '.webp'
            elif 'audio/webm' in header: ext = '.webm'
            elif 'audio/mp4' in header or 'audio/m4a' in header: ext = '.m4a'
            elif 'audio/ogg' in header: ext = '.ogg'
            elif 'audio/mpeg' in header or 'audio/mp3' in header: ext = '.mp3'
            elif 'audio/wav' in header: ext = '.wav'
            elif 'video/webm' in header: ext = '.webm'
            elif 'video/mp4' in header: ext = '.mp4'
            elif 'video/ogg' in header: ext = '.ogv'
            elif 'video/quicktime' in header: ext = '.mov'
            filename = f"{int(time.time()*1000)}-{secrets.token_hex(3)}{ext}"
            with open(os.path.join(UPLOADS_DIR, filename), 'wb') as f:
                f.write(raw)
            return send_json(self, 200, {'ok': True, 'url': '/uploads/' + filename, 'size': len(raw)})

        # --- DM / Inbox ---
        if path in ('/api/dm/send', '/api/dm/list', '/api/dm/read', '/api/dm/delete'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            with active_logins_lock:
                cur = active_logins.get(me.lower())
                if not cur or cur.get('token') != token:
                    return send_json(self, 401, {'error': 'session expired'})

            if path == '/api/dm/list':
                with accounts_lock:
                    db = load_accounts()
                    acc = next((a for a in db['accounts']
                                if a['username'].lower() == me.lower()), None)
                    if not acc:
                        return send_json(self, 404, {'error': 'unknown user'})
                    inbox = list(acc.get('inbox', []))
                    sent = list(acc.get('sent', []))
                return send_json(self, 200, {'inbox': inbox, 'sent': sent})

            if path == '/api/dm/send':
                to = (data.get('to') or '').strip()
                if not to or to.lower() == me.lower():
                    return send_json(self, 400, {'error': 'recipient required (not yourself)'})
                subject = (data.get('subject') or '').strip()[:200]
                body_html = sanitize_dm_html(data.get('body_html') or '')
                with accounts_lock:
                    db = load_accounts()
                    acc_from = next((a for a in db['accounts']
                                     if a['username'].lower() == me.lower()), None)
                    acc_to   = next((a for a in db['accounts']
                                     if a['username'].lower() == to.lower()), None)
                    if not acc_from:
                        return send_json(self, 404, {'error': 'unknown sender'})
                    if not acc_to:
                        return send_json(self, 404, {'error': f'no such user: {to}'})
                    for a in (acc_from, acc_to):
                        a.setdefault('inbox', [])
                        a.setdefault('sent', [])
                    msg_id = secrets.token_hex(12)
                    msg = {
                        'id': msg_id,
                        'from': acc_from['username'],
                        'to': acc_to['username'],
                        'subject': subject,
                        'body_html': body_html,
                        'ts': time.time(),
                        'read': False,
                    }
                    acc_to['inbox'].insert(0, msg)
                    acc_to['inbox'] = acc_to['inbox'][:200]
                    sent_msg = dict(msg); sent_msg['read'] = True
                    acc_from['sent'].insert(0, sent_msg)
                    acc_from['sent'] = acc_from['sent'][:200]
                    bump_modified(acc_from); bump_modified(acc_to)
                    save_accounts(db)
                broadcast_account_sync(acc_from)
                broadcast_account_sync(acc_to)
                return send_json(self, 200, {'ok': True, 'id': msg_id})

            if path == '/api/dm/read':
                msg_id = (data.get('id') or '').strip()
                with accounts_lock:
                    db = load_accounts()
                    acc = next((a for a in db['accounts']
                                if a['username'].lower() == me.lower()), None)
                    if not acc: return send_json(self, 404, {'error': 'unknown user'})
                    for m in acc.get('inbox', []):
                        if m.get('id') == msg_id:
                            m['read'] = True
                            break
                    bump_modified(acc)
                    save_accounts(db)
                broadcast_account_sync(acc)
                return send_json(self, 200, {'ok': True})

            if path == '/api/dm/delete':
                msg_id = (data.get('id') or '').strip()
                folder = (data.get('folder') or 'inbox').strip()
                if folder not in ('inbox', 'sent'):
                    return send_json(self, 400, {'error': 'folder must be inbox or sent'})
                with accounts_lock:
                    db = load_accounts()
                    acc = next((a for a in db['accounts']
                                if a['username'].lower() == me.lower()), None)
                    if not acc: return send_json(self, 404, {'error': 'unknown user'})
                    acc[folder] = [m for m in acc.get(folder, []) if m.get('id') != msg_id]
                    bump_modified(acc)
                    save_accounts(db)
                broadcast_account_sync(acc)
                return send_json(self, 200, {'ok': True})

        # FindSomeone / unified user directory — every account with flags for
        # online (active heartbeat), friend status, shared guilds.
        # Unified inbox feed for FoxEmail / launcher envelope: returns DMs +
        # incoming friend requests + incoming guild invites in one shot.
        if path == '/api/notifications':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'session expired'})
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts']
                            if a['username'].lower() == me.lower()), None)
            if not acc:
                return send_json(self, 404, {'error': 'unknown user'})
            inbox = list(acc.get('inbox', []))
            unread_dm = sum(1 for m in inbox if not m.get('read'))
            friend_reqs  = list(acc.get('friendRequestsIn', []))
            guild_invs   = list(acc.get('guildInvitesIn', []))
            join_reqs    = list(acc.get('guildJoinRequestsIn', []))
            return send_json(self, 200, {
                'inbox': inbox,
                'sent':  list(acc.get('sent', [])),
                'friend_requests': friend_reqs,
                'guild_invites':   guild_invs,
                'guild_join_requests': join_reqs,
                'counts': {
                    'unread_dm':       unread_dm,
                    'friend_requests': len(friend_reqs),
                    'guild_invites':   len(guild_invs),
                    'guild_join_requests': len(join_reqs),
                    'total':           unread_dm + len(friend_reqs) + len(guild_invs) + len(join_reqs),
                },
            })

        if path == '/api/users-list':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'session expired'})
            with active_logins_lock:
                online_set = {u for u, info in active_logins.items()
                              if (time.time() - info.get('last_seen', 0)) < LOGIN_HEARTBEAT_TIMEOUT}
            with lan_active_logins_lock:
                online_set |= {u for u, info in lan_active_logins.items()
                               if (time.time() - info.get('ts', 0)) < LAN_LOGIN_TIMEOUT}
            with accounts_lock:
                db = load_accounts()
                me_acc = next((a for a in db['accounts'] if a['username'].lower() == me.lower()), None)
                accounts = list(db['accounts'])
            with _guilds_lock:
                gdb = load_guilds()
                guilds = list(gdb.get('guilds', []))
            my_friends     = set(n.lower() for n in (me_acc or {}).get('friends', []))
            my_req_in_keys = {(r.get('from') or '').lower() for r in (me_acc or {}).get('friendRequestsIn', [])}
            my_req_out_set = set(n.lower() for n in (me_acc or {}).get('friendRequestsOut', []))
            my_guild_ids   = {g['id'] for g in guilds if any(m['username'].lower() == me.lower() for m in g.get('members', []))}
            out = []
            for acc in accounts:
                uname = acc['username']
                uname_l = uname.lower()
                ban = _os_ban_active(acc)
                to  = _os_timeout_active(acc)
                # collect guild memberships for this user
                their_guilds = []
                their_shared = []
                for g in guilds:
                    m = next((x for x in g.get('members', []) if x['username'].lower() == uname_l), None)
                    if not m:
                        continue
                    entry = {'id': g['id'], 'name': g.get('name', ''),
                             'color': g.get('color', '#1F70CC'),
                             'role': m.get('role', 'Member'),
                             'token': m.get('token', 0)}
                    their_guilds.append(entry)
                    if g['id'] in my_guild_ids:
                        their_shared.append(entry)
                if ban:
                    out.append({
                        'username': _banned_display_name(ban),
                        'bio':    ban.get('reason') or '(banned by a moderator)',
                        'avatar': '',
                        'flag':   '',
                        'role':   'user',
                        'is_online': False,
                        'is_friend': False,
                        'has_pending_from_them': False,
                        'has_pending_to_them':   False,
                        'guilds': [], 'shared_guilds': [],
                        'os_ban': {
                            'by': ban.get('by'), 'by_role': ban.get('by_role'),
                            'reason': ban.get('reason'),
                        },
                    })
                    continue
                entry_out = {
                    'username': uname,
                    'bio':    acc.get('bio', ''),
                    'avatar': acc.get('avatar', ''),
                    'flag':   acc.get('flag', ''),
                    'role':   acc.get('role', 'user'),
                    'is_online':  uname_l in online_set,
                    'is_friend':  uname_l in my_friends,
                    'has_pending_from_them': uname_l in my_req_in_keys,
                    'has_pending_to_them':   uname_l in my_req_out_set,
                    'guilds': their_guilds,
                    'shared_guilds': their_shared,
                }
                if to:
                    entry_out['os_timeout'] = {
                        'by': to.get('by'), 'by_role': to.get('by_role'),
                        'until': to.get('until'),
                    }
                out.append(entry_out)
            # Sort: online first, then friends, then alphabetical
            out.sort(key=lambda u: (not u['is_online'], not u['is_friend'], u['username'].lower()))
            return send_json(self, 200, {'users': out})

        if path == '/api/heartbeat':
            data = read_json_body(self) or {}
            username = (data.get('username') or '').strip()
            token = data.get('token') or ''
            if not username or not token:
                return send_json(self, 400, {'error': 'username and token required'})
            u = username.lower()
            with active_logins_lock:
                cur = active_logins.get(u)
                if not cur or cur['token'] != token:
                    return send_json(self, 401, {'error': 'session expired or replaced'})
                cur['last_seen'] = time.time()
                display_name = cur.get('username_display', username)
            # Re-announce presence to the LAN every heartbeat, not only every 5s
            # via login_announcer. This makes FindSomeone presence converge fast
            # after a client comes back online on another device.
            broadcast_login_status(display_name, 'heartbeat')
            # Return the *current* on-disk profile so the client can refresh its
            # localStorage cache (this is how bio/avatar edits made in a chat room
            # become visible after quitting and reopening the app).
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts']
                            if a['username'].lower() == username.lower()), None)
            if acc:
                # If a mod/dev banned or timed-out this user while they were
                # signed in, evict the active session and tell the client to
                # render its warning modal.
                ban = _os_ban_active(acc)
                to  = _os_timeout_active(acc)
                if ban or to:
                    with active_logins_lock:
                        if active_logins.get(u, {}).get('token') == token:
                            del active_logins[u]
                    broadcast_login_status(username, 'logout')
                    payload = {'error': 'session ended', 'evicted': True}
                    if ban:
                        payload['os_ban'] = {
                            'by': ban.get('by'), 'by_role': ban.get('by_role'),
                            'reason': ban.get('reason'), 'ts': ban.get('ts'),
                            'banned_id': ban.get('banned_id'),
                            'display_name': _banned_display_name(ban),
                        }
                    if to:
                        payload['os_timeout'] = {
                            'by': to.get('by'), 'by_role': to.get('by_role'),
                            'reason': to.get('reason') or '', 'ts': to.get('ts'),
                            'until': to.get('until'),
                        }
                    return send_json(self, 403, payload)
                unread = sum(1 for m in acc.get('inbox', []) if not m.get('read'))
                return send_json(self, 200, {
                    'ok': True,
                    'user': public_user(acc),
                    'unread_dm': unread,
                })
            return send_json(self, 200, {'ok': True})

        if path == '/api/logout':
            data = read_json_body(self) or {}
            username = (data.get('username') or '').strip()
            token = data.get('token') or ''
            u = username.lower()
            user_role = 'user'
            with accounts_lock:
                db = load_accounts()
                acc_q = next((a for a in db['accounts']
                              if a['username'].lower() == u), None)
                if acc_q:
                    user_role = acc_q.get('role', 'user')
            with active_logins_lock:
                cur = active_logins.get(u)
                if cur and cur.get('token') == token:
                    del active_logins[u]
                    broadcast_login_status(username, 'logout')
                    if user_role in ('dev', 'mod'):
                        role_label = 'Developer' if user_role == 'dev' else 'Moderator'
                        emit_system_broadcast('server',
                            f"<b>{username}</b> ({role_label}) just signed off.",
                            subject=username, event='logout')
            return send_json(self, 200, {'ok': True})

        if path == '/api/profile/avatar':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = data.get('username')
            avatar_data = data.get('avatarData', '')
            if not username:
                return send_json(self, 400, {'error': 'username required'})
            if not isinstance(avatar_data, str) or not avatar_data.startswith('data:'):
                return send_json(self, 400, {'error': 'avatarData must be a data URL'})
            try:
                header, b64 = avatar_data.split(',', 1)
                raw = base64.b64decode(b64)
            except Exception:
                return send_json(self, 400, {'error': 'Invalid avatarData'})
            if len(raw) > 5 * 1024 * 1024:
                return send_json(self, 400, {'error': 'File too large (max 5MB)'})
            ext = '.bin'
            if 'image/png' in header: ext = '.png'
            elif 'image/jpeg' in header: ext = '.jpg'
            elif 'image/gif' in header: ext = '.gif'
            elif 'image/webp' in header: ext = '.webp'
            filename = f"{int(time.time()*1000)}-{secrets.token_hex(3)}{ext}"
            with open(os.path.join(UPLOADS_DIR, filename), 'wb') as f:
                f.write(raw)
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts'] if a['username'] == username), None)
                if not acc:
                    return send_json(self, 404, {'error': 'User not found'})
                acc['avatar'] = '/uploads/' + filename
                bump_modified(acc)
                save_accounts(db)
            broadcast_account_sync(acc)
            return send_json(self, 200, {'ok': True, 'avatar': acc['avatar'], 'user': public_user(acc)})

        if path == '/api/profile/bio':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = data.get('username')
            # Bios may now contain rich HTML (jiggle/dance/drunk spans, fonts,
            # colors, emoji, inline images). Pass through the broadcast
            # sanitizer so we never trust raw HTML, even from our own UI.
            raw_bio = (data.get('bio') or '')[:4000]
            if '<' in raw_bio or '&' in raw_bio:
                bio = sanitize_broadcast_html(raw_bio)
            else:
                bio = raw_bio  # plain text stays plain
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts'] if a['username'] == username), None)
                if not acc:
                    return send_json(self, 404, {'error': 'User not found'})
                acc['bio'] = bio
                bump_modified(acc)
                save_accounts(db)
            broadcast_account_sync(acc)
            return send_json(self, 200, {'ok': True, 'user': public_user(acc)})

        # --- Friend system: request / accept / decline / remove ---
        if path in ('/api/friend/request', '/api/friend/accept',
                    '/api/friend/decline', '/api/friend/remove'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            other = (data.get('other') or '').strip()
            if not me or not other:
                return send_json(self, 400, {'error': 'me and other required'})
            if me.lower() == other.lower():
                return send_json(self, 400, {'error': 'cannot friend yourself'})
            with accounts_lock:
                db = load_accounts()
                acc_me = next((a for a in db['accounts']
                               if a['username'].lower() == me.lower()), None)
                acc_other = next((a for a in db['accounts']
                                  if a['username'].lower() == other.lower()), None)
                if not acc_me:
                    return send_json(self, 404, {'error': 'unknown user (me)'})
                if not acc_other:
                    return send_json(self, 404, {'error': 'unknown user (other)'})
                for a in (acc_me, acc_other):
                    a.setdefault('friends', [])
                    a.setdefault('friendRequestsIn', [])
                    a.setdefault('friendRequestsOut', [])
                me_name = acc_me['username']
                other_name = acc_other['username']
                changed = False
                if path == '/api/friend/request':
                    if other_name in acc_me['friends']:
                        return send_json(self, 200, {'ok': True, 'already': 'friends'})
                    if other_name not in acc_me['friendRequestsOut']:
                        acc_me['friendRequestsOut'].append(other_name); changed = True
                    if not any(r.get('from','').lower() == me_name.lower()
                               for r in acc_other['friendRequestsIn']):
                        acc_other['friendRequestsIn'].append({'from': me_name, 'ts': time.time()})
                        changed = True
                elif path == '/api/friend/accept':
                    # me is accepting a request that came from other
                    acc_me['friendRequestsIn'] = [r for r in acc_me['friendRequestsIn']
                                                   if r.get('from','').lower() != other_name.lower()]
                    acc_other['friendRequestsOut'] = [n for n in acc_other['friendRequestsOut']
                                                       if n.lower() != me_name.lower()]
                    if other_name not in acc_me['friends']:
                        acc_me['friends'].append(other_name); changed = True
                    if me_name not in acc_other['friends']:
                        acc_other['friends'].append(me_name); changed = True
                elif path == '/api/friend/decline':
                    acc_me['friendRequestsIn'] = [r for r in acc_me['friendRequestsIn']
                                                   if r.get('from','').lower() != other_name.lower()]
                    acc_other['friendRequestsOut'] = [n for n in acc_other['friendRequestsOut']
                                                       if n.lower() != me_name.lower()]
                    changed = True
                elif path == '/api/friend/remove':
                    acc_me['friends'] = [n for n in acc_me['friends']
                                         if n.lower() != other_name.lower()]
                    acc_other['friends'] = [n for n in acc_other['friends']
                                            if n.lower() != me_name.lower()]
                    changed = True
                if changed:
                    bump_modified(acc_me)
                    bump_modified(acc_other)
                    save_accounts(db)
            broadcast_account_sync(acc_me)
            broadcast_account_sync(acc_other)
            return send_json(self, 200, {'ok': True, 'user': public_user(acc_me)})

        if path == '/api/profile/flag':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = data.get('username')
            flag = (data.get('flag') or '').strip().upper()
            if flag and (len(flag) != 2 or not flag.isalpha()):
                return send_json(self, 400, {'error': 'flag must be an ISO-2 letter code (e.g. US, JP, AQ)'})
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts'] if a['username'] == username), None)
                if not acc:
                    return send_json(self, 404, {'error': 'User not found'})
                acc['flag'] = flag
                bump_modified(acc)
                save_accounts(db)
            broadcast_account_sync(acc)
            return send_json(self, 200, {'ok': True, 'user': public_user(acc)})

        if path == '/api/status':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = data.get('username')
            status = data.get('status', 'online')
            if status not in ('online', 'idle', 'dnd', 'invisible'):
                return send_json(self, 400, {'error': 'Invalid status'})
            with accounts_lock:
                db = load_accounts()
                acc = next((a for a in db['accounts'] if a['username'] == username), None)
                if not acc:
                    return send_json(self, 404, {'error': 'User not found'})
                acc['status'] = status
                bump_modified(acc)
                save_accounts(db)
            broadcast_account_sync(acc)
            return send_json(self, 200, {'ok': True, 'user': public_user(acc)})

        if path == '/api/host':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            name = (data.get('name') or '').strip()
            host = (data.get('host') or 'host').strip()
            try:
                port = int(data.get('port') or CHAT_PORT)
            except (TypeError, ValueError):
                return send_json(self, 400, {'error': 'port must be an integer'})
            if not (1024 <= port <= 65535):
                return send_json(self, 400, {'error': 'port must be between 1024 and 65535'})
            if not name:
                return send_json(self, 400, {'error': 'Server name required'})
            if host_state['server']:
                return send_json(self, 400, {'error': 'Already hosting'})
            probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
            try:
                probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
                probe.bind(('', port))
            except OSError as e:
                probe.close()
                hint = ''
                if getattr(e, 'winerror', None) == 10048 or 'in use' in str(e).lower():
                    hint = (f" Port {port} is already in use. Pick a different one in "
                            f"Advanced options, or close whatever's holding it.")
                return send_json(self, 500, {'error': f'Cannot bind port {port}: {e}.{hint}'})
            probe.close()
            guild_id = (data.get('guild_id') or '').strip() or None
            enable_hierarchy = bool(data.get('enableHierarchy'))
            try:
                start_chat_server(name, host, port=port, guild_id=guild_id,
                                  enable_hierarchy=enable_hierarchy)
            except OSError as e:
                msg = f'Network error while starting chat server: {e}'
                if getattr(e, 'winerror', None) == 10013:
                    msg += ' (firewall / antivirus blocked the bind; allow Python through Windows Defender Firewall)'
                return send_json(self, 500, {'error': msg})
            except Exception as e:
                return send_json(self, 500, {'error': f'{type(e).__name__}: {e}'})
            return send_json(self, 200, {'ok': True, 'port': port, 'ip': primary_ip(),
                                          'guild_id': guild_id})

        if path == '/api/stop-host':
            stop_chat_server()
            return send_json(self, 200, {'ok': True})

        if path == '/api/visitor-count':
            # POST = increment + return new value
            return send_json(self, 200, {'count': _bump_visitor_count()})

        # ============== Pessenger guild endpoints ==============
        if path.startswith('/api/guild/'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})

            if path == '/api/guild/create':
                name = (data.get('name') or '').strip()[:48]
                if not name:
                    return send_json(self, 400, {'error': 'guild name required'})
                # One guild per user — caller must not currently be a member
                # of any existing guild. They can leave first if they want to
                # create a new one.
                with _guilds_lock:
                    existing_db = load_guilds()
                    me_l = (me or '').lower()
                    for g in existing_db.get('guilds', []):
                        if any((m.get('username') or '').lower() == me_l
                               for m in g.get('members', [])):
                            return send_json(self, 409, {
                                'error': ('You\'re already in a guild ("' + g.get('name', '?')
                                          + '"). Leave it first before creating a new one.'),
                                'existing_guild_id': g.get('id'),
                                'existing_guild_name': g.get('name', ''),
                            })
                color = data.get('color') or '#1F70CC'
                logo = data.get('logo') or ''
                gid = secrets.token_hex(8)
                now = time.time()
                guild = {
                    'id': gid,
                    'name': name,
                    'color': color,
                    'logo': logo,
                    'creator': me,
                    'created_at': now,
                    'last_modified': now,
                    'members': [{
                        'username': me,
                        'token': 100,
                        'role': 'Leader',
                        'joined_at': now,
                    }],
                    'roles': [
                        {'name': 'Leader', 'min_token': 100, 'color': color},
                        {'name': 'Senior', 'min_token': 50,  'color': '#FFB300'},
                        {'name': 'Member', 'min_token': 0,   'color': '#888888'},
                    ],
                }
                with _guilds_lock:
                    db = load_guilds()
                    db['guilds'].append(guild)
                    save_guilds(db)
                broadcast_guild_sync(guild)
                return send_json(self, 200, {'ok': True, 'guild': guild})

            if path == '/api/guild/update':
                gid = data.get('id') or ''
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    if not _user_can_manage_guild(g, me):
                        return send_json(self, 403, {'error': 'only the Leader can edit this guild'})
                    # Per-guild token cap (default 100, leader can raise/lower).
                    cap = int(g.get('max_token', 100) or 100)
                    if 'max_token' in data:
                        try:
                            new_cap = int(data.get('max_token') or 100)
                        except (TypeError, ValueError):
                            new_cap = 100
                        cap = max(1, min(1_000_000, new_cap))
                        g['max_token'] = cap
                    if 'name' in data:  g['name']  = (data.get('name')  or g['name'])[:48]
                    if 'color' in data: g['color'] = data.get('color') or g['color']
                    if 'logo' in data:  g['logo']  = data.get('logo')  or ''
                    if 'roles' in data and isinstance(data['roles'], list):
                        clean = []
                        for r in data['roles'][:32]:
                            if not isinstance(r, dict): continue
                            clean.append({
                                'name': (r.get('name') or 'Role')[:32],
                                'min_token': max(0, min(cap, int(r.get('min_token', 0) or 0))),
                                'color': r.get('color') or '#888',
                            })
                        if clean:
                            g['roles'] = clean
                    g['last_modified'] = time.time()
                    save_guilds(db)
                broadcast_guild_sync(g)
                return send_json(self, 200, {'ok': True, 'guild': g})

            if path == '/api/guild/delete':
                gid = data.get('id') or ''
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    if g.get('creator', '').lower() != me.lower():
                        return send_json(self, 403, {'error': 'only the creator can disband the guild'})
                    db['guilds'] = [x for x in db['guilds'] if x['id'] != gid]
                    save_guilds(db)
                broadcast_guild_delete(gid, me)
                return send_json(self, 200, {'ok': True})

            if path == '/api/guild/member/add':
                # INVITE-only flow — every member can invite by username; the
                # target accepts / declines via FoxEmail → Guild invites.
                gid = data.get('id') or ''
                target = (data.get('target') or '').strip()
                if not target:
                    return send_json(self, 400, {'error': 'target username required'})
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    # Any current member of the guild may invite.
                    if not _is_guild_member(g, me):
                        return send_json(self, 403, {'error': 'only members of this guild can invite'})
                    if _is_guild_member(g, target):
                        return send_json(self, 409, {'error': f'{target} is already a member'})
                with accounts_lock:
                    adb = load_accounts()
                    acc_target = next((a for a in adb['accounts']
                                       if a['username'].lower() == target.lower()), None)
                    if not acc_target:
                        return send_json(self, 404, {'error': f'no such user: {target}'})
                    acc_target.setdefault('guildInvitesIn', [])
                    # Skip duplicates for the same guild
                    if not any(inv.get('guild_id') == gid for inv in acc_target['guildInvitesIn']):
                        acc_target['guildInvitesIn'].insert(0, {
                            'guild_id': gid,
                            'guild_name': g.get('name', ''),
                            'guild_color': g.get('color', '#1F70CC'),
                            'guild_logo': g.get('logo', ''),
                            'from': me,
                            'ts': time.time(),
                        })
                        bump_modified(acc_target)
                        save_accounts(adb)
                broadcast_account_sync(acc_target)
                return send_json(self, 200, {'ok': True, 'invited': target})

            if path == '/api/guild/respond-invite':
                # The target user accepts or declines a guild invite.
                gid = (data.get('id') or '').strip()
                decision = (data.get('decision') or '').lower()
                if decision not in ('accept', 'decline'):
                    return send_json(self, 400, {'error': 'decision must be accept|decline'})
                with accounts_lock:
                    adb = load_accounts()
                    acc_me = next((a for a in adb['accounts']
                                   if a['username'].lower() == me.lower()), None)
                    if not acc_me:
                        return send_json(self, 404, {'error': 'unknown user'})
                    acc_me.setdefault('guildInvitesIn', [])
                    before = len(acc_me['guildInvitesIn'])
                    acc_me['guildInvitesIn'] = [iv for iv in acc_me['guildInvitesIn']
                                                 if iv.get('guild_id') != gid]
                    if len(acc_me['guildInvitesIn']) == before:
                        return send_json(self, 404, {'error': 'no such pending invite'})
                    bump_modified(acc_me)
                    save_accounts(adb)
                if decision == 'accept':
                    with _guilds_lock:
                        db = load_guilds()
                        g = _find_guild(db, gid)
                        if g and not _is_guild_member(g, me):
                            g['members'].append({
                                'username': acc_me['username'], 'token': 10, 'role': 'Member',
                                'joined_at': time.time(),
                            })
                            g['last_modified'] = time.time()
                            save_guilds(db)
                            broadcast_guild_sync(g)
                broadcast_account_sync(acc_me)
                return send_json(self, 200, {'ok': True, 'decision': decision})

            if path == '/api/guild/request-join':
                # Non-member asks a guild's founder to let them in. The request lands
                # in the founder's FoxEmail (guildJoinRequestsIn), and the founder
                # accepts or declines via /api/guild/respond-join.
                gid = (data.get('id') or '').strip()
                if not gid:
                    return send_json(self, 400, {'error': 'guild id required'})
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    if _is_guild_member(g, me):
                        return send_json(self, 409, {'error': 'already a member'})
                    founder = g.get('creator', '')
                    guild_snapshot = {
                        'name': g.get('name', ''),
                        'color': g.get('color', '#1F70CC'),
                        'logo': g.get('logo', ''),
                    }
                if not founder:
                    return send_json(self, 500, {'error': 'guild has no founder'})
                with accounts_lock:
                    adb = load_accounts()
                    acc_founder = next((a for a in adb['accounts']
                                        if a['username'].lower() == founder.lower()), None)
                    if not acc_founder:
                        return send_json(self, 404, {'error': 'founder account missing'})
                    acc_founder.setdefault('guildJoinRequestsIn', [])
                    # Dedupe by (guild_id, from)
                    if any(r.get('guild_id') == gid and (r.get('from') or '').lower() == me.lower()
                           for r in acc_founder['guildJoinRequestsIn']):
                        return send_json(self, 200, {'ok': True, 'pending': True})
                    acc_founder['guildJoinRequestsIn'].insert(0, {
                        'guild_id': gid,
                        'guild_name': guild_snapshot['name'],
                        'guild_color': guild_snapshot['color'],
                        'guild_logo': guild_snapshot['logo'],
                        'from': me,
                        'ts': time.time(),
                    })
                    acc_founder['guildJoinRequestsIn'] = acc_founder['guildJoinRequestsIn'][:200]
                    bump_modified(acc_founder)
                    save_accounts(adb)
                broadcast_account_sync(acc_founder)
                return send_json(self, 200, {'ok': True})

            if path == '/api/guild/respond-join':
                # Founder accepts or declines a pending join request.
                gid = (data.get('guild_id') or data.get('id') or '').strip()
                from_user = (data.get('from') or '').strip()
                decision = (data.get('decision') or '').lower()
                if decision not in ('accept', 'decline'):
                    return send_json(self, 400, {'error': 'decision must be accept|decline'})
                if not gid or not from_user:
                    return send_json(self, 400, {'error': 'guild_id and from required'})
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    if not _user_can_manage_guild(g, me):
                        return send_json(self, 403, {'error': 'only Leader can respond to join requests'})
                with accounts_lock:
                    adb = load_accounts()
                    acc_me = next((a for a in adb['accounts']
                                   if a['username'].lower() == me.lower()), None)
                    if not acc_me:
                        return send_json(self, 404, {'error': 'unknown user'})
                    acc_me.setdefault('guildJoinRequestsIn', [])
                    before = len(acc_me['guildJoinRequestsIn'])
                    acc_me['guildJoinRequestsIn'] = [
                        r for r in acc_me['guildJoinRequestsIn']
                        if not (r.get('guild_id') == gid
                                and (r.get('from') or '').lower() == from_user.lower())
                    ]
                    if len(acc_me['guildJoinRequestsIn']) == before:
                        return send_json(self, 404, {'error': 'no such pending join request'})
                    bump_modified(acc_me)
                    save_accounts(adb)
                if decision == 'accept':
                    with _guilds_lock:
                        db = load_guilds()
                        g = _find_guild(db, gid)
                        if g and not _is_guild_member(g, from_user):
                            with accounts_lock:
                                adb2 = load_accounts()
                                from_acc = next((a for a in adb2['accounts']
                                                 if a['username'].lower() == from_user.lower()), None)
                            display_name = from_acc['username'] if from_acc else from_user
                            g['members'].append({
                                'username': display_name, 'token': 10, 'role': 'Member',
                                'joined_at': time.time(),
                            })
                            g['last_modified'] = time.time()
                            save_guilds(db)
                            broadcast_guild_sync(g)
                broadcast_account_sync(acc_me)
                return send_json(self, 200, {'ok': True, 'decision': decision})

            if path == '/api/guild/member/remove':
                gid = data.get('id') or ''
                target = (data.get('target') or '').strip()
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    # Self-leave OR leader-kick
                    if target.lower() != me.lower() and not _user_can_manage_guild(g, me):
                        return send_json(self, 403, {'error': 'only Leader can remove others'})
                    if target.lower() == g.get('creator', '').lower():
                        return send_json(self, 400, {'error': 'creator cannot leave — disband instead'})
                    g['members'] = [m for m in g.get('members', []) if m['username'].lower() != target.lower()]
                    g['last_modified'] = time.time()
                    save_guilds(db)
                broadcast_guild_sync(g)
                return send_json(self, 200, {'ok': True, 'guild': g})

            if path == '/api/guild/member/set-token':
                gid = data.get('id') or ''
                target = (data.get('target') or '').strip()
                try:
                    raw = int(data.get('token_value', 0))
                except (TypeError, ValueError):
                    return send_json(self, 400, {'error': 'token_value must be an integer'})
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    if not _user_can_manage_guild(g, me):
                        return send_json(self, 403, {'error': 'only Leader can set tokens'})
                    cap = int(g.get('max_token', 100) or 100)
                    new_token = max(0, min(cap, raw))
                    if target.lower() == g.get('creator', '').lower():
                        # Keep the creator pinned at the cap so they always
                        # qualify for the highest role.
                        m = _guild_member(g, target)
                        if m:
                            m['token'] = cap
                        return send_json(self, 200, {'ok': True, 'guild': g,
                                                      'note': 'creator pinned to max_token'})
                    m = _guild_member(g, target)
                    if not m:
                        return send_json(self, 404, {'error': 'member not in this guild'})
                    m['token'] = new_token
                    # Auto-assign role based on token thresholds
                    roles_sorted = sorted(g.get('roles', []), key=lambda r: -int(r.get('min_token', 0)))
                    for r in roles_sorted:
                        if new_token >= int(r.get('min_token', 0)):
                            m['role'] = r['name']
                            break
                    g['last_modified'] = time.time()
                    save_guilds(db)
                broadcast_guild_sync(g)
                return send_json(self, 200, {'ok': True, 'guild': g})

            if path == '/api/guild/transfer-ownership':
                gid = (data.get('id') or '').strip()
                new_creator = (data.get('new_creator') or '').strip()
                if not new_creator:
                    return send_json(self, 400, {'error': 'new_creator required'})
                with _guilds_lock:
                    db = load_guilds()
                    g = _find_guild(db, gid)
                    if not g:
                        return send_json(self, 404, {'error': 'guild not found'})
                    old_creator = g.get('creator', '')
                    # Only the current creator may transfer.
                    if (old_creator or '').lower() != (me or '').lower():
                        return send_json(self, 403, {'error': 'only the current creator can transfer ownership'})
                    if new_creator.lower() == (me or '').lower():
                        return send_json(self, 400, {'error': "can't transfer to yourself"})
                    new_m = _guild_member(g, new_creator)
                    if not new_m:
                        return send_json(self, 404, {'error': f'{new_creator} is not a member of this guild'})
                    cap = int(g.get('max_token', 100) or 100)
                    # Promote new creator to max token (always); old creator
                    # stays a member with their previous token (or cap-1 if it
                    # was pinned to cap before).
                    new_m['token'] = cap
                    new_m['role']  = (g.get('roles') or [{'name': 'Leader'}])[0].get('name', 'Leader')
                    old_m = _guild_member(g, old_creator)
                    if old_m:
                        old_m['token'] = max(0, min(cap, int(old_m.get('token', cap) or 0)))
                    g['creator'] = new_m['username']
                    g['last_modified'] = time.time()
                    snapshot = {'name': g.get('name', ''), 'color': g.get('color', '#1F70CC'),
                                'logo': g.get('logo', '')}
                    save_guilds(db)
                broadcast_guild_sync(g)
                # Tuning broadcast — uses its own new 'transfer' kind so people
                # can filter for ownership events specifically.
                emit_system_broadcast('transfer',
                    (f'<b>{html_mod.escape(old_creator)}</b> has transferred ownership of '
                     f'<b style="color:{html_mod.escape(snapshot["color"])}">{html_mod.escape(snapshot["name"])}</b> '
                     f'to <b>{html_mod.escape(new_m["username"])}</b>. '
                     f'<span style="color:#B8860B">&#128273; New creator: '
                     f'{html_mod.escape(new_m["username"])}.</span>'),
                    subject=snapshot['name'], event='transfer',
                    by=old_creator, by_role='creator',
                    target_username=new_m['username'])
                return send_json(self, 200, {'ok': True, 'guild': g,
                                              'new_creator': new_m['username']})

            if path == '/api/guild/list':
                # Return all guilds (and we mark which ones the caller is in)
                with _guilds_lock:
                    db = load_guilds()
                # Add my_member flag for convenience
                guilds = []
                for g in db['guilds']:
                    gg = dict(g)
                    gg['my_member'] = _is_guild_member(g, me)
                    gg['my_role'] = (_guild_member(g, me) or {}).get('role') if gg['my_member'] else None
                    guilds.append(gg)
                return send_json(self, 200, {'guilds': guilds})

            if path == '/api/guild/users':
                # Return all known accounts (name/avatar/flag/guilds)
                with accounts_lock:
                    accs = list(load_accounts().get('accounts', []))
                with _guilds_lock:
                    db = load_guilds()
                users = []
                for a in accs:
                    uname = a.get('username', '')
                    ban = _os_ban_active(a)
                    to  = _os_timeout_active(a)
                    if ban:
                        users.append({
                            'username': _banned_display_name(ban),
                            'bio':      ban.get('reason') or '(banned by a moderator)',
                            'avatar':   '',
                            'flag':     '',
                            'role':     'user',
                            'guilds':   [],
                            'os_ban': {
                                'by': ban.get('by'), 'by_role': ban.get('by_role'),
                                'reason': ban.get('reason'),
                            },
                        })
                        continue
                    user_guilds = []
                    for g in db['guilds']:
                        if _is_guild_member(g, uname):
                            user_guilds.append({
                                'id': g['id'], 'name': g['name'], 'color': g.get('color'),
                                'role': (_guild_member(g, uname) or {}).get('role'),
                                'token': (_guild_member(g, uname) or {}).get('token'),
                            })
                    entry = {
                        'username': uname,
                        'bio': a.get('bio', ''),
                        'avatar': a.get('avatar', ''),
                        'flag': a.get('flag', ''),
                        'role': a.get('role', 'user'),
                        'guilds': user_guilds,
                    }
                    if to:
                        entry['os_timeout'] = {
                            'by': to.get('by'), 'by_role': to.get('by_role'),
                            'until': to.get('until'),
                        }
                    users.append(entry)
                return send_json(self, 200, {'users': users})

            return send_json(self, 404, {'error': 'unknown guild endpoint'})

        # ============== OS-LEVEL MODERATION (ban / timeout) ==============
        # JuhaneliusShell hits these. Auth: caller must be role=dev or role=mod.
        # Dev can act on anyone; mod can only act on role=user.
        if path.startswith('/api/os-mod/'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me:
                return send_json(self, 401, {'error': 'unknown caller'})
            my_role = acc_me.get('role', 'user')
            if my_role not in ('dev', 'mod'):
                return send_json(self, 403, {'error': 'only dev or mod can run OS-mod commands'})

            def _resolve_target(target_name):
                with accounts_lock:
                    db = load_accounts()
                    t = next((a for a in db['accounts']
                              if a['username'].lower() == (target_name or '').lower()), None)
                return t

            if path == '/api/os-mod/list':
                with accounts_lock:
                    accs = list(load_accounts().get('accounts', []))
                bans, timeouts = [], []
                now = time.time()
                for a in accs:
                    if _os_ban_active(a):
                        b = a['os_ban']
                        bans.append({
                            'username': a['username'],
                            'banned_id': b.get('banned_id'),
                            'display_name': _banned_display_name(b),
                            'by': b.get('by'), 'by_role': b.get('by_role'),
                            'reason': b.get('reason'), 'ts': b.get('ts'),
                        })
                    elif _os_timeout_active(a):
                        t = a['os_timeout']
                        timeouts.append({
                            'username': a['username'],
                            'by': t.get('by'), 'by_role': t.get('by_role'),
                            'reason': t.get('reason') or '',
                            'ts': t.get('ts'), 'until': t.get('until'),
                            'remaining_sec': max(0, int(t.get('until', now) - now)),
                        })
                return send_json(self, 200, {'bans': bans, 'timeouts': timeouts})

            if path == '/api/os-mod/ban':
                target = (data.get('target') or '').strip()
                reason = (data.get('reason') or '').strip()[:240]
                if not target:
                    return send_json(self, 400, {'error': 'target username required'})
                if not reason:
                    return send_json(self, 400, {'error': 'reason required for ban'})
                if target.lower() == me.lower():
                    return send_json(self, 400, {'error': "can't ban yourself"})
                t = _resolve_target(target)
                if not t:
                    return send_json(self, 404, {'error': f'no such user: {target}'})
                t_role = t.get('role', 'user')
                if t_role == 'dev':
                    return send_json(self, 403, {'error': 'dev accounts cannot be banned'})
                if my_role == 'mod' and t_role == 'mod':
                    return send_json(self, 403, {'error': 'mod cannot ban another mod'})
                with accounts_lock:
                    adb2 = load_accounts()
                    nxt = int(adb2.get('next_banned_id') or 1)
                    if nxt < 1 or nxt > 9999:
                        nxt = 1
                    t2 = next((a for a in adb2['accounts']
                               if a['username'].lower() == target.lower()), None)
                    if not t2:
                        return send_json(self, 404, {'error': 'target vanished'})
                    t2['os_ban'] = {
                        'banned': True,
                        'by': me, 'by_role': my_role,
                        'reason': reason, 'ts': time.time(),
                        'banned_id': nxt,
                    }
                    t2['os_timeout'] = None  # ban supersedes timeout
                    adb2['next_banned_id'] = (nxt % 9999) + 1
                    bump_modified(t2)
                    save_accounts(adb2)
                # Evict any active session for the target so heartbeat returns 403
                with active_logins_lock:
                    tu = target.lower()
                    if tu in active_logins:
                        del active_logins[tu]
                broadcast_login_status(target, 'logout')
                broadcast_account_sync(t2)
                role_label = 'Developer' if my_role == 'dev' else 'Moderator'
                emit_system_broadcast('cooked',
                    (f'<span style="color:#c32616;font-weight:bold">{html_mod.escape(target)}</span>'
                     f' got banned by {role_label} <b>{html_mod.escape(me)}</b>.'
                     f'<br>Reason: <i>{html_mod.escape(reason)}</i>'),
                    subject=target, event='ban', by=me, by_role=my_role,
                    target_username=target)
                return send_json(self, 200, {'ok': True, 'banned': target,
                                              'banned_id': nxt,
                                              'display_name': f'BANNED{nxt:04d}'})

            if path == '/api/os-mod/unban':
                target = (data.get('target') or '').strip()
                if not target:
                    return send_json(self, 400, {'error': 'target username required'})
                with accounts_lock:
                    adb2 = load_accounts()
                    t2 = next((a for a in adb2['accounts']
                               if a['username'].lower() == target.lower()), None)
                    if not t2:
                        return send_json(self, 404, {'error': f'no such user: {target}'})
                    if not _os_ban_active(t2):
                        return send_json(self, 404, {'error': 'user is not banned'})
                    t2['os_ban'] = None
                    bump_modified(t2)
                    save_accounts(adb2)
                broadcast_account_sync(t2)
                role_label = 'Developer' if my_role == 'dev' else 'Moderator'
                emit_system_broadcast('cooked',
                    (f'<b>{html_mod.escape(target)}</b> was un-banned by {role_label} '
                     f'<b>{html_mod.escape(me)}</b>.'),
                    subject=target, event='unban', by=me, by_role=my_role,
                    target_username=target)
                return send_json(self, 200, {'ok': True, 'unbanned': target})

            if path == '/api/os-mod/timeout':
                target = (data.get('target') or '').strip()
                reason = (data.get('reason') or '').strip()[:240]
                try:
                    duration = int(data.get('duration_sec') or 0)
                except (TypeError, ValueError):
                    return send_json(self, 400, {'error': 'duration_sec must be a positive integer'})
                if not target:
                    return send_json(self, 400, {'error': 'target username required'})
                if duration < 30 or duration > 7 * 24 * 3600:
                    return send_json(self, 400, {'error': 'duration_sec must be between 30 and 604800 (7 days)'})
                if target.lower() == me.lower():
                    return send_json(self, 400, {'error': "can't time-out yourself"})
                t = _resolve_target(target)
                if not t:
                    return send_json(self, 404, {'error': f'no such user: {target}'})
                t_role = t.get('role', 'user')
                if t_role == 'dev':
                    return send_json(self, 403, {'error': 'dev accounts cannot be timed out'})
                if my_role == 'mod' and t_role == 'mod':
                    return send_json(self, 403, {'error': 'mod cannot time-out another mod'})
                now = time.time()
                with accounts_lock:
                    adb2 = load_accounts()
                    t2 = next((a for a in adb2['accounts']
                               if a['username'].lower() == target.lower()), None)
                    if not t2:
                        return send_json(self, 404, {'error': 'target vanished'})
                    if _os_ban_active(t2):
                        return send_json(self, 409, {'error': 'user is already permanently banned'})
                    t2['os_timeout'] = {
                        'timed_out': True,
                        'by': me, 'by_role': my_role,
                        'reason': reason, 'ts': now,
                        'until': now + duration,
                    }
                    bump_modified(t2)
                    save_accounts(adb2)
                with active_logins_lock:
                    tu = target.lower()
                    if tu in active_logins:
                        del active_logins[tu]
                broadcast_login_status(target, 'logout')
                broadcast_account_sync(t2)
                role_label = 'Developer' if my_role == 'dev' else 'Moderator'
                # Pretty duration string
                if duration >= 86400:   dur_str = f'{duration // 86400}d'
                elif duration >= 3600:  dur_str = f'{duration // 3600}h'
                elif duration >= 60:    dur_str = f'{duration // 60}m'
                else:                   dur_str = f'{duration}s'
                emit_system_broadcast('cooked',
                    (f'<span style="color:#c32616;font-weight:bold">{html_mod.escape(target)}</span>'
                     f' was timed out for <b>{dur_str}</b> by {role_label} '
                     f'<b>{html_mod.escape(me)}</b>.'
                     + (f'<br>Reason: <i>{html_mod.escape(reason)}</i>' if reason else '')),
                    subject=target, event='timeout', by=me, by_role=my_role,
                    target_username=target, duration_sec=duration)
                return send_json(self, 200, {'ok': True, 'timed_out': target,
                                              'until': now + duration})

            if path == '/api/os-mod/untimeout':
                target = (data.get('target') or '').strip()
                if not target:
                    return send_json(self, 400, {'error': 'target username required'})
                with accounts_lock:
                    adb2 = load_accounts()
                    t2 = next((a for a in adb2['accounts']
                               if a['username'].lower() == target.lower()), None)
                    if not t2:
                        return send_json(self, 404, {'error': f'no such user: {target}'})
                    if not _os_timeout_active(t2):
                        return send_json(self, 404, {'error': 'user is not currently timed out'})
                    t2['os_timeout'] = None
                    bump_modified(t2)
                    save_accounts(adb2)
                broadcast_account_sync(t2)
                role_label = 'Developer' if my_role == 'dev' else 'Moderator'
                emit_system_broadcast('cooked',
                    (f'<b>{html_mod.escape(target)}</b> timeout was lifted by {role_label} '
                     f'<b>{html_mod.escape(me)}</b>.'),
                    subject=target, event='untimeout', by=me, by_role=my_role,
                    target_username=target)
                return send_json(self, 200, {'ok': True, 'untimed_out': target})

            return send_json(self, 404, {'error': 'unknown os-mod endpoint'})

        # ============== Dev API key management (Juhanelius "setapi" / "checkapi") ==============
        if path.startswith('/api/devapi/'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me or acc_me.get('role') not in ('dev', 'mod'):
                return send_json(self, 403, {'error': 'dev/mod only'})

            if path == '/api/devapi/set':
                kind = (data.get('kind') or '').lower()
                value = (data.get('value') or '').strip()
                if kind not in ('openmeteo', 'giphy', 'github'):
                    return send_json(self, 400, {'error': 'kind must be openmeteo|giphy|github'})
                with _api_keys_lock:
                    db = _load_api_keys()
                    if not value:
                        db.pop(kind, None)
                    else:
                        db[kind] = {'value': value, 'set_by': me, 'set_at': time.time()}
                    _save_api_keys(db)
                # Giphy needs special handling — also save into the existing
                # giphy_config.json so the rest of the system picks it up.
                if kind == 'giphy' and value:
                    save_giphy_key(value)
                    broadcast_giphy_key(value)
                return send_json(self, 200, {'ok': True, 'kind': kind, 'cleared': not value})

            if path == '/api/devapi/check':
                with _api_keys_lock:
                    db = _load_api_keys()
                # Synchronously probe each API. Keep timeouts short so the
                # shell doesn't hang.
                report = {}
                # ---- Open-Meteo: doesn't need a key; probe directly ----
                try:
                    req = urllib.request.Request(
                        'https://api.open-meteo.com/v1/forecast?latitude=0&longitude=0&current_weather=true',
                        headers={'Accept': 'application/json'})
                    with urllib.request.urlopen(req, timeout=4) as r:
                        ok = r.status == 200
                    report['openmeteo'] = {'active': ok, 'status': r.status,
                                            'configured': bool(db.get('openmeteo')),
                                            'note': 'public — no key required'}
                except Exception as e:
                    report['openmeteo'] = {'active': False, 'error': str(e),
                                            'configured': bool(db.get('openmeteo'))}
                # ---- Giphy: need a key, check existing config ----
                key = load_giphy_key()
                if not key:
                    report['giphy'] = {'active': False, 'configured': False,
                                        'note': 'no Giphy key set yet'}
                else:
                    try:
                        url = ('https://api.giphy.com/v1/gifs/trending?limit=1&api_key='
                               + urllib.parse.quote(key))
                        req = urllib.request.Request(url, headers={'Accept': 'application/json'})
                        with urllib.request.urlopen(req, timeout=5) as r:
                            ok = r.status == 200
                        report['giphy'] = {'active': ok, 'status': r.status, 'configured': True}
                    except Exception as e:
                        report['giphy'] = {'active': False, 'configured': True, 'error': str(e)}
                # ---- GitHub: optional token; probe /rate_limit ----
                gh = (db.get('github') or {}).get('value')
                try:
                    req = urllib.request.Request('https://api.github.com/rate_limit',
                        headers={'Accept': 'application/vnd.github+json',
                                  'User-Agent': 'KluxOS'})
                    if gh:
                        req.add_header('Authorization', 'Bearer ' + gh)
                    with urllib.request.urlopen(req, timeout=4) as r:
                        body = json.loads(r.read().decode('utf-8'))
                        remaining = (body.get('rate', {}).get('remaining')
                                     if isinstance(body, dict) else None)
                    report['github'] = {'active': r.status == 200, 'status': r.status,
                                         'configured': bool(gh),
                                         'remaining_calls': remaining}
                except Exception as e:
                    report['github'] = {'active': False, 'configured': bool(gh),
                                         'error': str(e)}
                return send_json(self, 200, {'apis': report, 'ts': time.time()})

            return send_json(self, 404, {'error': 'unknown devapi endpoint'})

        # ============== Bake the WAN hub URL into public/klux-config.js =====
        # Dev-only. The dev calls this from JuhaneliusShell `sethub <url>` —
        # this endpoint rewrites the KLUX_DEFAULT_HUB constant inside
        # public/klux-config.js so the next PyInstaller build (or any client
        # loading the file fresh) picks up the new hub automatically. The
        # dev no longer has to open the file in an editor.
        if path == '/api/devnet/set-baked-hub':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me or acc_me.get('role') != 'dev':
                return send_json(self, 403, {'error': 'dev only'})
            new_hub = (data.get('hub') or '').strip()
            if not new_hub:
                return send_json(self, 400, {'error': 'hub URL required'})
            if not re.match(r'^https?://[A-Za-z0-9.\-:/_]+$', new_hub):
                return send_json(self, 400, {'error': 'hub URL looks malformed'})
            config_path = os.path.join(PUBLIC_DIR, 'klux-config.js')
            try:
                with open(config_path, 'r', encoding='utf-8') as f:
                    src = f.read()
                new_src = re.sub(
                    r"window\.KLUX_DEFAULT_HUB\s*=\s*['\"][^'\"]*['\"]\s*;",
                    "window.KLUX_DEFAULT_HUB = '" + new_hub.replace("'", "\\'") + "';",
                    src, count=1,
                )
                if new_src == src:
                    # Pattern didn't match — file may have been manually edited
                    # into a different shape. Refuse rather than silently mis-edit.
                    return send_json(self, 500, {
                        'error': "couldn't find KLUX_DEFAULT_HUB line in klux-config.js"})
                tmp = config_path + '.tmp'
                with open(tmp, 'w', encoding='utf-8') as f:
                    f.write(new_src)
                os.replace(tmp, config_path)
                return send_json(self, 200, {'ok': True, 'baked_hub': new_hub,
                                              'note': 'next .exe build / page reload picks it up'})
            except FileNotFoundError:
                return send_json(self, 404, {'error':
                    "klux-config.js not found — you're probably running the bundled .exe; "
                    "edit the source folder's klux-config.js and rebuild instead"})
            except Exception as e:
                return send_json(self, 500, {'error': f'{type(e).__name__}: {e}'})

        # ============== Cloudflare Tunnel host control (dev-only) ==============
        # Lets the dev expose this device's app.py to the public internet via
        # a Cloudflare Quick Tunnel — no port forwarding, no router config,
        # no Cloudflare account required. The returned URL is what gets baked
        # into klux-config.js (or pasted via `sethub` in JuhaneliusShell) so
        # every .exe out there connects to the same KluxNet.
        if path.startswith('/api/host/'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me or acc_me.get('role') != 'dev':
                return send_json(self, 403, {'error': 'dev only'})

            if path == '/api/host/start':
                r = klux_tunnel.start(port=UI_PORT)
                code = 200 if r.get('ok') else 500
                return send_json(self, code, r)
            if path == '/api/host/stop':
                return send_json(self, 200, klux_tunnel.stop())
            if path == '/api/host/status':
                return send_json(self, 200, klux_tunnel.status())
            if path == '/api/host/configure':
                r = klux_tunnel.configure(
                    (data.get('tunnel') or '').strip(),
                    (data.get('url')    or '').strip(),
                )
                code = 200 if r.get('ok') else 400
                return send_json(self, code, r)
            if path == '/api/host/unconfigure':
                return send_json(self, 200, klux_tunnel.unconfigure())
            return send_json(self, 404, {'error': 'unknown host endpoint'})

        # ============== Weather (Open-Meteo proxy, signed-in users) ==============
        if path == '/api/weather':
            # Auth so we don't expose this as a public proxy. Anyone signed in
            # can fetch their weather; the dev's stored override (if any) is
            # honored from data/api_keys.json.
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            try:
                lat = float(data.get('lat'))
                lon = float(data.get('lon'))
            except (TypeError, ValueError):
                return send_json(self, 400, {'error': 'lat + lon required (numbers)'})
            base = 'https://api.open-meteo.com/v1/forecast'
            with _api_keys_lock:
                ks = _load_api_keys()
            override = (ks.get('openmeteo') or {}).get('value')
            if override and override.startswith(('http://', 'https://')):
                base = override.rstrip('/').rstrip('?')
                if '/forecast' not in base:
                    base += '/v1/forecast'
            url = (f"{base}?latitude={lat}&longitude={lon}"
                   f"&current_weather=true"
                   f"&daily=temperature_2m_max,temperature_2m_min,weathercode"
                   f"&hourly=temperature_2m,weathercode"
                   f"&timezone=auto")
            try:
                req = urllib.request.Request(url, headers={'Accept': 'application/json',
                                                           'User-Agent': 'KluxOS'})
                with urllib.request.urlopen(req, timeout=6) as r:
                    body = r.read()
                self.send_response(200)
                self.send_header('Content-Type', 'application/json; charset=utf-8')
                self.send_header('Content-Length', str(len(body)))
                self.send_header('Cache-Control', 'public, max-age=300')
                self.end_headers()
                try: self.wfile.write(body)
                except (BrokenPipeError, ConnectionResetError): pass
                return
            except Exception as e:
                return send_json(self, 502, {'error': f'open-meteo failed: {e}'})

        # ============== FoxShell endpoints (normal users) ==============
        if path == '/api/foxshell/contacts':
            # Public list — usernames of dev + mods, so a user can DM them.
            with accounts_lock:
                accs = list(load_accounts().get('accounts', []))
            devs, mods = [], []
            for a in accs:
                if _os_ban_active(a):
                    continue
                role = a.get('role', 'user')
                if role == 'dev':
                    devs.append({'username': a['username'], 'bio': a.get('bio', '')})
                elif role == 'mod':
                    mods.append({'username': a['username'], 'bio': a.get('bio', '')})
            return send_json(self, 200, {'devs': devs, 'mods': mods})

        if path == '/api/foxshell/debugmail':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            text = (data.get('text') or '').strip()[:4000]
            if not text:
                return send_json(self, 400, {'error': 'message body required'})
            with _debug_mail_lock:
                db = _load_debug_mail()
                msgs = db.setdefault('messages', [])
                msgs.insert(0, {
                    'id': secrets.token_hex(8),
                    'from': me,
                    'ts': time.time(),
                    'text': text,
                    'read': False,
                    'resolved': False,
                })
                # Cap at 1000 so the file doesn't grow unbounded.
                db['messages'] = msgs[:1000]
                _save_debug_mail(db)
            return send_json(self, 200, {'ok': True})

        # ============== Tuning — LAN broadcast system ==============
        if path == '/api/tuning/status':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            role = (acc_me or {}).get('role', 'user')
            q = _load_broadcast_quota()
            today = _today_key()
            slot = (q.get(me.lower()) or {})
            used_today = slot.get('count', 0) if slot.get('day') == today else 0
            limit = (10_000 if role in ('dev', 'mod') else 1)
            return send_json(self, 200, {
                'role': role,
                'limit': limit,
                'used_today': used_today,
                'can_send': used_today < limit,
                'day': today,
            })

        if path == '/api/tuning/list':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with _broadcast_lock:
                db = _load_broadcasts()
                msgs = list(db.get('messages', []))
            # Optional: only return messages newer than a client-side cursor
            try:
                since = float(data.get('since') or 0)
            except (TypeError, ValueError):
                since = 0
            if since > 0:
                msgs = [m for m in msgs if (m.get('ts') or 0) > since]
            # ---- OS-ban masking ----
            # If the author of a broadcast is currently OS-banned, rewrite
            # the snapshot fields so Tuning renders them as BANNED####
            # (no avatar / bio / flag / guild) instead of leaking their real
            # name. Applied at list-time so existing broadcasts from users
            # who were banned AFTER posting also get hidden retroactively.
            with accounts_lock:
                accs_now = list(load_accounts().get('accounts', []))
            ban_index = {}
            for a in accs_now:
                if _os_ban_active(a):
                    ban_index[a.get('username', '').lower()] = a['os_ban']
            if ban_index:
                masked = []
                for m in msgs:
                    src = (m.get('from') or '').lower()
                    ban = ban_index.get(src)
                    if ban and src != 'system':
                        m2 = dict(m)
                        m2['from']        = _banned_display_name(ban)
                        m2['from_avatar'] = ''
                        m2['from_bio']    = ''
                        m2['from_flag']   = ''
                        m2['from_guild']  = None
                        m2['from_banned'] = True
                        masked.append(m2)
                    else:
                        masked.append(m)
                msgs = masked
            # Inject the viewer's own vote so the client can highlight ▲/▼.
            me_l = me.lower()
            for m in msgs:
                votes = m.get('votes') or {}
                m['my_vote'] = int(votes.get(me_l, 0))
                m.setdefault('up',    sum(1 for v in votes.values() if v == 1))
                m.setdefault('down',  sum(1 for v in votes.values() if v == -1))
                m.setdefault('score', m['up'] - m['down'])
            # Currently-online mods + dev for the toolbar's status row.
            online_meta = {'devs': [], 'mods': []}
            with active_logins_lock:
                local_active = {u for u, info in active_logins.items()
                                if (time.time() - info.get('last_seen', 0)) < LOGIN_HEARTBEAT_TIMEOUT}
            with lan_active_logins_lock:
                lan_active = {u for u, info in lan_active_logins.items()
                              if (time.time() - info.get('ts', 0)) < LAN_LOGIN_TIMEOUT}
            online_set = local_active | lan_active
            with accounts_lock:
                accs = list(load_accounts().get('accounts', []))
            for a in accs:
                if _os_ban_active(a):
                    continue
                role = a.get('role', 'user')
                name = a.get('username', '')
                online = name.lower() in online_set
                bucket = {'username': name, 'online': online}
                if role == 'dev': online_meta['devs'].append(bucket)
                elif role == 'mod': online_meta['mods'].append(bucket)
            return send_json(self, 200, {
                'messages': msgs,
                'meta': online_meta,
                'server_ts': time.time(),
            })

        if path == '/api/tuning/send':
            data = read_json_body(self, max_bytes=200_000) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me:
                return send_json(self, 401, {'error': 'unknown caller'})
            if _os_ban_active(acc_me) or _os_timeout_active(acc_me):
                return send_json(self, 403, {'error': 'you cannot broadcast while banned or timed out'})
            role = acc_me.get('role', 'user')
            html_raw = data.get('html') or ''
            html = sanitize_broadcast_html(html_raw)
            if not html.strip():
                return send_json(self, 400, {'error': 'broadcast cannot be empty'})
            # Force kind=user for regular users so they can't fake server / dev tags.
            kind = (data.get('kind') or 'user').lower()
            if role == 'user':
                kind = 'user'
            elif kind not in BROADCAST_KINDS:
                kind = 'dev'
            # ---- quota ----
            today = _today_key()
            with _broadcast_lock:
                q = _load_broadcast_quota()
                slot = q.get(me.lower()) or {}
                used = slot.get('count', 0) if slot.get('day') == today else 0
                limit = 10_000 if role in ('dev', 'mod') else 1
                if used >= limit:
                    return send_json(self, 429, {
                        'error': 'daily broadcast limit reached — try again tomorrow',
                        'used_today': used, 'limit': limit, 'day': today,
                    })
                q[me.lower()] = {'day': today, 'count': used + 1, 'last_ts': time.time()}
                _save_broadcast_quota(q)
            # Compute the sender's primary guild (highest token) so peers
            # can render the standard KluxOSInfo card next to the broadcast.
            primary_guild = None
            try:
                with _guilds_lock:
                    gdb = load_guilds()
                me_l = me.lower()
                memberships = []
                for g in gdb.get('guilds', []):
                    m = next((x for x in g.get('members', [])
                              if x['username'].lower() == me_l), None)
                    if m:
                        memberships.append({
                            'id': g['id'], 'name': g.get('name', ''),
                            'color': g.get('color', '#1F70CC'),
                            'role': m.get('role', 'Member'),
                            'token': int(m.get('token', 0) or 0),
                        })
                if memberships:
                    memberships.sort(key=lambda x: -x['token'])
                    primary_guild = memberships[0]
            except Exception:
                pass
            entry = _record_broadcast({
                'kind': kind, 'from': acc_me['username'],
                'from_role': role, 'html': html,
                # Sender's OS-level profile snapshot, embedded so peers can
                # render the standard KluxOSInfo card without a second fetch.
                'from_avatar': acc_me.get('avatar', '') or '',
                'from_bio':    (acc_me.get('bio', '') or '')[:240],
                'from_flag':   acc_me.get('flag', '') or '',
                'from_guild':  primary_guild,
            })
            return send_json(self, 200, {'ok': True, 'message': entry})

        # Delete a broadcast. Authorization:
        #   dev  → can delete anything (any kind, any author)
        #   mod  → can delete their own + user-kind posts (not dev/system)
        #   user → can delete only posts they sent themselves
        if path == '/api/tuning/delete':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me:
                return send_json(self, 401, {'error': 'unknown caller'})
            my_role = acc_me.get('role', 'user')
            mid = (data.get('id') or '').strip()
            if not mid:
                return send_json(self, 400, {'error': 'id required'})
            with _broadcast_lock:
                db = _load_broadcasts()
                msgs = db.setdefault('messages', [])
                target = next((m for m in msgs if m.get('id') == mid), None)
                if not target:
                    return send_json(self, 404, {'error': 'no such broadcast'})
                t_from_role = (target.get('from_role') or '').lower()
                is_system   = target.get('from') == 'system' or target.get('kind') == 'server'
                # Authorization matrix
                if my_role == 'dev':
                    pass  # dev can nuke anything
                elif my_role == 'mod':
                    # mod: own + user-kind only; not dev/system/cooked/transfer
                    own = (target.get('from') or '').lower() == me.lower()
                    if not (own or t_from_role == 'user' or target.get('kind') == 'user'):
                        return send_json(self, 403, {'error': 'mod can only delete own posts or user posts'})
                else:
                    # user: only own
                    if (target.get('from') or '').lower() != me.lower():
                        return send_json(self, 403, {'error': "you can only delete your own broadcasts"})
                db['messages'] = [m for m in msgs if m.get('id') != mid]
                _save_broadcasts(db)
            # Tell peers to drop it too.
            _udp_broadcast({
                'type': 'klux-broadcast-delete',
                'id': mid,
                'from_device': DEVICE_ID,
            })
            return send_json(self, 200, {'ok': True, 'deleted': mid})

        # Upvote / downvote a broadcast. Reddit-style: each user votes once
        # per message, stored in target['votes'] = {username_lower: 1 | -1}.
        # vote=0 clears the user's vote.
        if path == '/api/tuning/vote':
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            mid = (data.get('id') or '').strip()
            try:
                vote = int(data.get('vote', 0))
            except (TypeError, ValueError):
                vote = 0
            if vote not in (-1, 0, 1):
                return send_json(self, 400, {'error': 'vote must be -1, 0, or 1'})
            with _broadcast_lock:
                db = _load_broadcasts()
                msgs = db.setdefault('messages', [])
                target = next((m for m in msgs if m.get('id') == mid), None)
                if not target:
                    return send_json(self, 404, {'error': 'no such broadcast'})
                votes = target.setdefault('votes', {})
                if vote == 0:
                    votes.pop(me.lower(), None)
                else:
                    votes[me.lower()] = vote
                # Recompute totals so the client doesn't have to walk votes.
                up = sum(1 for v in votes.values() if v == 1)
                down = sum(1 for v in votes.values() if v == -1)
                target['up'], target['down'], target['score'] = up, down, up - down
                _save_broadcasts(db)
                snapshot = dict(target)
            # Propagate to peers so the score is consistent across the LAN.
            _udp_broadcast({
                'type': 'klux-broadcast-vote',
                'msg':  snapshot,
                'from_device': DEVICE_ID,
            })
            return send_json(self, 200, {
                'ok': True, 'id': mid,
                'up': up, 'down': down, 'score': up - down,
                'my_vote': vote,
            })

        # ============== LobsterJuhanelius_review (dev-only) ==============
        if path.startswith('/api/lobster/'):
            data = read_json_body(self) or {}
            me = (data.get('me') or '').strip()
            token = data.get('token', '')
            if not _auth_user(me, token):
                return send_json(self, 401, {'error': 'sign in first'})
            with accounts_lock:
                adb = load_accounts()
                acc_me = next((a for a in adb['accounts']
                               if a['username'].lower() == me.lower()), None)
            if not acc_me or acc_me.get('role') not in ('dev', 'mod'):
                return send_json(self, 403, {'error': 'dev/mod only'})

            if path == '/api/lobster/list':
                with _debug_mail_lock:
                    db = _load_debug_mail()
                    msgs = list(db.get('messages', []))
                unread = sum(1 for m in msgs if not m.get('read') and not m.get('resolved'))
                return send_json(self, 200, {'messages': msgs, 'unread': unread})

            if path == '/api/lobster/mark':
                mid = (data.get('id') or '').strip()
                status = (data.get('status') or '').lower()
                if status not in ('read', 'unread', 'resolved', 'unresolved', 'delete'):
                    return send_json(self, 400, {'error': 'status must be read|unread|resolved|unresolved|delete'})
                with _debug_mail_lock:
                    db = _load_debug_mail()
                    msgs = db.setdefault('messages', [])
                    if status == 'delete':
                        before = len(msgs)
                        db['messages'] = [m for m in msgs if m.get('id') != mid]
                        if len(db['messages']) == before:
                            return send_json(self, 404, {'error': 'no such message'})
                    else:
                        target = next((m for m in msgs if m.get('id') == mid), None)
                        if not target:
                            return send_json(self, 404, {'error': 'no such message'})
                        if status == 'read':       target['read'] = True
                        elif status == 'unread':   target['read'] = False
                        elif status == 'resolved': target['resolved'] = True; target['read'] = True
                        elif status == 'unresolved': target['resolved'] = False
                    _save_debug_mail(db)
                return send_json(self, 200, {'ok': True})

            return send_json(self, 404, {'error': 'unknown lobster endpoint'})

        if path == '/api/giphy/set-key':
            data = read_json_body(self) or {}
            if not dev_auth(data):
                return send_json(self, 403, {'error': 'Dev auth required'})
            key = (data.get('api_key') or '').strip()
            if not key:
                return send_json(self, 400, {'error': 'api_key required'})
            save_giphy_key(key)
            broadcast_giphy_key(key)
            log(f'[giphy] dev set new API key, broadcasting to LAN (…{key[-4:]})')
            return send_json(self, 200, {'ok': True})

        if path == '/api/debug/syntaxcheck':
            data = read_json_body(self) or {}
            if not dev_auth(data):
                return send_json(self, 403, {'error': 'Dev auth required'})
            try:
                with open(os.path.join(ROOT, 'app.py'), 'r', encoding='utf-8') as f:
                    ast.parse(f.read())
                return send_json(self, 200, {'ok': True, 'output': 'app.py: SYNTAX OK'})
            except SyntaxError as e:
                return send_json(self, 200, {'ok': False,
                    'output': f'SyntaxError line {e.lineno} col {e.offset}: {e.msg}'})
            except Exception as e:
                return send_json(self, 200, {'ok': False, 'output': f'Error: {e}'})

        if path == '/api/debug/info':
            data = read_json_body(self) or {}
            if not dev_auth(data):
                return send_json(self, 403, {'error': 'Dev auth required'})
            info = {
                'pythonVersion': sys.version.split()[0],
                'platform': sys.platform,
                'pid': os.getpid(),
                'threads': threading.active_count(),
                'hosting': host_state['server'] is not None,
                'hostInfo': host_state['info'],
                'owner': host_state.get('owner'),
                'sessions': len(host_state['sessions']),
                'events': len(host_state['events']),
                'discovered': len(discovered),
                'room_bans': list(host_state['bans'].keys()),
                'room_kicks': {u: int(v['until_ts'] - time.time())
                               for u, v in host_state['kicks'].items()},
                'room_mutes': {u: int(v['until_ts'] - time.time())
                               for u, v in host_state['mutes'].items()},
                'mods': list(host_state['mods']),
                'privileges': {u: sorted(list(p)) for u, p in host_state['privileges'].items()},
                'global_bans': list(load_global_bans().get('bans', {}).keys()),
                'accounts': len(load_accounts()['accounts']),
                'log_tail': APP_LOG[-30:],
            }
            return send_json(self, 200, {'ok': True, 'output': json.dumps(info, indent=2)})

        self.send_error(404)


# ============ CHAT HANDLER ============
class ChatHandler(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'

    def log_message(self, fmt, *args):
        sys.stderr.write(f"[chat] {fmt % args}\n")

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_header('Access-Control-Allow-Origin', '*')
        self.send_header('Access-Control-Allow-Headers', 'Content-Type')
        self.send_header('Access-Control-Allow-Methods', 'GET,POST,OPTIONS')
        self.send_header('Content-Length', '0')
        self.end_headers()

    def do_GET(self):
        url = urllib.parse.urlparse(self.path)
        path = url.path
        if path == '/info':
            return send_json(self, 200, {
                'name': host_state['info']['name'] if host_state['info'] else '',
                'owner': host_state.get('owner'),
                'users': len(host_state['sessions']),
                'theme': host_state.get('theme', {}),
                'enableHierarchy': bool(host_state.get('enable_hierarchy', False)),
            })
        if path == '/theme':
            return send_json(self, 200, {'theme': host_state.get('theme', {})})
        if path == '/hierarchy':
            return send_json(self, 200, {
                'owner': host_state.get('owner'),
                'buckets': host_hierarchy(),
            })
        if path == '/roles':
            gr = load_global_roles()
            return send_json(self, 200, {
                'room_roles': {n: r.get('privileges', []) for n, r in host_state['room_roles'].items()},
                'global_roles': {n: r.get('privileges', []) for n, r in gr.get('roles', {}).items()},
            })
        if path.startswith('/server-uploads/'):
            chat_uploads_dir = os.path.join(ROOT, 'server-uploads')
            sp = safe_path(chat_uploads_dir, path[len('/server-uploads/'):])
            if sp and os.path.isfile(sp):
                return send_static(self, sp)
            return self.send_error(404)
        if path == '/poll':
            params = urllib.parse.parse_qs(url.query)
            try:
                since = int(params.get('since', ['0'])[0])
            except ValueError:
                since = 0
            session_id = params.get('s', [''])[0]
            if session_id:
                with host_state['lock']:
                    sess = host_state['sessions'].get(session_id)
                    if sess:
                        sess['last_seen'] = time.time()
            deadline = time.time() + 25
            with host_state['event_cond']:
                while True:
                    new_events = [e for e in host_state['events'] if e['seq'] > since]
                    if new_events:
                        return send_json(self, 200, {
                            'events': new_events,
                            'cursor': new_events[-1]['seq'],
                        })
                    remaining = deadline - time.time()
                    if remaining <= 0:
                        return send_json(self, 200, {'events': [], 'cursor': since})
                    host_state['event_cond'].wait(timeout=remaining)
        self.send_error(404)

    def do_POST(self):
        url = urllib.parse.urlparse(self.path)
        path = url.path

        if path == '/join':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            username = (data.get('username') or '').strip()[:24]
            bio = (data.get('bio') or '')[:240]
            avatar = data.get('avatarData') or ''
            status = data.get('status') or 'online'
            if status not in ('online', 'idle', 'dnd', 'invisible'):
                status = 'online'
            if not username:
                return send_json(self, 400, {'error': 'username required'})
            br = banned_reason(username)
            if br:
                return send_json(self, 403, {'error': br[0]})
            # Evict any stale session for this user (handles browser-reload race:
            # the new /join can arrive before /leave from the old tab does).
            evicted_any = False
            with host_state['lock']:
                for sid in list(host_state['sessions'].keys()):
                    s = host_state['sessions'][sid]
                    if (s['user'].lower() == username.lower() or
                        s.get('original_user', '').lower() == username.lower()):
                        del host_state['sessions'][sid]
                        evicted_any = True
            # If we evicted a stale session, don't emit force-disconnect (would also
            # be picked up by the *new* tab since it shares the username). The orphan
            # tab will naturally die on its next /message or status update — the
            # server returns 401 'no session' and the client returns to the launcher.

            session_id = secrets.token_hex(16)
            with host_state['lock']:
                host_state['sessions'][session_id] = {
                    'user': username,
                    'original_user': username,
                    'bio': bio,
                    'avatar': avatar,
                    'status': status,
                    'last_seen': time.time(),
                    'last_active': time.time(),
                    'bubble_theme': (data.get('bubble_theme') or '').strip(),
                }
            # Only emit "entered the chat" if they weren't already in the room
            if not evicted_any:
                emit_room_event('join', username, f"{username} has entered the chat")
            host_emit({'type': 'userlist', 'users': host_get_users()})
            with host_state['event_cond']:
                cursor = host_state['next_seq'] - 1
                history_msgs = [e for e in host_state['events'] if e['type'] == 'message']
            return send_json(self, 200, {
                'ok': True,
                'sessionId': session_id,
                'cursor': cursor,
                'history': history_msgs,
                'users': host_get_users(),
                'role': effective_role(username),
                'owner': host_state.get('owner'),
                'enableHierarchy': bool(host_state.get('enable_hierarchy', False)),
            })

        if path == '/message':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
                if not sess:
                    return send_json(self, 401, {'error': 'no session'})
                sess['last_seen'] = time.time()
                sess['last_active'] = time.time()
                username = sess['user']
                back_from_afk = username.lower() in host_state['afk']
                if back_from_afk:
                    host_state['afk'].discard(username.lower())
                user_profile = {
                    'username': username,
                    'bio': sess.get('bio', ''),
                    'avatar': sess.get('avatar', ''),
                    'role': effective_role(username),
                    'is_owner': bool(host_state.get('owner')) and username.lower() == (host_state.get('owner') or '').lower(),
                    'status': sess.get('status', 'online'),
                    'bubble_theme': sess.get('bubble_theme', ''),
                    'flag': _flag_for(username),
                }
            if back_from_afk:
                emit_room_event('back', username, f"{username} is back")
            gm = global_mute_remaining(username)
            if gm:
                return send_json(self, 403, {'error': f'You are globally muted for {gm}s'})
            rm = room_mute_remaining(username)
            if rm:
                return send_json(self, 403, {'error': f'You are muted in this room for {rm}s'})
            text = (data.get('text') or '')[:2000]
            # Optional rich body: per-character font, color, jiggle/dance/
            # nausea classes — same sanitizer + class allow-list as Tuning
            # broadcasts. Falls through unchanged if the client didn't send it
            # (older clients on the LAN that haven't been reloaded yet).
            body_html_raw = (data.get('body_html') or '')[:20000]
            body_html = sanitize_broadcast_html(body_html_raw) if body_html_raw else ''
            image = data.get('image') or None
            if image and len(image) > 2_700_000:
                image = None
            media = data.get('media') or None
            if media:
                # sanitize: keep only {type,url} with safe values
                kind = (media.get('type') or '').lower()
                url = media.get('url') or ''
                if kind in ('image', 'gif', 'video') and isinstance(url, str) and len(url) < 2000:
                    media = {'type': kind, 'url': url}
                else:
                    media = None
            host_emit({'type': 'message', 'user': user_profile,
                       'text': text, 'body_html': body_html,
                       'image': image, 'media': media})
            maybe_dispatch_to_bots(text, username)
            return send_json(self, 200, {'ok': True})

        if path == '/status':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            status = data.get('status', 'online')
            if status not in ('online', 'idle', 'dnd', 'invisible'):
                return send_json(self, 400, {'error': 'Invalid status'})
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
                if not sess:
                    return send_json(self, 401, {'error': 'no session'})
                sess['status'] = status
                sess['last_seen'] = time.time()
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True})

        if path == '/upload':
            # Accept a base64 data-URL for gif/image/video/audio, save to server-uploads/,
            # return a public URL + size the client can stick in message.media.
            data = read_json_body(self, max_bytes=750 * 1024 * 1024)  # ~500MB raw -> ~670MB base64
            if data is None:
                return send_json(self, 400, {'error': 'Bad request (max 500MB per file)'})
            session_id = data.get('sessionId', '')
            kind = (data.get('kind') or 'image').lower()  # image | gif | video
            payload = data.get('data', '')
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
            if not sess:
                return send_json(self, 401, {'error': 'no session'})
            if kind not in ('image', 'gif', 'video', 'audio'):
                return send_json(self, 400, {'error': 'kind must be image|gif|video|audio'})
            if not isinstance(payload, str) or not payload.startswith('data:'):
                return send_json(self, 400, {'error': 'data must be a data URL'})
            try:
                header, b64 = payload.split(',', 1)
                raw = base64.b64decode(b64)
            except Exception:
                return send_json(self, 400, {'error': 'invalid data URL'})
            max_bytes = {
                'image':  10_000_000,
                'gif':    30_000_000,
                'video': 500_000_000,    # 500 MB cap
                'audio':  25_000_000,
            }[kind]
            if len(raw) > max_bytes:
                return send_json(self, 400, {
                    'error': f'{kind} too large ({len(raw)//1024} KB; max {max_bytes//1024} KB)'})
            ext = '.bin'
            if 'image/png' in header: ext = '.png'
            elif 'image/jpeg' in header: ext = '.jpg'
            elif 'image/gif' in header: ext = '.gif'
            elif 'image/webp' in header: ext = '.webp'
            elif 'video/mp4' in header: ext = '.mp4'
            elif 'video/webm' in header: ext = '.webm'
            elif 'video/quicktime' in header: ext = '.mov'
            elif 'video/ogg' in header: ext = '.ogv'
            elif 'audio/webm' in header: ext = '.webm'
            elif 'audio/mp4' in header: ext = '.m4a'
            elif 'audio/ogg' in header: ext = '.ogg'
            elif 'audio/wav' in header or 'audio/x-wav' in header: ext = '.wav'
            elif 'audio/mpeg' in header: ext = '.mp3'
            chat_uploads_dir = os.path.join(ROOT, 'server-uploads')
            os.makedirs(chat_uploads_dir, exist_ok=True)
            filename = f"{int(time.time()*1000)}-{secrets.token_hex(4)}{ext}"
            with open(os.path.join(chat_uploads_dir, filename), 'wb') as f:
                f.write(raw)
            # Public URL for clients on the LAN — use whichever port we're hosting on
            port = host_state.get('active_port', CHAT_PORT)
            url = f"http://{primary_ip()}:{port}/server-uploads/{filename}"
            return send_json(self, 200, {'ok': True, 'url': url, 'kind': kind, 'size': len(raw)})

        if path == '/profile-update':
            # Update bio/avatar mid-chat (so other users see changes immediately)
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
                if not sess:
                    return send_json(self, 401, {'error': 'no session'})
                if 'bio' in data:
                    sess['bio'] = (data.get('bio') or '')[:240]
                if 'avatarData' in data and data['avatarData']:
                    sess['avatar'] = data['avatarData']
                if 'bubble_theme' in data:
                    bt = (data.get('bubble_theme') or '').strip().lower()
                    if bt in ('', 'unicorn', 'gothic', 'halloween', 'christmas', 'hacker'):
                        sess['bubble_theme'] = bt
                sess['last_seen'] = time.time()
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True})

        if path == '/typing':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
                if not sess:
                    return send_json(self, 200, {'ok': True})
                sess['last_seen'] = time.time()
                sess['last_active'] = time.time()
                username = sess['user']
                back_from_afk = username.lower() in host_state['afk']
                if back_from_afk:
                    host_state['afk'].discard(username.lower())
            if back_from_afk:
                emit_room_event('back', username, f"{username} is back")
            host_emit({'type': 'typing', 'username': username})
            return send_json(self, 200, {'ok': True})

        if path == '/leave':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            with host_state['lock']:
                sess = host_state['sessions'].pop(session_id, None)
            if sess:
                emit_room_event('leave', sess['user'], f"{sess['user']} has left the chat")
                host_emit({'type': 'userlist', 'users': host_get_users()})
                transfer_ownership_if_needed(sess['user'])
            return send_json(self, 200, {'ok': True})

        if path == '/command':
            return self.handle_command()

        if path == '/bot':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            action = (data.get('action') or '').lower()
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
            if not sess:
                return send_json(self, 401, {'error': 'no session'})
            actor = sess['user']
            actor_role = effective_role(sess.get('original_user', sess['user']))

            if action == 'list':
                # Anyone in the room can see the bot list, but API keys are stripped.
                bots = []
                for bid, b in host_state['bots'].items():
                    bots.append({
                        'id': bid,
                        'name': b['name'],
                        'bio': b.get('bio', ''),
                        'role_prompt': b.get('role_prompt', ''),
                        'avatar': b.get('avatar', ''),
                        'type': b['type'],
                        'provider': b.get('provider', ''),
                        'model': b.get('model', ''),
                        'has_key': bool(b.get('api_key')),
                        'added_by': b.get('added_by', ''),
                    })
                return send_json(self, 200, {'bots': bots})

            # All write actions require owner/dev/mod
            if actor_role not in ('owner', 'dev', 'mod'):
                return send_json(self, 403, {'error': 'Only owner, dev, or mod can manage bots'})

            if action == 'add':
                cfg = data.get('bot') or {}
                name = (cfg.get('name') or '').strip()
                bot_type = (cfg.get('type') or 'ai').lower()
                if not name:
                    return send_json(self, 400, {'error': 'Bot name required'})
                if len(name) > 24:
                    return send_json(self, 400, {'error': 'Bot name too long (max 24)'})
                if name.lower() in RESERVED_ROLE_NAMES:
                    return send_json(self, 400, {'error': f'"{name}" is reserved'})
                for b in host_state['bots'].values():
                    if b['name'].lower() == name.lower():
                        return send_json(self, 409, {'error': 'A bot with that name already exists'})
                if bot_type not in ('ai', 'python'):
                    return send_json(self, 400, {'error': 'type must be "ai" or "python"'})
                bot_id = secrets.token_hex(8)
                bot = {
                    'id': bot_id,
                    'name': name,
                    'bio': (cfg.get('bio') or '')[:240],
                    'role_prompt': (cfg.get('role_prompt') or '')[:4000],
                    'avatar': cfg.get('avatar', ''),
                    'type': bot_type,
                    'added_by': actor,
                    'created_at': time.time(),
                }
                if bot_type == 'ai':
                    provider = (cfg.get('provider') or '').lower()
                    if provider not in (set(AI_PROVIDERS_OPENAI_COMPAT) | {'anthropic', 'gemini'}):
                        return send_json(self, 400, {'error': f'Unknown provider: {provider}'})
                    if not cfg.get('model'):
                        return send_json(self, 400, {'error': 'Model required'})
                    if not cfg.get('api_key'):
                        return send_json(self, 400, {'error': 'API key required'})
                    bot['provider'] = provider
                    bot['model'] = cfg['model'].strip()
                    bot['api_key'] = cfg['api_key']
                else:
                    code = cfg.get('code') or ''
                    if 'respond' not in code:
                        return send_json(self, 400, {'error': 'Python bot must define respond(message, context)'})
                    bot['code'] = code[:20000]
                host_state['bots'][bot_id] = bot
                host_emit({
                    'type': 'system',
                    'text': f'🤖 BOT "{name}" ({bot_type}) added by {actor}. Tag with @{name} to talk to it.',
                })
                return send_json(self, 200, {'ok': True, 'id': bot_id})

            if action == 'remove':
                bid = data.get('id', '')
                if bid in host_state['bots']:
                    name = host_state['bots'][bid]['name']
                    del host_state['bots'][bid]
                    host_emit({'type': 'system', 'text': f'🤖 BOT "{name}" removed by {actor}'})
                    return send_json(self, 200, {'ok': True})
                return send_json(self, 404, {'error': 'No such bot'})

            return send_json(self, 400, {'error': f'Unknown action: {action}'})

        if path == '/theme':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
            if not sess:
                return send_json(self, 401, {'error': 'no session'})
            actor_role = effective_role(sess.get('original_user', sess['user']))
            if actor_role not in ('owner', 'dev', 'mod'):
                return send_json(self, 403, {'error': 'Only owner/dev/mod can change the room theme'})
            theme_in = data.get('theme') or {}
            # Sanitise — only known keys, length-limited
            theme = {}
            bg = (theme_in.get('bg_image') or '').strip()
            if bg and len(bg) < 4096:
                theme['bg_image'] = bg
            try:
                b = float(theme_in.get('brightness', 100))
                theme['brightness'] = max(20.0, min(200.0, b))
            except (TypeError, ValueError):
                theme['brightness'] = 100.0
            try:
                o = float(theme_in.get('opacity', 1.0))
                theme['opacity'] = max(0.0, min(1.0, o))
            except (TypeError, ValueError):
                theme['opacity'] = 1.0
            accent = (theme_in.get('accent') or '').strip()
            if re.fullmatch(r'#[0-9A-Fa-f]{6}', accent):
                theme['accent'] = accent
            host_state['theme'] = theme
            host_emit({'type': 'theme', 'theme': theme})
            return send_json(self, 200, {'ok': True, 'theme': theme})

        if path == '/signal':
            data = read_json_body(self)
            if data is None:
                return send_json(self, 400, {'error': 'Bad request'})
            session_id = data.get('sessionId', '')
            target = (data.get('to') or '').strip()
            signal_type = (data.get('signal_type') or '').strip()
            payload = data.get('payload')
            if not target or not signal_type:
                return send_json(self, 400, {'error': 'to and signal_type required'})
            with host_state['lock']:
                sess = host_state['sessions'].get(session_id)
            if not sess:
                return send_json(self, 401, {'error': 'no session'})
            host_emit({
                'type': 'signal',
                'target': target,
                'from': sess['user'],
                'signal_type': signal_type,
                'payload': payload,
            })
            return send_json(self, 200, {'ok': True})

        self.send_error(404)

    def handle_command(self):
        data = read_json_body(self)
        if data is None:
            return send_json(self, 400, {'error': 'Bad request'})
        session_id = data.get('sessionId', '')
        cmd = (data.get('command') or '').strip().lower()
        args = data.get('args') or []
        with host_state['lock']:
            sess = host_state['sessions'].get(session_id)
        if not sess:
            return send_json(self, 401, {'error': 'no session'})
        actor = sess['user']
        auth_user = sess.get('original_user', sess['user'])
        actor_role = effective_role(auth_user)

        def need_target():
            return (args[0] if args else '').strip()

        def need_duration():
            if len(args) < 2:
                return None
            try:
                return max(1, int(args[1]))
            except (ValueError, TypeError):
                return None

        def is_global_actor():
            return actor_role in ('dev', 'mod')

        def actor_has_priv(priv):
            return priv in user_privileges(auth_user)

        # =================== ban / kick / mute ===================
        if cmd in ('ban', 'kick', 'mute'):
            t = need_target()
            if not t:
                usage = f'Usage: {cmd} <username>' + (' <seconds>' if cmd != 'ban' else '')
                return send_json(self, 400, {'error': usage})
            target_role = effective_role(t)

            # Special "get rekt" snark when owner tries to act on dev/mod.
            if actor_role == 'owner' and target_role in ('mod', 'dev'):
                return send_json(self, 403, {'error': 'get rekt lmao'})

            # Permission check
            if cmd == 'mute':
                # mute is reserved for dev/mod (global) or owner (room).
                # Privileged users with ban/kick CANNOT mute.
                allowed = actor_role in ('owner', 'dev', 'mod')
            else:
                allowed = actor_role in ('owner', 'dev', 'mod') or (
                    actor_role == 'privileged' and actor_has_priv(cmd))
            if not allowed:
                return send_json(self, 403, {'error': f'You do not have permission to {cmd}'})
            if not can_target(actor_role, target_role):
                return send_json(self, 403, {'error': f'Cannot {cmd} {t} (rank protection)'})

            if cmd == 'ban':
                if is_global_actor():
                    broadcast_moderation('ban', t, actor)
                    disconnect_user(t, f'{t} was globally banned by {actor}', actor=actor)
                    return send_json(self, 200, {'ok': True, 'output': f'{t} globally banned (LAN-wide)'})
                host_state['bans'][t.lower()] = {'by': actor, 'ts': time.time()}
                disconnect_user(t, f'{t} was banned from this room by {actor}', actor=actor)
                return send_json(self, 200, {'ok': True, 'output': f'{t} banned from this room'})

            if cmd == 'kick':
                d = need_duration()
                if d is None:
                    return send_json(self, 400, {'error': 'Usage: kick <user> <seconds>'})
                until = time.time() + d
                if is_global_actor():
                    broadcast_moderation('kick', t, actor, until_ts=until)
                    disconnect_user(t, f'{t} was globally kicked by {actor} for {d}s', actor=actor)
                    return send_json(self, 200, {'ok': True, 'output': f'{t} globally kicked for {d}s'})
                host_state['kicks'][t.lower()] = {'by': actor, 'until_ts': until}
                disconnect_user(t, f'{t} was kicked from this room by {actor} for {d}s', actor=actor)
                return send_json(self, 200, {'ok': True, 'output': f'{t} kicked from this room for {d}s'})

            if cmd == 'mute':
                d = need_duration()
                if d is None:
                    return send_json(self, 400, {'error': 'Usage: mute <user> <seconds>'})
                until = time.time() + d
                if is_global_actor():
                    broadcast_moderation('mute', t, actor, until_ts=until)
                    emit_action_text(actor, f'{t} was globally muted by {actor} for {d}s')
                    return send_json(self, 200, {'ok': True, 'output': f'{t} globally muted for {d}s'})
                host_state['mutes'][t.lower()] = {'by': actor, 'until_ts': until}
                emit_action_text(actor, f'{t} was muted in this room by {actor} for {d}s')
                host_emit({'type': 'userlist', 'users': host_get_users()})
                return send_json(self, 200, {'ok': True, 'output': f'{t} muted in this room for {d}s'})

        # =================== unban / unkick / unmute ===================
        if cmd in ('unban', 'unkick', 'unmute'):
            t = need_target()
            if not t:
                return send_json(self, 400, {'error': f'Usage: {cmd} <username>'})
            base_priv = cmd[2:]
            if cmd == 'unmute':
                allowed = actor_role in ('owner', 'dev', 'mod')
            else:
                allowed = actor_role in ('owner', 'dev', 'mod') or (
                    actor_role == 'privileged' and actor_has_priv(base_priv))
            if not allowed:
                return send_json(self, 403, {'error': f'You do not have permission to {cmd}'})
            if is_global_actor():
                broadcast_moderation(cmd, t, actor)
                return send_json(self, 200, {'ok': True, 'output': f'{t}: {cmd} (global)'})
            key = {'unban': 'bans', 'unkick': 'kicks', 'unmute': 'mutes'}[cmd]
            host_state[key].pop(t.lower(), None)
            emit_action_text(actor, f'{t}: {cmd} by {actor}')
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True, 'output': f'{t}: {cmd} (room)'})

        # =================== mod / unmod (DEV ONLY now) ===================
        if cmd in ('mod', 'unmod'):
            if actor_role != 'dev':
                return send_json(self, 403, {'error': 'Only DEV can assign the authentic MOD role'})
            t = need_target()
            if not t:
                return send_json(self, 400, {'error': f'Usage: {cmd} <username>'})
            if effective_role(t) == 'dev':
                return send_json(self, 403, {'error': 'Cannot change dev role'})
            if cmd == 'mod':
                host_state['mods'].add(t.lower())
                emit_action_text(actor, f'{t} is now an authentic [MOD]')
            else:
                host_state['mods'].discard(t.lower())
                emit_action_text(actor, f'{t} is no longer a [MOD]')
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True, 'output': f'{t}: {cmd}'})

        # =================== grant / revoke direct privilege (owner or dev) ===================
        if cmd in ('grant', 'revoke'):
            if actor_role not in ('owner', 'dev'):
                return send_json(self, 403, {'error': 'Only owner or dev can grant/revoke privileges'})
            t = need_target()
            priv = (args[1] if len(args) > 1 else '').lower()
            if not t or priv not in GRANTABLE_PRIVILEGES:
                return send_json(self, 400, {'error': f'Usage: {cmd} <username> <ban|kick>'})
            target_role = effective_role(t)
            if target_role in ('owner', 'dev', 'mod'):
                return send_json(self, 403, {'error': f'{t} already has higher authority'})
            key = t.lower()
            with host_state['lock']:
                cur = host_state['privileges'].setdefault(key, set())
                if cmd == 'grant':
                    cur.add(priv)
                else:
                    cur.discard(priv)
                    if not cur:
                        del host_state['privileges'][key]
            emit_action_text(actor,
                f'{actor} {"granted" if cmd == "grant" else "revoked"} {priv} privilege {"to" if cmd == "grant" else "from"} {t}')
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True, 'output': f'{cmd} {priv} -> {t}'})

        # =================== custom role commands ===================
        if cmd == 'role':
            sub = (args[0] if args else '').lower()

            if sub == 'list':
                gr = load_global_roles()
                out = {
                    'room_roles': {n: r.get('privileges', []) for n, r in host_state['room_roles'].items()},
                    'global_roles': {n: r.get('privileges', []) for n, r in gr.get('roles', {}).items()},
                    'my_role': actor_role,
                }
                return send_json(self, 200, {'ok': True, 'output': json.dumps(out, indent=2)})

            if sub in ('create', 'delete', 'assign', 'unassign'):
                if actor_role not in ('owner', 'dev'):
                    return send_json(self, 403, {'error': 'Only owner or dev can manage custom roles'})

            if sub == 'create':
                name = (args[1] if len(args) > 1 else '').strip()
                if not name:
                    return send_json(self, 400, {'error': 'Usage: role create <name> [ban,kick]'})
                if name.lower() in RESERVED_ROLE_NAMES:
                    return send_json(self, 400, {'error': f'"{name}" is reserved (cannot impersonate authentic roles)'})
                privs_raw = args[2] if len(args) > 2 else ''
                privs = [p.strip().lower() for p in privs_raw.split(',') if p.strip()]
                for p in privs:
                    if p not in GRANTABLE_PRIVILEGES:
                        return send_json(self, 400, {'error': f'Invalid privilege "{p}". Allowed: {sorted(GRANTABLE_PRIVILEGES)}'})
                if actor_role == 'dev':
                    with global_lock:
                        d = load_global_roles()
                        d['roles'][name] = {'privileges': privs}
                        save_global_roles(d)
                    broadcast_role_event('role-create', {'name': name, 'privileges': privs})
                    host_emit({'type': 'system', 'text': f'Global role "{name}" created by {actor} ({", ".join(privs) or "no privileges"})'})
                    host_emit({'type': 'userlist', 'users': host_get_users()})
                    return send_json(self, 200, {'ok': True, 'output': f'Global role "{name}" created with [{", ".join(privs)}]'})
                # owner -> room
                host_state['room_roles'][name] = {'privileges': privs}
                host_emit({'type': 'system', 'text': f'Room role "{name}" created by {actor} ({", ".join(privs) or "no privileges"})'})
                host_emit({'type': 'userlist', 'users': host_get_users()})
                return send_json(self, 200, {'ok': True, 'output': f'Room role "{name}" created with [{", ".join(privs)}]'})

            if sub == 'delete':
                name = (args[1] if len(args) > 1 else '').strip()
                if not name:
                    return send_json(self, 400, {'error': 'Usage: role delete <name>'})
                if actor_role == 'dev':
                    with global_lock:
                        d = load_global_roles()
                        d['roles'].pop(name, None)
                        for u in list(d.get('assignments', {}).keys()):
                            if name in d['assignments'][u]:
                                d['assignments'][u] = [r for r in d['assignments'][u] if r != name]
                                if not d['assignments'][u]:
                                    del d['assignments'][u]
                        save_global_roles(d)
                    broadcast_role_event('role-delete', {'name': name})
                    host_emit({'type': 'system', 'text': f'Global role "{name}" deleted by {actor}'})
                    host_emit({'type': 'userlist', 'users': host_get_users()})
                    return send_json(self, 200, {'ok': True, 'output': f'Global role "{name}" deleted'})
                host_state['room_roles'].pop(name, None)
                for u in list(host_state['role_assignments'].keys()):
                    host_state['role_assignments'][u] = [r for r in host_state['role_assignments'][u] if r != name]
                    if not host_state['role_assignments'][u]:
                        del host_state['role_assignments'][u]
                host_emit({'type': 'system', 'text': f'Room role "{name}" deleted by {actor}'})
                host_emit({'type': 'userlist', 'users': host_get_users()})
                return send_json(self, 200, {'ok': True, 'output': f'Room role "{name}" deleted'})

            if sub in ('assign', 'unassign'):
                if len(args) < 3:
                    return send_json(self, 400, {'error': f'Usage: role {sub} <username> <rolename>'})
                target = args[1].strip()
                name = args[2].strip()
                if not target or not name:
                    return send_json(self, 400, {'error': f'Usage: role {sub} <username> <rolename>'})
                target_role = effective_role(target)
                if target_role in ('owner', 'dev', 'mod') and sub == 'assign':
                    return send_json(self, 403, {'error': f'{target} already has higher authority'})
                # Where does this role live?
                gr = load_global_roles()
                in_global = name in gr.get('roles', {})
                in_room = name in host_state['room_roles']
                if not in_global and not in_room:
                    return send_json(self, 404, {'error': f'No such role "{name}"'})
                # Owner cannot assign global roles
                if actor_role == 'owner' and in_global and not in_room:
                    return send_json(self, 403, {'error': f'"{name}" is a global role; only dev can assign'})
                if in_global:
                    with global_lock:
                        d = load_global_roles()
                        lst = d['assignments'].get(target.lower(), [])
                        if sub == 'assign' and name not in lst:
                            lst.append(name)
                        elif sub == 'unassign' and name in lst:
                            lst = [r for r in lst if r != name]
                        if lst:
                            d['assignments'][target.lower()] = lst
                        else:
                            d['assignments'].pop(target.lower(), None)
                        save_global_roles(d)
                    broadcast_role_event(f'role-{sub}', {'name': name, 'user': target})
                else:
                    lst = host_state['role_assignments'].get(target.lower(), [])
                    if sub == 'assign' and name not in lst:
                        lst = list(lst) + [name]
                    elif sub == 'unassign':
                        lst = [r for r in lst if r != name]
                    if lst:
                        host_state['role_assignments'][target.lower()] = lst
                    else:
                        host_state['role_assignments'].pop(target.lower(), None)
                host_emit({'type': 'system', 'text': f'{actor} {sub}ed "{name}" {"to" if sub == "assign" else "from"} {target}'})
                host_emit({'type': 'userlist', 'users': host_get_users()})
                return send_json(self, 200, {'ok': True, 'output': f'{sub} {name} {"->" if sub == "assign" else "from"} {target}'})

            return send_json(self, 400, {'error': 'Usage: role <create|delete|assign|unassign|list> ...'})

        # =================== impersonation (dev/mod only) ===================
        if cmd == 'impersonate':
            if actor_role not in ('dev', 'mod'):
                return send_json(self, 403, {'error': 'Only dev/mod can impersonate'})
            t = need_target()
            if not t:
                return send_json(self, 400, {'error': 'Usage: impersonate <username>'})
            with host_state['lock']:
                old = sess['user']
                sess['user'] = t
            emit_action_text(actor, f'{old} is testing as {t} (impersonation)')
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True, 'output': f'Now impersonating {t}'})

        if cmd == 'unimpersonate':
            if actor_role not in ('dev', 'mod'):
                return send_json(self, 403, {'error': 'Only dev/mod can unimpersonate'})
            with host_state['lock']:
                orig = sess.get('original_user', sess['user'])
                sess['user'] = orig
            emit_action_text(actor, f'Restored to {orig}')
            host_emit({'type': 'userlist', 'users': host_get_users()})
            return send_json(self, 200, {'ok': True, 'output': f'Restored to {orig}'})

        if cmd == 'invisible':
            if actor_role != 'dev':
                return send_json(self, 403, {'error': 'Only dev can toggle invisibility'})
            # Optional arg: 'on' / 'off' / 'toggle'
            arg = (args[0] if args else 'toggle').lower()
            if arg == 'on':   host_state['dev_invisible'] = True
            elif arg == 'off': host_state['dev_invisible'] = False
            else:             host_state['dev_invisible'] = not host_state.get('dev_invisible', True)
            state = 'ON' if host_state['dev_invisible'] else 'OFF'
            return send_json(self, 200, {'ok': True, 'output': f'Dev invisibility is now {state}',
                                          'invisible': host_state['dev_invisible']})

        return send_json(self, 400, {'error': f'Unknown command: {cmd}'})


# ============ BOTS ============
# Each bot lives in host_state['bots'] keyed by bot_id. Shape:
#   {
#     'id': <hex>, 'name': str, 'bio': str, 'role_prompt': str, 'avatar': str,
#     'type': 'ai' | 'python',
#     # AI-only:
#     'provider': 'openai'|'anthropic'|'gemini'|'xai'|'deepseek'|'openrouter',
#     'model': str, 'api_key': str,
#     # Python-only:
#     'code': str,
#     'added_by': str,
#   }
# API keys are kept in memory only — they vanish when the host stops.

AI_PROVIDERS_OPENAI_COMPAT = {
    'openai':     'https://api.openai.com/v1/chat/completions',
    'xai':        'https://api.x.ai/v1/chat/completions',
    'deepseek':   'https://api.deepseek.com/v1/chat/completions',
    'openrouter': 'https://openrouter.ai/api/v1/chat/completions',
}

def _http_json(url, body, headers, timeout=45):
    data = json.dumps(body).encode('utf-8')
    req = urllib.request.Request(url, data=data, headers=headers, method='POST')
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return json.loads(r.read().decode('utf-8'))

def call_openai_compat(url, api_key, model, messages, extra_headers=None):
    headers = {
        'Content-Type': 'application/json',
        'Authorization': f'Bearer {api_key}',
    }
    if extra_headers:
        headers.update(extra_headers)
    resp = _http_json(url, {
        'model': model, 'messages': messages, 'max_tokens': 600,
    }, headers)
    try:
        return resp['choices'][0]['message']['content']
    except (KeyError, IndexError):
        return f"[bot error: malformed response {json.dumps(resp)[:200]}]"

def call_anthropic(api_key, model, system, messages):
    headers = {
        'Content-Type': 'application/json',
        'x-api-key': api_key,
        'anthropic-version': '2023-06-01',
    }
    # Collapse same-role neighbors (Anthropic rejects them)
    cleaned = []
    for m in messages:
        if cleaned and cleaned[-1]['role'] == m['role']:
            cleaned[-1]['content'] += '\n' + m['content']
        else:
            cleaned.append(dict(m))
    resp = _http_json('https://api.anthropic.com/v1/messages', {
        'model': model, 'max_tokens': 600, 'system': system, 'messages': cleaned,
    }, headers)
    try:
        return resp['content'][0]['text']
    except (KeyError, IndexError):
        return f"[bot error: malformed response {json.dumps(resp)[:200]}]"

def call_gemini(api_key, model, system, messages):
    url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key={api_key}'
    contents = []
    for m in messages:
        role = 'user' if m['role'] == 'user' else 'model'
        contents.append({'role': role, 'parts': [{'text': m['content']}]})
    resp = _http_json(url, {
        'systemInstruction': {'parts': [{'text': system}]},
        'contents': contents,
        'generationConfig': {'maxOutputTokens': 600},
    }, {'Content-Type': 'application/json'})
    try:
        return resp['candidates'][0]['content']['parts'][0]['text']
    except (KeyError, IndexError):
        return f"[bot error: malformed response {json.dumps(resp)[:200]}]"

def call_ai_bot(bot, message, sender):
    system_prompt = (
        f"You are {bot['name']}, a chat bot. "
        f"Bio: {bot.get('bio', '')}\n"
        f"Persona / role instructions:\n{bot.get('role_prompt', '')}\n\n"
        f"Keep responses short (1-4 sentences) and stay in character. "
        f"Don't pretend to be a human; you are a bot in this LAN chat."
    )
    # Build last-10 chat history as conversation context
    history = []
    msgs = [e for e in host_state['events'] if e['type'] == 'message'][-10:]
    for m in msgs:
        u = m.get('user') or {}
        if u.get('role') == 'bot' and u.get('username', '').lower() == bot['name'].lower():
            history.append({'role': 'assistant', 'content': m.get('text', '')})
        else:
            history.append({'role': 'user',
                            'content': f"{u.get('username', '?')}: {m.get('text', '')}"})
    history.append({'role': 'user', 'content': f"{sender}: {message}"})

    provider = bot.get('provider', '')
    model = bot.get('model', '')
    api_key = bot.get('api_key', '')
    if not provider or not model or not api_key:
        return "[bot misconfigured: provider/model/api_key missing]"

    if provider == 'anthropic':
        return call_anthropic(api_key, model, system_prompt, history)
    if provider == 'gemini':
        return call_gemini(api_key, model, system_prompt, history)
    if provider in AI_PROVIDERS_OPENAI_COMPAT:
        msgs_for_api = [{'role': 'system', 'content': system_prompt}] + history
        extra = {}
        if provider == 'openrouter':
            extra['HTTP-Referer'] = 'http://localhost:3000'
            extra['X-Title'] = 'Klux Chat Y2K'
        return call_openai_compat(AI_PROVIDERS_OPENAI_COMPAT[provider],
                                  api_key, model, msgs_for_api, extra)
    return f"[unknown provider: {provider}]"

def run_python_bot(code, message, sender, history):
    """Run a Python-coded bot in a subprocess. The code must define respond(message, context).
    Subprocess is killed after 10s; output > 2000 chars is truncated.
    Note: no sandboxing — bot code has full Python access on the host machine.
    """
    harness = (
        "import sys, json, traceback\n"
        "USER_CODE = " + repr(code) + "\n"
        "_g = {'__name__': '__bot__'}\n"
        "try:\n"
        "    exec(compile(USER_CODE, '<bot>', 'exec'), _g)\n"
        "except Exception:\n"
        "    print('__BOT_ERR__' + traceback.format_exc()); sys.exit(0)\n"
        "if 'respond' not in _g:\n"
        "    print('__BOT_ERR__bot code must define respond(message, context)'); sys.exit(0)\n"
        "try:\n"
        "    inp = json.loads(sys.stdin.read() or '{}')\n"
        "    out = _g['respond'](inp.get('message',''), inp.get('context', {}))\n"
        "    print('__BOT_OK__' + str(out)[:2000])\n"
        "except Exception:\n"
        "    print('__BOT_ERR__' + traceback.format_exc())\n"
    )
    with tempfile.NamedTemporaryFile(mode='w', suffix='.py', delete=False, encoding='utf-8') as f:
        f.write(harness)
        path = f.name
    try:
        payload = json.dumps({
            'message': message,
            'context': {'sender': sender, 'history': history},
        }).encode('utf-8')
        result = subprocess.run(
            [sys.executable, path],
            input=payload,
            capture_output=True,
            timeout=10,
        )
        out = (result.stdout or b'').decode('utf-8', errors='replace').strip()
        if out.startswith('__BOT_OK__'):
            return out[len('__BOT_OK__'):]
        if out.startswith('__BOT_ERR__'):
            return f"[bot error]\n{out[len('__BOT_ERR__'):][:600]}"
        if result.returncode != 0:
            return f"[bot crashed: {(result.stderr or b'').decode('utf-8', errors='replace')[:200]}]"
        return out or '[bot produced no output]'
    except subprocess.TimeoutExpired:
        return "[bot timed out after 10s]"
    except Exception as e:
        return f"[bot dispatch error: {e}]"
    finally:
        try: os.unlink(path)
        except OSError: pass

_MENTION_RE = re.compile(r'@([A-Za-z0-9_\-]{1,32})')

def maybe_dispatch_to_bots(text, sender):
    if not text or not host_state.get('bots'):
        return
    mentioned = {m.group(1).lower() for m in _MENTION_RE.finditer(text)}
    if not mentioned:
        return
    by_name = {b['name'].lower(): b for b in host_state['bots'].values()}
    for name in mentioned:
        bot = by_name.get(name)
        if bot:
            threading.Thread(target=_dispatch_to_bot, args=(bot, text, sender), daemon=True).start()

def _dispatch_to_bot(bot, message, sender):
    try:
        if bot['type'] == 'ai':
            reply = call_ai_bot(bot, message, sender)
        elif bot['type'] == 'python':
            msgs = [e for e in host_state['events'] if e['type'] == 'message'][-10:]
            history = [{'user': m['user']['username'], 'text': m['text']} for m in msgs]
            reply = run_python_bot(bot.get('code', ''), message, sender, history)
        else:
            reply = f"[unknown bot type: {bot.get('type')}]"
    except Exception as e:
        reply = f"[bot error: {type(e).__name__}: {e}]"
    if not reply:
        return
    host_emit({
        'type': 'message',
        'user': {
            'username': bot['name'],
            'bio': bot.get('bio', ''),
            'avatar': bot.get('avatar', ''),
            'role': 'bot',
            'status': 'online',
        },
        'text': str(reply)[:2000],
        'image': None,
    })

# ============ BROWSER LAUNCH ============
def launch_browser(url):
    candidates = []
    for var, sub in [
        ('ProgramFiles', r'Google\Chrome\Application\chrome.exe'),
        ('ProgramFiles(x86)', r'Google\Chrome\Application\chrome.exe'),
        ('LOCALAPPDATA', r'Google\Chrome\Application\chrome.exe'),
        ('ProgramFiles', r'Microsoft\Edge\Application\msedge.exe'),
        ('ProgramFiles(x86)', r'Microsoft\Edge\Application\msedge.exe'),
    ]:
        base = os.environ.get(var)
        if base:
            candidates.append(os.path.join(base, sub))
    for p in candidates:
        if os.path.exists(p):
            try:
                subprocess.Popen([p, f'--app={url}', '--start-fullscreen'])
                log(f"[browser] launched: {os.path.basename(p)} app+fullscreen")
                return True
            except Exception as e:
                log(f"[browser] {p} failed: {e}")
    webbrowser.open(url)
    return False


# ============ MAIN ============
def main():
    seed_dev_account()
    threading.Thread(target=discovery_listener, daemon=True).start()
    threading.Thread(target=discovery_pruner, daemon=True).start()
    _login_stop = threading.Event()
    threading.Thread(target=login_announcer, args=(_login_stop,), daemon=True).start()
    threading.Thread(target=login_pruner, args=(_login_stop,), daemon=True).start()
    # Ask LAN peers to send us any accounts they know about (gives the user a
    # populated buddy list after they install on a new device).
    threading.Timer(1.5, broadcast_account_request).start()
    # If we don't yet have a Giphy key, ask any peer that does.
    if not load_giphy_key():
        threading.Timer(2.0, broadcast_giphy_request).start()
    # Refuse to start if another launcher is already bound to UI_PORT.
    # Without this guard Windows' SO_REUSEADDR lets multiple python.exe
    # processes hold the same port simultaneously; the OS round-robins
    # accept() between them and requests randomly hit a stale instance
    # that doesn't have the newest endpoints (HTTP 404 on /api/tuning/*
    # etc). Killing strays manually is annoying — better to fail fast.
    _probe = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    _probe.settimeout(0.4)
    try:
        if _probe.connect_ex(('127.0.0.1', UI_PORT)) == 0:
            print(f"!! Another KluxOS launcher is already running on port {UI_PORT}.")
            print(f"   Open http://localhost:{UI_PORT} in your browser, OR")
            print(f"   stop the other process (Task Manager → end every python.exe)")
            print(f"   and run this script again.")
            sys.exit(1)
    finally:
        try: _probe.close()
        except OSError: pass
    try:
        ui_server = ThreadingHTTPServer(('', UI_PORT), LauncherHandler)
    except OSError as e:
        print(f"!! Could not bind port {UI_PORT}: {e}")
        print(f"   Another process may be holding it. Close every python.exe in")
        print(f"   Task Manager, wait ~30 s, and try again.")
        sys.exit(1)
    url = f"http://localhost:{UI_PORT}"
    print("================================================")
    print(" Klux Chat Y2K  (Python edition)")
    print(f" Open: {url}")
    print(f" LAN : http://{primary_ip()}:{UI_PORT}")
    print(" (Keep this window open while you use the app.)")
    print("================================================")
    if '--no-browser' not in sys.argv:
        threading.Timer(0.8, lambda: launch_browser(url)).start()
    try:
        ui_server.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down...")
        stop_chat_server()
        ui_server.server_close()


if __name__ == '__main__':
    main()
