CUSTOM TOOLBAR / UI ICONS
=========================

This folder comes seeded with pixel-art SVGs the app uses for the toolbar
icons. Replace any of them with your own .png / .gif / .webp / .svg files
if you want a different look — same filenames win.

Recognised filenames:

    paint-brush       ← Theme button        (.svg seeded)
    shield            ← Moderation button   (.svg seeded)
    friends           ← Friends button      (.svg seeded)
    envelope          ← Launcher envelope   (.svg seeded)
    plus              ← Friend "+" button   (.svg seeded)
    logo              ← Boot-splash orb     (.svg seeded)
    foxcalligraphy    ← FoxCalligraphy app  (.svg seeded — pen + fox face)
    juhaneliusshell   ← JuhaneliusShell app (.svg seeded — terminal + fox)
    user-app          ← User profile app    (.svg seeded — generic Aero bust)

Best results at 24×24 or 32×32 (logo at 48×48). The launcher polls
/api/icons on load and falls back to emoji if no file is found, so you
can swap things in and out at any time without restarting.
