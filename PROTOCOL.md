# Mascot iframe protocol (`b3plugin/0`)

Load `bounce/frame.html` or `bailey/frame.html` in an iframe with `sandbox="allow-scripts"`. Send messages with `postMessage` and accept replies only from that iframe’s `contentWindow`. For speech and export without writing message code, use the [demo](README.md) or [batch tool](tools/BATCH-EXPORT.md).

| Message to the avatar | Fields and behavior |
| --- | --- |
| `init` | `timeOrigin` is the host’s `performance.timeOrigin`; optional `features` advertises support such as `box` and `sfx`. This lets the avatar translate times onto its own clock. |
| `library` | `value` is the entire [gesture map](INSTRUCTIONS.md#gesture-map-both-demos-and-batch). Send it before `timeline`. Invalid maps leave the last valid map in effect. |
| `timeline` | `value: {segments: [...]}`. Each segment has `text`, `startMs` and `pieces`. A piece has `text`, `kind: "word"`, `startMs`, `endMs`, and optional `phonemes` with `{p, startMs, endMs}` objects. Times are on the host’s `performance.now()` clock, not relative to the audio file. Use ARPAbet labels such as `HH`, `AY1`, or `M`. |
| `level` | Optional `value` from 0 to 1 for audio energy. It is not a substitute for a phoneme timeline. |

| Message from the avatar | What it means |
| --- | --- |
| `hello` | Frame is ready to receive `init`: includes its `id` and the message features it takes. |
| `library-applied` | Result of a map edit: `poses`, `errors`, and `count` on success. Wait for success before sending speech that relies on the edit. |
| `box` | Preferred width-to-height `aspect`. |
| `sfx` | Bounce asks the host to play `{name, at?}` from `bounce/assets/`. `at` is on the host clock. Hosts without sound can ignore it. |

The live host and the standalone clip player both convert audio-relative times to the page clock before sending `timeline`. If a word lacks phonemes, the avatar estimates the sounds from its spelling; if no word timeline is sent, there is nothing to match for word-triggered gestures.
