SOUND PACK
==========

Drop audio files in this folder to give Klux Messenger that authentic
2006-era buzz. Supported formats: .mp3, .wav, .ogg, .m4a, .webm

Filenames the app looks for (any extension is fine):

    message.mp3        played when someone else sends a message
    mention.mp3        played when someone @mentions you
    nudge.mp3          played when nudged or when you send a nudge
    incoming-call.mp3  ringtone when someone is calling you
    login.mp3          played on successful sign-in (launcher)
    logout.mp3         played on sign-out (launcher)
    send.mp3           played when YOU send a message (optional)

Files are auto-discovered on launch via /api/sounds. Any missing key
silently does nothing — no errors, no console spam. Reload the browser
tab after dropping new files so the launcher re-scans.

Suggestion: track down the classic MSN Messenger / Yahoo! Messenger
sound packs from archive.org for the most authentic experience.
