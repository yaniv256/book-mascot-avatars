# How Bounce and Bailey were made

Both avatars start from one of Dan McCreary's drawings and one short generated video of that drawing speaking. Everything you see in the demo is drawn live in the browser; the video was used only as a reference, to take a voice and mouth shapes from.

## 1. The drawing

Each mascot starts from Dan McCreary's own artwork, from [book-mascots](https://github.com/dmccreary/book-mascots), licensed [CC BY-NC-SA 4.0](../LICENSE-ART): Bounce's `neutral.png`, and Bailey's `neutral.png`, the mascot of his *Ecology* textbook.

## 2. One reference clip per mascot

From that still, we generated a single 10-second, 480p video with sound, using **[Seedance 2.5](https://fal.ai/models/bytedance/seedance-2.5/us/image-to-video) by ByteDance** (image-to-video), run through [fal.ai](https://fal.ai). One clip each, no retries. The prompt describes the character, the scene and a line to say, and asks for the drawing's own flat style.

| Mascot | Generated | Clip | Prompt |
|---|---|---|---|
| Bounce | 2026-12-17 | [bounce-seedance.mp4](source-clips/bounce-seedance.mp4) | below |
| Bailey | 2026-12-22 | [bailey-seedance.mp4](source-clips/bailey-seedance.mp4) | below |

**Bounce:**

> Bounce is a small bright orange-red rubber ball with a blue headband and white sneakers, the mascot of a book about tiny interactive simulations. He is curious and energetic and treats every mistake as a bounce that leads somewhere. He is standing in a quiet white studio, talking straight to a learner who just got stuck, and he is thinking: you are closer than you know. He says: "Hi, I'm Bounce! Let's bounce it around. Every bounce leaves evidence, so bounce back and try again!" Flat vector cartoon, clean lines, exactly the drawing's style. He speaks the whole time. No music.

**Bailey:**

> Bailey is a small brown beaver with a tan belly, two big front teeth and a green hard hat, the mascot of a high school ecology textbook. He is industrious, curious and encouraging, and he loves showing how one thing in nature leads to another. He is standing in a quiet plain studio, talking straight to a class of teenagers, and he is thinking: wait until you see how this fits together. He says: "Hi, builders! I'm Bailey the Beaver. One dam can make a whole wetland, full of frogs, fish, and wood ducks. See? Everything's connected!" His voice is small, light and cheerful, a little higher than a grown man's, warm and clear. His hands are empty the whole time. He stays in the same place, facing the viewer. Flat vector cartoon, clean lines, exactly the drawing's style. He speaks the whole time. No music.

## 3. The voice

Each mascot's voice comes from its clip's own soundtrack. A short sample of that audio (`bounce/voice.wav`, `bailey/voice.wav`) is the reference for voice cloning with Chatterbox Turbo, so every new line is spoken in the voice the clip gave him.

## 4. The drawing that moves

No model was prompted to redraw the clip. The clip is only a reference: everything on screen is a vector drawing made over it.

**Tracing.** Dan's drawings exist only as small PNGs (Bounce's is 416 by 336), so there was no vector to start from. For Bounce, the drawing was enlarged eight times and run through [Trazor](https://github.com/PhenX/Trazor), an open-source raster-to-SVG vectorizer that runs locally (FSL-1.1-ALv2 licence), to get a rough outline, and then every part (body, headband, eyes, brows, mouth, arms, hands, legs, shoes) was redrawn over it, shape by shape, with named parts. The redrawing was done by an AI agent (Anthropic's Claude), writing each vector shape point by point while comparing it with the frame; no image generator drew any of it. The check after each pass was a camera-lucida view: the original and the new drawing side by side, the two blended half and half so both show through each other, a split view, and the drawing alone on a dark page. Each mismatch seen there (a band ending short, a highlight the wrong shape) was redrawn and checked again. The fit was judged by eye this way, not by a numeric score. Bailey keeps Dan's drawing as the base, and only the parts that move are drawn over it. Each mouth shape and gesture was traced from one frame of the clip, using the same named parts in every drawing so the player can move between them.

**Mouth shapes.** The mouth follows the standard cartoon mouth chart, as documented by [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync#mouth-shapes): six basic shapes invented at the Hanna-Barbera studios and since a de facto standard in 2D animation, plus three optional extended ones. It is a small set of shapes, each standing for a group of speech sounds (closed lips for m, b and p; a wide smile for ee; an open jaw for aa; rounded lips for oo; teeth on the lower lip for f and v; and so on). Bounce has nine, Bailey ten. For each shape, frames of the clip where the mascot makes that sound were laid out side by side, and a person chose the frame that looked right; that frame was then traced. For Bounce the chosen frames were 31 (m), 147 (ee), 41 (the open C), 36 (aa), 154 (E), 161 (oo), 140 (f and v) and 109 (the tongue shape H).

**While he talks.** The speech is aligned to get the time of every word and sound. The player picks the mouth shape for each sound at its time, and words on the gesture list start gestures. Blinks, glances and breathing run on their own.

## 5. The guidance behind it

The agent did the drawing; Yaniv Ben-Ami directed it, by voice, as the work went. These are his instructions, lightly cleaned up from speech:

- "If we want to animate it, we need it in vectors."
- "Trace to SVG as many of the frames as you can. Mark keyframes for yourself, and make sure all the SVGs are semantically connected, so the same shape maps from one SVG to the next."
- "We want keyframes for the mouth movements, and keyframes for the actions: if he moves his hand, if he jumps, if he smiles. Each one of them needs to be traced."
- "Use the tracer program. It can generate a good enough tracing to work with. Then, on top of that tracing, use the camera lucida process."
- "The camera lucida process is 50-50 transparency. Your drawing must not block the view of the original."
- "Put the frames you're using for the camera lucida side by side for me."

## Licence

The clips are adaptations of Dan McCreary's drawings and carry the same licence: [CC BY-NC-SA 4.0](../LICENSE-ART), credited to him. They were generated with Seedance 2.5 by ByteDance via fal.ai.
