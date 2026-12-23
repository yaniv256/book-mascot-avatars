# Mascot instructions

A clip has three parts: a voice recording, a timeline that says when each word and sound occurs, and an optional map from words to gesture poses. The avatar draws the animation during playback. No speech service is needed to replay the clip.

## Batch manifest

Pass a JSON array to `bash tools/batch-export.sh input.json output/`. Each object describes one HTML file:

| Field | Meaning |
| --- | --- |
| `id` | Required. Output filename stem: 1–64 lowercase letters, digits or hyphens, starting with a letter or digit. Unique in the batch. |
| `avatar` | Required. `bounce` or `bailey`. Chooses the avatar, its reference voice and available poses. |
| `text` | Text to synthesize and align locally. Use English words from the pronunciation dictionary; spell out numbers. |
| `clip` | Alternative to `text`: path to an existing `bounce-clip/1` JSON file, relative to the manifest. Its `audio` file is relative to that JSON file. No re-render. |
| `gestures` | Optional replacement for the editable gesture map. Omit it for defaults or supply `[]` to turn off mapped cues. Automatic motion continues. |

Use exactly one of `text` and `clip`. The launcher installs Chatterbox Turbo and PocketSphinx; model weights download on first use, but synthesis and alignment happen locally. The [example manifest](tools/batch-example.json) remaps gestures for both mascots.

## Gesture map (both demos and batch)

```json
[{"name":"wide","words":"dam|wetland"}]
```

Each rule has exactly two fields: `name` selects an existing pose; `words` lists lowercase, whole-word triggers separated by `|`. The limits are 32 rules and 512 characters per `words` field. First matching rule wins if a word occurs in more than one rule. The same interpreter validates and matches the JSON in both avatars. Editing the map does not change the pose drawing or duration. Blinking, breathing, and lip sync are automatic. Bailey also tilts gently at rest and nods on some stressed syllables; Bounce raises his brows at intervals and sometimes nods at a sentence start. Those four movements are not configurable gestures. The actions in the gallery start from matching words. A composite pose can include connected motions, such as looking at the dot during a dribble. A cue may be skipped when a gesture or other motion takes priority.

### Write a gesture map

1. Pick an action name from the gallery below. Use the name for the right mascot: Bailey’s `wide` is not a Bounce action.
2. Choose a trigger word the mascot will actually say. To give one action several cues, separate the words with `|`.
3. Put one object per action you want to cue inside a JSON array. In a demo, paste the array into the editor and press **Apply**, then **Speak**. In a batch manifest, put that same array under `gestures` for the clip. The array replaces the entire default map; include any default cues you want to keep. Use `[]` for no word-triggered gestures.

For example, this map makes Bailey spread his arms on “dam” or “wetland” and raise a hand on “hello”:

```json
[
  {"name":"wide","words":"dam|wetland"},
  {"name":"raise","words":"hello"}
]
```

Try “Hello, builders. A dam can make a wetland.” Leave some space between cues: if the first action is still playing, a later one may be skipped. The words are cues, not pose names or regular expressions. An invalid action name or malformed map is rejected.

### Gesture gallery

These are frames captured from the avatars mid-gesture. The pictures show one moment; the motion itself plays across several frames.

#### Bounce

| Name | Preview | Action |
| --- | --- | --- |
| `think` | ![Hand to chin](docs/gestures/bounce-think.webp) | Hand to chin |
| `delight` | ![Raises both arms](docs/gestures/bounce-delight.webp) | Raises both arms |
| `thumbsup` | ![Gives a thumbs-up](docs/gestures/bounce-thumbsup.webp) | Gives a thumbs-up |
| `point` | ![Points down](docs/gestures/bounce-point.webp) | Points down |
| `up` | ![Points up](docs/gestures/bounce-up.webp) | Points up |
| `side` | ![Points sideways](docs/gestures/bounce-side.webp) | Points sideways |
| `left` | ![Points toward the dots](docs/gestures/bounce-left.webp) | Points toward the dots |
| `push` | ![Pushes the dots](docs/gestures/bounce-push.webp) | Pushes the dots |
| `dribble` | ![Bounces a dot](docs/gestures/bounce-dribble.webp) | Bounces a dot |
| `smile` | ![Smiles](docs/gestures/bounce-smile.webp) | Smiles |
| `hop` | ![Jumps and lands](docs/gestures/bounce-hop.webp) | Jumps and lands |
| `look` | ![Glances away](docs/gestures/bounce-look.webp) | Glances away |

#### Bailey

| Name | Preview | Action |
| --- | --- | --- |
| `raise` | ![Raises an open hand](docs/gestures/bailey-raise.webp) | Raises an open hand |
| `hips` | ![Puts both hands on his hips](docs/gestures/bailey-hips.webp) | Puts both hands on his hips |
| `wide` | ![Spreads both arms](docs/gestures/bailey-wide.webp) | Spreads both arms |
| `hop` | ![Hops and lands](docs/gestures/bailey-hop.webp) | Hops and lands |
| `smile` | ![Smiles](docs/gestures/bailey-smile.webp) | Smiles |

## Link audio to mouth movement

The clip JSON has `format: "bounce-clip/1"`, caption `text`, an `audio` filename, and `segments`. Each segment has `text`, `startMs` and `pieces`. Each piece has a word's `text`, `startMs`, `endMs`, and `phonemes`: an array of `{ "p": "HH", "startMs": 20, "endMs": 90 }` objects. All times in a saved clip are milliseconds from the start of the recording. Use ARPAbet sound labels; the avatar maps those to its own mouth drawings. When phonemes are missing, the avatar guesses sounds from spelling; aligned phonemes are more accurate.

The player shifts those times onto its live clock and sends the iframe a `timeline` message. A gesture uses the start of a matching word from that same timeline, not a phoneme or raw audio volume. There is no command for specifying a new drawing, forcing a gesture at a timestamp, or picking a different voice independently of the avatar for local synthesis. To use a different recording, supply its aligned `clip` instead. See [PROTOCOL.md](PROTOCOL.md) for host messages.
