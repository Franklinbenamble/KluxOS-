# -*- mode: python ; coding: utf-8 -*-


a = Analysis(
    ['app.py'],
    pathex=[],
    binaries=[],
    datas=[
        ('public', 'public'),
        ('icons', 'icons'),
        ('defaults', 'defaults'),
        ('sounds', 'sounds'),
        ('wallpaperdefault', 'wallpaperdefault'),
        # `data/` is intentionally NOT bundled — that's where each user's
        # local accounts + uploads land at runtime. PyInstaller would otherwise
        # bake whatever's in your dev folder into the .exe, leaking your
        # accounts to everyone you give the .exe to.
    ],
    hiddenimports=[],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    a.binaries,
    a.datas,
    [],
    name='KluxChat',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    upx_exclude=[],
    runtime_tmpdir=None,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
)
