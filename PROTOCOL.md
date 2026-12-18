# Talking to Bounce (`b3plugin/0`)

`frame.html` is driven entirely by `postMessage`. Load it in an iframe (`sandbox="allow-scripts"` is enough), then send it messages. Every message is an object with a `b3plugin` field naming its type.

## Messages you send

| `b3plugin` | Fields | What it does |
|---|---|---|
| `init` | `timeOrigin` (your page's `performance.timeOrigin`), `features` (optional list) | Aligns his clock with yours, so the times you send below mean the same moment to both pages. Send it first. |
| `timeline` | `value: {segments: [...]}` | What he is about to say, with times. Each segment: `{text, startMs, endMs, pieces: [...]}`. Each piece is a word: `{text, kind: "word", startMs, endMs, charStart, charEnd, phonemes?}`. `phonemes` is a list of `{p, startMs, endMs}` with ARPAbet sounds (`"AA1"`, `"M"`...). Without phonemes he guesses rough sounds from the word's letters. All times are on your page's `performance.now()` clock. |
| `level` | `value` (0..1) | The voice's loudness right now. Optional: the mouth follows the phoneme times; loudness only drives the fallback. |
| `event` | `kind: "place.move"`, `leadMs`, `durationMs` | The host is about to move him on screen: he crouches, jumps and lands with the move. Also `kind: "listening.start"` / `"listening.end"`. |

Gestures fire by themselves from the words in the timeline: "hmm" (a hand to his chin), "whoa" (both arms up), words of emphasis (he points down), "there"/"see"/"over" (he points sideways). They are rationed, so not every trigger word gets one: each gesture at most once in 6 s, never while he is in a jump (he jumps when a reply starts; a gesture whose word falls in the jump waits and plays after the landing) and never while another arm gesture plays. In `host.html`'s sample sentence you will see the jump, then the hand to his chin for "Hmm" after he lands, the mouth throughout, and later gestures as their 6 s rests allow.

## Messages he sends back (to `window.parent`)

| `b3plugin` | Meaning |
|---|---|
| `hello` | He is loaded: `{id, takes: ["phonemes", "place"], placeLeadMs}`. |
| `box` | The shape of box he wants: `{aspect}` (width / height). |
| `sfx` | Play one of his sounds: `{name, at?}`. `name` is a file in `assets/` without `.wav`; `at` is a time on your clock. Hosts without sound can ignore it. |
| `cues` | He has read a timeline and announced its sounds. |

`host.html` in this repo is a minimal page that does all of this with no server and no Babel3: open it from a local web server (`python3 -m http.server`) and press Speak.
