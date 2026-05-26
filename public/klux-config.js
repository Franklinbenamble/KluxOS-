// KluxOS — one-line config you edit BEFORE building the .exe.
//
// After you set up your Oracle VM and have a domain pointing at it, change
// the URL below from the placeholder to your real hub URL. Then run
// PyInstaller to build the .exe. Every copy of the app you hand to friends
// will pick up this hub automatically when they choose WAN at the boot
// screen — no pasting needed.
//
// To go back to "friends must paste the URL themselves" just leave the
// placeholder unchanged.

window.KLUX_DEFAULT_HUB = 'https://kluxos.example.com';   // <-- change me

// If you don't have a hub yet, leave the line above as-is. Users will
// be prompted to paste a URL when they pick WAN. Once you do have a hub,
// edit the URL above (one line), rebuild the .exe, give it to friends.
