# Book Mascot Avatars

Bounce and Bailey the Beaver are talking mascots drawn by Dan McCreary and animated in the browser. Type a line in either demo and press **Speak** to hear it in that mascot’s voice.

| Bounce | Bailey the Beaver |
| --- | --- |
| [![Bounce idling](bounce/preview.gif)](https://realtimevoice.dev/bounce/) | [![Bailey idling](bailey/preview.gif)](https://realtimevoice.dev/bounce/?avatar=bailey) |
| [Live demo](https://realtimevoice.dev/bounce/) · [Avatar files](bounce/) · [Vector drawing](bounce/src/art/rest.svg) | [Live demo](https://realtimevoice.dev/bounce/?avatar=bailey) · [Avatar files](bailey/) · [Artwork](bailey/src/plate.webp) |

## Choose how to generate speech

| Where | What you can do |
| --- | --- |
| Shared demo | Pick Bounce or Bailey, type a line, edit the gesture JSON, and download a playable HTML clip. Hosted speech works for both voices; Bounce also has a browser-only WebGPU option. |
| Local batch | Generate any number of clips from a JSON manifest using CPU Chatterbox Turbo and local phoneme alignment. Both mascots use their own voice references. The first run downloads models; no hosted speech calls are needed. |
| Exported HTML | Play a saved clip offline or embed it in a site. The file contains the voice, timing, gesture map, avatar, and player. No new synthesis on replay. |

## Save a clip for your site

After generating speech, choose **Download playable HTML**. The file contains the rendered audio, lip-sync timing, avatar, and player. It opens offline and doesn’t call the speech service again. Upload it to your site and embed it with an iframe:

```html
<iframe src="/clips/bailey-clip.html" title="Bailey the Beaver"
        width="480" height="560" loading="lazy"></iframe>
```

Playback starts when the visitor presses **Play**. Keep the attribution and follow the artwork and voice terms when sharing the file.

## Run the recorded examples locally

From the repository root, run `python3 -m http.server 8000`. Open `http://localhost:8000/`, choose a mascot, and expand **Play a recorded example**. No credentials are needed. This static server does not generate new speech.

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

## Map words to gestures and export in batches

On either live demo, edit the gesture JSON, press **Apply**, then speak a line with a trigger word. A rule pairs `name` (an existing pose) with `words` (whole words separated by `|`). For example, `{"name":"wide","words":"dam"}` makes Bailey spread his arms when he says “dam”. Both demos and the batch exporter use the same rule interpreter. The editors show every word-triggered gesture in the default JSON. Use `[]` to turn off those cues without losing automatic motion such as blinking, breathing, and subtle head movement.

To render several clips without a speech service, run `bash tools/batch-export.sh tools/batch-example.json ./exported-clips`. The script generates voices with Chatterbox Turbo and aligns the phonemes locally, or packages existing recordings. Each output is a standalone HTML file. The [local batch guide](tools/BATCH-EXPORT.md) walks through setup and the first run. The [illustrated instruction reference](INSTRUCTIONS.md) documents all manifest and rule fields, available poses, and how audio timings drive the animation.

## Example and credits

[The Ice Riddle](https://realtimevoice.dev/bounce/ice-riddle/) uses the same player to present a science lesson with narrated clips.

Character art by Dan McCreary, from [book-mascots](https://github.com/dmccreary/book-mascots). The mascot artwork is [CC BY-NC-SA 4.0](LICENSE-ART); the code is [Apache-2.0](LICENSE-CODE). See each avatar’s folder for its source and credits.
