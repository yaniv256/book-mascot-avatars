# Bounce

Bounce is a talking avatar: a cartoon ball with arms, sneakers and a headband, drawn as vectors and animated live in the browser while he speaks. He is the mascot Dan McCreary drew for his free online textbooks, traced shape by shape into a face that moves with its voice.

**Try him live: https://realtimevoice.dev/bounce/** (deployed automatically from `main`).

- His mouth takes one of nine drawn shapes for each sound, timed from the speech's phoneme times.
- He blinks, glances around, and bounces as in his reference clip, with a landing sound.
- A few gestures fire on words (a hand to his chin on "hmm", both arms up on "whoa", a sideways point on "there"), rationed so he does not flail; he pushes the blue dots beside him when idle.

Nothing here is a video. One short reference clip was generated once and used only to trace from; everything you see is drawn live.

This repo also holds a second avatar, **Bailey the Beaver**, the mascot of Dan's *Ecology* textbook: see [`bailey/`](bailey/).

## Files

| File | What it is |
|---|---|
| `frame.html` | The whole avatar: one self-contained page (vector shapes, motion, triggers). |
| `index.html`, `host.js`, `rules.js`, `device.js` | The live page: speak box, voice sources, gesture-rule editor, on-device voice. |
| `server/bounce-voice.mjs` | The voice server behind the API source (Node 20+, no dependencies). |
| `manifest.json` | Name, version, features, credit, licence, and a sha256 for every file. |
| `player.js` | A host for ordinary web pages: plays a clip and makes him talk (Apache-2.0). |
| `tools/make-clip.py` | Makes a clip (audio + phoneme timeline) offline with the Kokoro voice. |
| `demo/` | A static page showing the player, with a sample clip. |
| `bailey/` | Bailey the Beaver, a second avatar for the same player and protocol, with his own page and sources. |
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

## What he does

- **Talks** with lip-synced mouth shapes, and **smiles** on happy words (happy, glad, fun, love, smile, laugh): the grin opens and the cheeks rise in an arc around the corners of his mouth.
- **Pushes his dots** on *push*, *poke*, *nudge* or *boop*: he leans away, his arm comes out from behind his ball, the palm presses the nearest dot, three red strokes flash with the spring sound, and the trail flies out and springs back.
- **Dribbles** on *dribble* or *basketball*: he lifts the nearest dot up by his face, looks at it, bounces it twice with a splash on the floor, catches it and puts it back.
- Jumps at the start of every reply, blinks, looks around, and gestures (point, raise, side) on matching words.

## Using him

`frame.html` speaks the `b3plugin/0` message protocol used by Babel3 avatar slots: the host page loads it in a sandboxed iframe and posts the speech timeline (words and phoneme times) to it. To install in a Babel3 daemon, copy this folder to `~/.b3/plugins/avatars/bounce/` and pick "Bounce" in the avatar menu.

To use him elsewhere, load `frame.html` in an iframe and post it the same messages: `PROTOCOL.md` lists them, and `host.html` is a working plain page that drives him with no server and no Babel3.

## Giving him a voice

The live page (`index.html`) offers three sources for his speech and its lip-sync times:

- **API** (live): speech from DeepInfra (Chatterbox Turbo, his voice cloned from `voice.wav`), word and phoneme times from Babel3's
  alignment API, both called by `server/bounce-voice.mjs`. The server needs a DeepInfra key and a Babel3 API secret (`b3sk_...`,
  scoped to `voice:alignments`, with its own spending limit), read from `server/.env` (see `server/.env.example`).
  **Per-avatar voices:** `POST /speak {text, voice}` speaks in any of the 13 Babel3 avatar voices (`bounce`, `botanist`, `comedian`, `editor`,
  `firefighter`, `gamedev`, `listener`, `mathematician`, `philosopher`, `poet`, `professor`, `singer`, `violinist`; default `bounce`),
  pinned with their avatar ids, sample hashes and DeepInfra voice names from Babel3's avatar library (release 168) in `server/voices.json`.
  The samples are registered at DeepInfra offline (`tools/register-voices.mjs <samples dir>`; the samples are not public and are not in
  this repo); the server only finds each id by its pinned name and caches it in `server/.voice-ids/`. Unknown voice: 400 `unknown_voice`;
  voice not registered in the account: 503 `voice_unavailable` (never another voice instead); speech that fails upstream: 503 `voice_unavailable` too.
  **References must be over 5 s:** DeepInfra's Chatterbox Turbo answers 'inference error' for a reference shorter than 5 s. Four samples
  (professor, singer, listener, editor) are 3.7-4.6 s, so they are registered as the sample repeated twice with 0.25 s of silence between
  (`"reference": "sample x2 ..."` and a `-x2` name in `server/voices.json`; `sample_sha256` stays the original's). The register tool
  uses `<dir>/x2/<voice>.wav` if present or builds the doubled WAV itself, after checking the original's hash.
- **This device** (`device.js`): both run in the visitor's browser, nothing leaves it. Chatterbox Turbo as ONNX on WebGPU (about
  500 MB, downloaded once) and a wasm forced aligner, from Babel3's open-source browser code (`vendor/babel3/`, Apache-2.0, unmodified).
  Needs Chrome or Edge with WebGPU; the first sentence is slow.
- **Our host**: speech and times from a GPU speech server you run yourself (`BOUNCE_VOICE=local`, `BOUNCE_LOCAL_URL`; it answers
  `POST /speak {text}` with the wav and word/phoneme times), no outside services. Works today on a GPU machine (tested 12-18: a sentence
  in ~1-2 s, every word aligned); not offered on the public page, whose server has no GPU.

Each server says which sources it offers (`BOUNCE_SOURCES=api,host`) and why one is off (`BOUNCE_OFF_HOST=...`): the page asks
`GET health` and switches the choices on or explains them. On the API source the page reports each generation's cost in cents
(speech at DeepInfra's list price per character; lip sync is the charge Babel3's alignment API reports for that job).

To run the server yourself:

    cp server/.env.example server/.env    # fill it in; never commit it
    node server/bounce-voice.mjs          # serves the page and POST /speak?via=api|host on 127.0.0.1:8787

To show a local server to yourself from anywhere through a Babel3 agent: start that agent's daemon with
`b3 start --app-port 8787` and open `https://hey-code.ai/app/a/<agent>/index.html` while logged in (only the owner gets in).

With no voice at all, the page moves his mouth to made-up times, silently. `rules.js` lets a visitor edit the word-to-gesture
rules (`src/art/keys/library.json`, without the drawings) and try them live.

### On an ordinary web page

Live demo: https://realtimevoice.dev/bounce/demo/ (published by the deploy workflow together with `player.js`).

`player.js` is that host for a plain static page (a MkDocs book, GitHub Pages), with no server and no daemon. Copy `frame.html`, `player.js` and `assets/` together, then:

```html
<script src="player.js" defer></script>
<div class="bounce-player" data-clip="clips/hello.json"></div>
```

It shows Bounce with **Play** and **Mute** buttons and the words as captions, the spoken word highlighted. Nothing plays, and no sound effect sounds, until the reader presses Play. `demo/index.html` is a working example; serve the repo folder (for example `python3 -m http.server`) and open `/demo/`.

A clip is an audio file plus a JSON timeline (format `bounce-clip/1`: words with phoneme times, in ms from the start of the audio). Make one offline, for free, with the open-source Kokoro voice:

```bash
conda activate tts   # python 3.11 with: pip install "numpy<2" "torch==2.2.2" kokoro soundfile
python tools/make-clip.py "Hi! I'm Bounce." demo/clips/hello
```

That writes `demo/clips/hello.mp3` and `demo/clips/hello.json`. `ffmpeg` must be on the PATH.

## The Ice Riddle

https://realtimevoice.dev/bounce/ice-riddle/ — a short science riddle for Science is WEIRD, in the shape of its lessons
(a riddle, hints given as metaphors, an ending that turns the idea upside down): why does ice float? A character asks the
riddle and gives three hints; the second hint brings in a water-molecule simulation with a temperature slider
(`ice-riddle/sim/`, Tomas's sim, a cartoon, not to scale). A picker offers 13 characters (Bounce and 12 portraits), and
each speaks the lesson in its own voice. The lines are scripted and pre-recorded (`ice-riddle/clips/<voice>/`, made through
this repo's voice server, `POST /bounce/speak {text, voice}`); A question box (typed, or spoken through the
browser's speech recognition) asks a hosted AI tutor (Qwen), which answers in the picked character's voice and can move the
simulation; the box hides itself when that service is down, and the footer says which state you are in. First load is about 0.5 MB; a face downloads when picked.
Published by the same CI deploy as this page.

Credits: Bounce by Dan McCreary, art CC BY-NC-SA 4.0 (see LICENSE-ART). The 12 other portraits (Babel3 avatar library,
`ice-riddle/avatars/`) are Apache-2.0, each credited on the page when picked. Page by Zara (an AI) and Yaniv.

## Credit and licence

Two licences, for two kinds of content:

- **The artwork** (the character's drawing as traced into the vector shapes, the mouth shapes and poses, the voice sample and the sound effects) is a derivative of Dan McCreary's drawing ([github.com/dmccreary/book-mascots](https://github.com/dmccreary/book-mascots), CC BY-NC-SA 4.0) and is shared under the same licence, **CC BY-NC-SA 4.0** (`LICENSE-ART`): non-commercial use, with credit, and derivatives under the same licence.
- **The code** (the player, timing, motion and protocol logic in `frame.html`) is **Apache-2.0** (`LICENSE-CODE`), free for any use including commercial. It is not covered by the artwork's non-commercial terms.

Character and drawing: **Dan McCreary**.
