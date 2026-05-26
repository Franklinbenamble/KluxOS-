"""KluxOS — Cloudflare Tunnel wrapper.

Lets the dev expose this device's app.py to the public internet without any
port forwarding. Used by JuhaneliusShell's `host` command and the
`/api/host/*` endpoints in app.py.

Two modes:

  * Quick tunnel (default): `cloudflared tunnel --url localhost:3000` →
    ephemeral *.trycloudflare.com URL that changes every restart.

  * Named tunnel (recommended once you own a domain): once you've run the
    one-time setup --

        cloudflared tunnel login
        cloudflared tunnel create kluxos
        cloudflared tunnel route dns kluxos klux.yourdomain.tld

    -- run `host configure <tunnel-name> <https://your.domain.tld>` once in
    JuhaneliusShell. It writes data/host_config.json. From then on every
    `host start` runs `cloudflared tunnel run <name>` and uses your stable
    domain URL (no rebuilding the .exe when you reboot).

cloudflared.exe is bundled into the .exe by build-exe.bat. In a dev checkout
the binary sits next to app.py (download it once with build-exe.bat or grab
it manually from https://github.com/cloudflare/cloudflared/releases).
"""
import json
import os
import re
import sys
import subprocess
import threading
import time

_CF_URL_RX = re.compile(rb'https://[a-z0-9\-]+\.trycloudflare\.com')


class _State:
    def __init__(self):
        self.proc = None
        self.url = None
        self.started_at = 0.0
        self.last_error = None
        self.exe_path = None
        self.lock = threading.Lock()


STATE = _State()


def _find_cloudflared():
    candidates = []
    if getattr(sys, 'frozen', False) and hasattr(sys, '_MEIPASS'):
        candidates.append(os.path.join(sys._MEIPASS, 'cloudflared.exe'))
        candidates.append(os.path.join(
            os.path.dirname(os.path.abspath(sys.executable)), 'cloudflared.exe'))
    here = os.path.dirname(os.path.abspath(__file__))
    candidates.append(os.path.join(here, 'cloudflared.exe'))
    candidates.append(os.path.join(here, 'cloudflared'))
    for c in candidates:
        if os.path.isfile(c):
            return c
    return None


def _reader():
    p = STATE.proc
    if not p or not p.stdout:
        return
    # Buffer up the most recent lines so we can surface a useful error if
    # cloudflared exits early (e.g. "no such tunnel: kluxos").
    tail = []
    try:
        for line in iter(p.stdout.readline, b''):
            if not line:
                break
            tail.append(line)
            if len(tail) > 30:
                tail.pop(0)
            m = _CF_URL_RX.search(line)
            if m and not STATE.url:
                STATE.url = m.group(0).decode('utf-8', 'replace')
    except Exception as e:
        STATE.last_error = str(e)
    # On exit, stash the last few lines so callers can see *why*.
    if tail and not STATE.last_error:
        try:
            STATE.last_error = b''.join(tail[-5:]).decode('utf-8', 'replace').strip()
        except Exception:
            pass


def _config_path():
    """Path to the host-mode config file. Lives next to app.py (frozen .exe
    case uses the writable dir, not _MEIPASS) so it persists across restarts."""
    if getattr(sys, 'frozen', False):
        base = os.path.dirname(os.path.abspath(sys.executable))
    else:
        base = os.path.dirname(os.path.abspath(__file__))
    return os.path.join(base, 'data', 'host_config.json')


def load_config():
    try:
        with open(_config_path(), 'r', encoding='utf-8') as f:
            return json.load(f) or {}
    except Exception:
        return {}


def save_config(cfg):
    p = _config_path()
    try:
        os.makedirs(os.path.dirname(p), exist_ok=True)
        tmp = p + '.tmp'
        with open(tmp, 'w', encoding='utf-8') as f:
            json.dump(cfg, f, indent=2)
        os.replace(tmp, p)
        return True
    except Exception as e:
        return False


def configure(tunnel_name, public_url):
    """Save the named-tunnel config. Returns dict with ok/error."""
    name = (tunnel_name or '').strip()
    url  = (public_url  or '').strip()
    if not name:
        return {'ok': False, 'error': 'tunnel name required'}
    if not re.match(r'^https?://.+', url):
        return {'ok': False, 'error': 'public_url must start with http(s)://'}
    cfg = load_config()
    cfg['mode']   = 'named'
    cfg['tunnel'] = name
    cfg['url']    = url.rstrip('/')
    cfg['saved_at'] = time.time()
    if not save_config(cfg):
        return {'ok': False, 'error': 'could not write host_config.json'}
    return {'ok': True, 'mode': 'named', 'tunnel': name, 'url': cfg['url']}


def unconfigure():
    """Drop back to quick-tunnel mode."""
    cfg = load_config()
    cfg.pop('mode', None); cfg.pop('tunnel', None); cfg.pop('url', None)
    save_config(cfg)
    return {'ok': True}


def start(port=3000, timeout_sec=25):
    """Start a tunnel. If a named tunnel is configured (host configure),
    runs `cloudflared tunnel run <name>` and returns the stable URL.
    Otherwise spins up a quick tunnel and returns the random
    *.trycloudflare.com URL."""
    with STATE.lock:
        if STATE.proc and STATE.proc.poll() is None:
            return {'ok': True, 'already_running': True, 'url': STATE.url}
        exe = _find_cloudflared() or 'cloudflared'
        STATE.exe_path = exe
        STATE.url = None
        STATE.last_error = None
        STATE.started_at = time.time()
        creationflags = 0
        if os.name == 'nt':
            creationflags = getattr(subprocess, 'CREATE_NO_WINDOW', 0)

        cfg = load_config()
        named = cfg.get('mode') == 'named' and cfg.get('tunnel') and cfg.get('url')

        if named:
            args = [exe, 'tunnel', '--no-autoupdate', 'run', cfg['tunnel']]
        else:
            args = [exe, 'tunnel', '--no-autoupdate', '--url',
                    f'http://localhost:{port}']
        try:
            STATE.proc = subprocess.Popen(
                args,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                creationflags=creationflags,
            )
        except FileNotFoundError:
            STATE.last_error = (
                'cloudflared not found — place cloudflared.exe next to app.py '
                'or rebuild the .exe with build-exe.bat')
            return {'ok': False, 'error': STATE.last_error}
        except Exception as e:
            STATE.last_error = f'failed to launch cloudflared: {e}'
            return {'ok': False, 'error': STATE.last_error}
        threading.Thread(target=_reader, daemon=True).start()

        if named:
            # Named tunnels don't print the URL — we already know it.
            STATE.url = cfg['url']

    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        if STATE.url:
            # For quick tunnels we got the URL out of stdout; for named we
            # set it from config. Either way it's ready to return — but for
            # named tunnels, give cloudflared a beat to actually register
            # the connection before claiming success.
            if named:
                # Wait a moment for the proc to settle; if it died, surface that.
                time.sleep(0.6)
                if STATE.proc and STATE.proc.poll() is not None:
                    return {'ok': False,
                            'error': STATE.last_error or
                                'cloudflared exited early — check the tunnel name and that you ran '
                                '`cloudflared tunnel login` + created it'}
            return {'ok': True, 'url': STATE.url,
                    'mode': 'named' if named else 'quick'}
        if STATE.proc and STATE.proc.poll() is not None:
            return {'ok': False,
                    'error': STATE.last_error or 'cloudflared exited early'}
        time.sleep(0.15)
    return {'ok': False, 'error': 'timed out waiting for tunnel URL'}


def stop():
    with STATE.lock:
        url = STATE.url
        if STATE.proc and STATE.proc.poll() is None:
            try:
                STATE.proc.terminate()
                try:
                    STATE.proc.wait(timeout=3)
                except Exception:
                    STATE.proc.kill()
            except Exception:
                pass
        STATE.proc = None
        STATE.url = None
        return {'ok': True, 'stopped_url': url}


def status():
    running = bool(STATE.proc and STATE.proc.poll() is None)
    cfg = load_config()
    return {
        'running': running,
        'url': STATE.url,
        'started_at': STATE.started_at,
        'last_error': STATE.last_error,
        'exe_path': STATE.exe_path,
        'mode': cfg.get('mode') or 'quick',
        'configured_tunnel': cfg.get('tunnel') or None,
        'configured_url':    cfg.get('url')    or None,
    }
