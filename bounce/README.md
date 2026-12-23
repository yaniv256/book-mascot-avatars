# Bounce

![Bounce in motion](preview.gif)

Bounce is a talking avatar: a cartoon ball with arms, sneakers and a headband, drawn as vectors and animated live in the browser while he speaks. He is the mascot Dan McCreary drew for his free online textbooks, traced shape by shape into a face that moves with its voice.

[Try Bounce live](https://realtimevoice.dev/bounce/) · [Original vector artwork in this repo](src/art/rest.svg)

- His mouth takes one of nine drawn shapes for each sound, timed from the speech's phoneme times.
- He blinks, glances around, and bounces as in his reference clip, with a landing sound.
- A few gestures fire on words (a hand to his chin on "hmm", both arms up on "whoa", a sideways point on "there"), rationed so he does not flail; he pushes the blue dots beside him when idle.

Rebuild from the repo root with `python3 bounce/src/build.py <version>`. See the [shared protocol](../PROTOCOL.md) and [license split](../README.md#credit-and-licence).
