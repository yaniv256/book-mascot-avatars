# Bailey the Beaver

![Bailey in motion](preview.gif)

[Try Bailey live](https://realtimevoice.dev/bounce/?avatar=bailey) · [Artwork](src/plate.webp)

Bailey is the mascot of Dan McCreary's free online *Ecology* textbook. This is Dan's own drawing, made to talk: the mouth, the eyelids and the gestures are drawn live in the browser. He uses the same messages (`../PROTOCOL.md`) and the same web player (`../player.js`) as Bounce.

See him: serve the repo folder (`python3 -m http.server`) and open `/?avatar=bailey`, then expand **Play a recorded example**.

## What he does

- **Talks** with ten mouth shapes, chosen by the times of the sounds. His front teeth stay still, because they belong to the upper lip.
- **Raises an open hand** on *hi, hello, hey, question, questions, goodbye, bye*.
- **Puts his hands on his hips** on *ready, sure, proud, strong, dam, dams*.
- **Opens his arms**, eyes laughing, on *everything, everyone, connected, whole, world, huge, amazing, welcome*.
- **Hops** on *hop* or *jump*, and **smiles** on *happy*, *glad*, or *laugh*. Blinking, breathing, subtle head tilt, and nods on stressed syllables are automatic.

The word lists above are defaults. Edit them in the shared demo or pass the same JSON to a local batch. See the [illustrated instruction reference](../INSTRUCTIONS.md).

One gesture plays at a time. A trigger word spoken during another gesture is skipped, so leave about three seconds between two of them.

Not there yet: the tail doesn't move, and he has one view, from the front.

## Files

| Path | What it is |
|---|---|
| `frame.html` | The whole avatar, one self-contained page. Built, not edited by hand. |
| `manifest.json` | Name, version, credit, licence, and a sha256 for `frame.html` and `voice.wav`. |
| `voice.wav` | A 10 s sample of his voice, for voice cloning. It is the sound of a clip generated with Seedance 2.5 from the drawing. |
| `clips/hello.*` | The sample clip. Its word times come from Whisper; the sounds are spread evenly inside each word. |
| `src/plate.webp` | Dan's drawing with the mouth painted out. |
| `src/mouth.js` | The mouth shapes, the eyelids, and how the picture is put together. |
| `src/gestures.js`, `src/torso.json` | Arm poses and their animation. Editable triggers are defined by the shared gesture runtime. |
| `src/live.js` | Reads the host's messages and decides what he does when. Holds the version. |
| `src/build.py` | `python3 bailey/src/build.py` rebuilds `frame.html` and `manifest.json`. |

To install him in a Babel3 daemon, copy `frame.html`, `manifest.json` and `voice.wav` to `~/.b3/plugins/avatars/bailey/`.

## Credit and licence

Character and drawing: **Dan McCreary** ([book-mascots](https://github.com/dmccreary/book-mascots), CC BY-NC-SA 4.0). The same split as for Bounce applies:

- **Artwork**, CC BY-NC-SA 4.0 (`../LICENSE-ART`): the drawing, the mouth, eyelid and arm shapes, and the voice sample.
- **Code**, Apache-2.0 (`../LICENSE-CODE`): the logic in `src/*.js` and `src/build.py`, and the same code inside `frame.html`.
