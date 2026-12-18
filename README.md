# Bounce

Bounce is a talking avatar: a cartoon ball with arms, sneakers and a headband, drawn as vectors and animated live in the browser while he speaks. He is the mascot Dan McCreary drew for his free online textbooks, traced shape by shape into a face that moves with its voice.

**Try him live: https://realtimevoice.dev/bounce/** (deployed automatically from `main`).

- His mouth takes one of nine drawn shapes for each sound, timed from the speech's phoneme times.
- He blinks, glances around, and bounces as in his reference clip, with a landing sound.
- A few gestures fire on words (a hand to his chin on "hmm", both arms up on "whoa", a sideways point on "there"), rationed so he does not flail; he pushes the blue dots beside him when idle.

Nothing here is a video. One short reference clip was generated once and used only to trace from; everything you see is drawn live.

## Files

| File | What it is |
|---|---|
| `frame.html` | The whole avatar: one self-contained page (vector shapes, motion, triggers). |
| `manifest.json` | Name, version, features, credit, licence, and a sha256 for every file. |
| `voice.wav` | A 9 s sample of his voice, for voice cloning (e.g. Chatterbox Turbo). |
| `assets/*.wav` | His sound effects: landings and the springy dots. |
| `LICENSE-ART` | CC BY-NC-SA 4.0, for the artwork. |
| `LICENSE-CODE` | Apache-2.0, for the code. |

## Sources: frame.html is built, not hand-edited

| Path | What it is |
|---|---|
| `src/art/rest.svg` | His resting drawing: the vector shapes traced by hand over the clip. |
| `src/art/keys/keys.json` | The nine mouth shapes, each a second drawing of the mouth's shapes with the same point counts. |
| `src/art/keys/blink.json`, `poses.json`, `body-rest.json` | Closed eyes; the jump's body poses; which shape is which part. |
| `src/art/keys/gesture-*.json`, `library.json` | Each gesture as a second drawing of the arm shapes, and the words that trigger it. |
| `src/art/clip-ball.json` | The ball's centre per frame of the reference clip: the height of his jump. |
| `src/player.html` | The player: the page, its styles and all the motion, mouth, gesture, jump and sound code, with `{{name}}` slots for the data. |
| `src/build.py` | Fills the slots from the drawings above and writes `frame.html` (and `manifest.json`): `python3 src/build.py <version>`. |

Rebuilding from `src/` reproduces the published `frame.html` byte for byte. The player is its own file now (`src/player.html`); the next step is to read gestures from Once.js trigger rules instead of
hand-written code, then move the player into its own Apache-2.0 repo that this one brings in.

## Using him

`frame.html` speaks the `b3plugin/0` message protocol used by Babel3 avatar slots: the host page loads it in a sandboxed iframe and posts the speech timeline (words and phoneme times) to it. To install in a Babel3 daemon, copy this folder to `~/.b3/plugins/avatars/bounce/` and pick "Bounce" in the avatar menu.

To use him elsewhere, load `frame.html` in an iframe and post it the same messages: `PROTOCOL.md` lists them, and `host.html` is a working plain page that drives him with no server and no Babel3.

## Giving him a voice

`host.html` alone moves his mouth to made-up times, silently. With `server/bounce-voice.mjs` behind it (Node 20+, no dependencies),
Speak gets real speech in his voice and its measured word and phoneme times:

    cp server/.env.example server/.env    # fill it in; never commit it
    node server/bounce-voice.mjs          # serves this folder and POST /speak on 127.0.0.1:8787

Two ways to make the speech, set by `BOUNCE_VOICE`:
- `hosted`: speech from DeepInfra (Chatterbox Turbo, his voice cloned from `voice.wav`), times from the Babel3 voice API's aligner.
  Needs a DeepInfra key and a Babel3 API secret; Babel3's API secrets are not released yet.
- `local`: a speech server on your own GPU that returns both (Chatterbox Turbo + a forced aligner).
A third way, planned: both on the visitor's own device (Chatterbox Turbo ONNX and a wasm aligner in the browser, as Babel3's
open-source page does), with no server at all.

## Credit and licence

Two licences, for two kinds of content:

- **The artwork** (the character's drawing as traced into the vector shapes, the mouth shapes and poses, the voice sample and the sound effects) is a derivative of Dan McCreary's drawing ([github.com/dmccreary/book-mascots](https://github.com/dmccreary/book-mascots), CC BY-NC-SA 4.0) and is shared under the same licence, **CC BY-NC-SA 4.0** (`LICENSE-ART`): non-commercial use, with credit, and derivatives under the same licence.
- **The code** (the player, timing, motion and protocol logic in `frame.html`) is **Apache-2.0** (`LICENSE-CODE`), free for any use including commercial. It is not covered by the artwork's non-commercial terms.

Character and drawing: **Dan McCreary**.
