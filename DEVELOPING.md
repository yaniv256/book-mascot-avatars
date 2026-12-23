# Develop or integrate a mascot

Bounce lives in [bounce/](bounce/), Bailey in [bailey/](bailey/). Both avatar frames embed the shared [gesture interpreter](gesture-runtime.js). The shared demo is [index.html](index.html); [host.js](host.js) drives live speech and [player.js](player.js) plays saved clips.

## Rebuild an avatar

Run from the repository root:

- Bounce: `python3 bounce/src/build.py <version>`; use the version in [its manifest](bounce/manifest.json) to rebuild the current frame.
- Bailey: `python3 bailey/src/build.py`.

Each build writes the avatar's `frame.html` and `manifest.json`. If installing in Babel3, copy those files and `voice.wav` into the corresponding avatar slot; include `bounce/assets/` for Bounce. For a custom iframe host, see the [message protocol](PROTOCOL.md).

## Speech backends

The hosted demo can request audio from the [voice server](server/bounce-voice.mjs), which uses hosted speech and alignment services. [The voice table](server/voices.json) pins each avatar’s registered voice. Bounce also supports browser WebGPU speech. The [local demo server](tools/local-demo.py) and [batch exporter](tools/batch-export.py) share the CPU Chatterbox Turbo and PocketSphinx path. The local server binds to loopback, serves only the demo assets it needs, and doesn’t serve as a public deployment.

The aligner gives word and phoneme times relative to the recording. The host converts these to its playback clock and sends a timeline to the iframe. The avatar selects mouth drawings from the phonemes and cues gestures from timed words. If hosted alignment is unavailable, the live host uses approximate timing instead. See the [instruction reference](INSTRUCTIONS.md) for the exact clip and gesture fields.
