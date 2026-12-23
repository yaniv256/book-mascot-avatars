# Book Mascot Avatars

Make Bounce or Bailey say a line for your lesson, give a word its own gesture, and save the result as a playable web page.

| Bounce | Bailey the Beaver |
| --- | --- |
| [![Bounce idling](bounce/preview.gif)](https://realtimevoice.dev/bounce/) | [![Bailey idling](bailey/preview.gif)](https://realtimevoice.dev/bounce/?avatar=bailey) |

## Try the demo

Open the [shared demo](https://realtimevoice.dev/bounce/), choose a mascot, type a line, and press **Speak**. To cue a different gesture, edit the JSON map, press **Apply**, and say one of the words you mapped. The [illustrated guide](INSTRUCTIONS.md) shows the available gestures and gives a map you can copy.

Press **Download playable HTML** to save the voice, lip sync, preset gestures, and avatar together. Open the file and press **Play**, or upload it to your site and embed it in an iframe. Playing the saved file does not contact a speech service or regenerate the voice.

## Run the demo on your computer

On Linux, macOS, or Windows with WSL, install `uv`, then download or clone this repository. From the repository folder run:

```sh
bash tools/local-mascot.sh demo
```

Open `http://127.0.0.1:8000/`. Choose either mascot and press **Speak**. The page uses local models automatically: Chatterbox Turbo generates the voice on your CPU, and PocketSphinx finds the word and phoneme timing. No API key or GPU is needed. Setup and the first speech request download the required packages and model weights; after that you can run with `HF_HUB_OFFLINE=1` to use the cached weights without a connection. Your text and reference audio stay on your computer.

The command starts a server reachable only from this computer. Leave the terminal open while using the demo; press Ctrl+C to stop it. A plain static server can replay recorded clips, but it cannot generate new speech. You do not need to start one separately or build either avatar.

## Make a set of clips at once

Put your lines, chosen avatars, and optional gesture maps in a JSON file like [this example](tools/batch-example.json). Then run:

```sh
bash tools/local-mascot.sh batch tools/batch-example.json ./exported-clips
```

The batch tool uses the same local models as the local demo and writes one playable HTML file per entry. Read the [batch guide](tools/BATCH-EXPORT.md) for setup, existing recordings, and output options, or the [instruction reference](INSTRUCTIONS.md) for every field.

## Credits and developer notes

Character art by Dan McCreary, from [book-mascots](https://github.com/dmccreary/book-mascots). The mascot artwork is [CC BY-NC-SA 4.0](LICENSE-ART); the code is [Apache-2.0](LICENSE-CODE). [How they were made](docs/HOW-THEY-WERE-MADE.md) shows each mascot's reference clip, generated with Seedance 2.5 by ByteDance, and how the voice and drawings came from it. See [The Ice Riddle](https://realtimevoice.dev/bounce/ice-riddle/) for a lesson using narrated clips.

See the [additional permission for Dan McCreary](GRANT-dmccreary.md).

If you want to modify the avatars, see [build and integration notes](DEVELOPING.md). You don't need them to use the demos or the batch tool.
