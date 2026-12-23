# Book Mascot Avatars

Bounce and Bailey the Beaver are talking mascots drawn by Dan McCreary and animated in the browser. Type a line in either demo and press **Speak** to hear it in that mascot’s voice.

| Bounce | Bailey the Beaver |
| --- | --- |
| [![Bounce idling](bounce/preview.gif)](https://realtimevoice.dev/bounce/) | [![Bailey idling](bailey/preview.gif)](https://realtimevoice.dev/bounce/bailey/) |
| [Live demo](https://realtimevoice.dev/bounce/) · [Avatar files](bounce/) · [Vector drawing](bounce/src/art/rest.svg) | [Live demo](https://realtimevoice.dev/bounce/bailey/) · [Avatar files](bailey/) · [Artwork](bailey/src/plate.webp) |

## Save a clip for your site

After generating speech, choose **Download playable HTML**. The file contains the rendered audio, lip-sync timing, avatar, and player. It opens offline and doesn’t call the speech service again. Upload it to your site and embed it with an iframe:

```html
<iframe src="/clips/bailey-clip.html" title="Bailey the Beaver"
        width="480" height="560" loading="lazy"></iframe>
```

Playback starts when the visitor presses **Play**. Keep the attribution and follow the artwork and voice terms when sharing the file.

## Run the recorded examples locally

From the repository root, run `python3 -m http.server 8000`. Open `http://localhost:8000/demo/` for Bounce or `http://localhost:8000/bailey/` for Bailey, and press **Play** on the recorded example. No credentials are needed. This static server does not generate new speech.

For a custom static page, use [player.js](player.js). The [Bounce example](demo/index.html) needs the player, Bounce’s frame and sound assets, and both [the timing JSON](demo/clips/hello.json) and [the audio it names](demo/clips/hello.mp3). Keep the relative paths or set `data-frame`, `data-assets`, and `data-clip` to match your layout. The JSON format is `bounce-clip/1`, with word and phoneme times in milliseconds from the start of the audio.

## Build or integrate an avatar

| Avatar | Source | Rebuild from the repository root |
| --- | --- | --- |
| Bounce | [Build script](bounce/src/build.py) and [vector drawings and animation keys](bounce/src/art/) | `python3 bounce/src/build.py <version>` (use the version in [Bounce’s manifest](bounce/manifest.json) to reproduce the current frame) |
| Bailey | [Build script and sources](bailey/src/) | `python3 bailey/src/build.py` |

Both builds write a `frame.html` and `manifest.json` in their avatar folder. For a Babel3 avatar slot, copy those two files and `voice.wav`, plus Bounce’s `assets/` if installing Bounce. For a custom host, [PROTOCOL.md](PROTOCOL.md) describes the messages that drive the sandboxed iframe.

The live demos use [host.js](host.js) to send text to [the voice server](server/bounce-voice.mjs), which returns audio and, when available, word and phoneme timing. [The voice table](server/voices.json) lists supported voice IDs, including `bounce` and `bailey`; both reference WAVs are checked in. See [the server configuration example](server/.env.example) for credentials and provider settings. The deployment serves the pages and assets separately from that API. Starting the Node server from a checkout alone does not serve the moved avatar files or the shared static player; use the static-server steps above for recorded playback.

## How speech becomes lip-sync

1. **Generate audio.** The shared page code sends `POST /speak?via=api` with text and an avatar voice ID such as `bailey`. The [server](server/bounce-voice.mjs) asks DeepInfra for a WAV using that avatar’s registered voice. [The voice table](server/voices.json) pins each reference sample and registration name. Bailey’s [reference WAV](bailey/voice.wav) is not the WAV generated for each new sentence.
2. **Find when the sounds occur.** The server sends the finished WAV and input text to the Babel3 aligner. It returns words with start and end times and, when available, timed phonemes (speech sounds). For example, in “hi,” `HH` is the opening consonant and `AY` is the vowel. These labels use ARPAbet. Times are milliseconds from the start of that particular recording, not estimates based on the spelling.
3. **Play and animate.** [The live host](host.js) schedules playback and adds its playback start time to those relative offsets. It sends the resulting `timeline` message to the avatar iframe. The avatar maps sound labels to drawn mouth shapes and blends between shapes as the clock advances. See [Bounce’s renderer](bounce/src/build.py), [Bailey’s mouth code](bailey/src/mouth.js), and the [message fields](PROTOCOL.md).

If alignment is unavailable, the WAV still plays. The live page estimates word times from the text and audio duration, and the avatar guesses sounds from the letters. That fallback is approximate. The exported HTML saves the WAV and whichever timings the live page used; replay needs neither service.

## Change Bounce’s gesture cues

On the [Bounce demo](https://realtimevoice.dev/bounce/), open the rule-file editor, edit the JSON array, and press **Apply**. This example uses the existing `think` drawing when Bounce says “hmm” or “wonder”:

```json
[
  { "name": "think", "words": "hmm|wonder", "in": 400, "hold": 1400, "out": 500, "front": "L" }
]
```

- `name` selects a pose that already exists. The editor lists the available names; changing the rule doesn’t draw a new pose.
- `words` is a whole-word pattern. `hmm|wonder` matches either word, not a substring of a longer word.
- `in`, `hold`, and `out` are milliseconds to blend in, hold, and blend back. Optional `front` puts the chosen arm in front of Bounce’s body during the pose.

[The editor](rules.js) sends the array as a `library` message. Bounce validates it and matches rules against the words in the same timeline used for speech. It plays one library gesture at a time, so a cue can wait for a jump or another gesture, or expire before it can play. The source library in [library.json](bounce/src/art/keys/library.json) pairs triggers with pose data; the browser editor changes the cues, not the artwork. Applying the example array replaces the editable library rather than adding one rule to it.

The demo shows the Once.js-style split between a named action and its trigger. The editable file is JSON, not a Once.js program: `rules.js` sends it to Bounce’s player, and the avatar interprets it. Bailey uses the same speech timeline but has a separate [gesture table](bailey/src/gestures.js), not Bounce’s rule editor.

## Example and credits

[The Ice Riddle](https://realtimevoice.dev/bounce/ice-riddle/) uses the same player to present a science lesson with narrated clips.

Character art by Dan McCreary, from [book-mascots](https://github.com/dmccreary/book-mascots). The mascot artwork is [CC BY-NC-SA 4.0](LICENSE-ART); the code is [Apache-2.0](LICENSE-CODE). See each avatar’s folder for its source and credits.
