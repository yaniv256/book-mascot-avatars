"""make-clip.py: make a clip for the Bounce web player, offline and free.

    python tools/make-clip.py "Hi! I'm Bounce." demo/clips/hello [--voice am_puck] [--speed 1.0]

Speaks the text with Kokoro-82M (open-source, Apache-2.0, runs on a laptop CPU)
and writes two files:

    demo/clips/hello.mp3    the audio
    demo/clips/hello.json   the timeline (format "bounce-clip/1"): words, and each
                            word's phonemes with start and end times in ms from the
                            start of the audio

The phoneme times come from Kokoro's own duration predictor (how long it decided
each sound lasts), so the mouth lines up with the audio without a separate aligner.
Phonemes are written in ARPAbet (AA, IY, M ...), as frame.html expects.

Needs: pip install "numpy<2" "torch==2.2.2" kokoro soundfile   (and ffmpeg on PATH)
The first run downloads the Kokoro model (about 330 MB) from Hugging Face.

Apache-2.0, like the rest of the code in this repo.
"""

import argparse
import json
import pathlib
import subprocess
import sys
import tempfile

import numpy as np
import soundfile as sf

RATE = 24000  # Kokoro's sample rate
HALF_FRAMES_PER_S = 80  # pred_dur counts 600-sample frames: 40 per second, 80 half-frames

# misaki's US-English phoneme letters -> ARPAbet. Stress and length marks map to None:
# they take (almost) no time and make no mouth shape.
IPA = {
    "A": "EY", "I": "AY", "O": "OW", "W": "AW", "Y": "OY", "ᵊ": "AH",
    "æ": "AE", "ɑ": "AA", "ɔ": "AO", "ə": "AH", "ɛ": "EH", "ɜ": "ER", "ɚ": "ER",
    "ɪ": "IH", "ʊ": "UH", "ʌ": "AH", "i": "IY", "u": "UW", "a": "AA", "e": "EY", "o": "OW",
    "b": "B", "d": "D", "f": "F", "h": "HH", "j": "Y", "k": "K", "l": "L", "m": "M",
    "n": "N", "p": "P", "s": "S", "t": "T", "v": "V", "w": "W", "z": "Z", "ɡ": "G", "g": "G",
    "ŋ": "NG", "ɹ": "R", "r": "R", "ʃ": "SH", "ʒ": "ZH", "ð": "DH", "θ": "TH",
    "ʤ": "JH", "ʧ": "CH", "T": "D", "ɾ": "D", "ʔ": "T", "x": "HH", "ç": "HH",
    "ɐ": "AH", "ɒ": "AA", "ɝ": "ER", "ɫ": "L",
}


def phoneme_times(tokens, pred_dur, offset_s):
    """Per-phoneme times for each word, mirroring kokoro's KPipeline.join_timestamps."""
    if not tokens or pred_dur is None or len(pred_dur) < 3:
        return []
    d = [int(x) for x in pred_dur]
    left = right = 2 * max(0, d[0] - 3)
    i = 1
    words = []
    for t in tokens:
        if i >= len(d) - 1:
            break
        if not t.phonemes:
            if t.whitespace:
                i += 1
                left = right + d[i]
                right = left + d[i]
                i += 1
            continue
        j = i + len(t.phonemes)
        if j >= len(d):
            break
        phones, cursor = [], right
        for ch, dur in zip(t.phonemes, d[i:j]):
            s, e = cursor, cursor + 2 * dur
            cursor = e
            arpa = IPA.get(ch)
            if arpa and e > s:
                phones.append({"p": arpa,
                               "startMs": round((offset_s + s / HALF_FRAMES_PER_S) * 1000),
                               "endMs": round((offset_s + e / HALF_FRAMES_PER_S) * 1000)})
        token_dur = sum(d[i:j])
        space_dur = d[j] if t.whitespace else 0
        if any(c.isalnum() for c in t.text) and phones:
            words.append({"text": t.text, "startMs": phones[0]["startMs"],
                          "endMs": phones[-1]["endMs"], "phonemes": phones})
        left = right + 2 * token_dur + space_dur
        right = left + space_dur
        i = j + (1 if t.whitespace else 0)
    return words


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("text")
    ap.add_argument("out", help="output path without extension, e.g. demo/clips/hello")
    ap.add_argument("--voice", default="am_puck", help="a Kokoro voice, e.g. am_puck, af_heart")
    ap.add_argument("--speed", type=float, default=1.0)
    a = ap.parse_args()

    from kokoro import KPipeline  # imported late: slow, and --help should not need it

    pipe = KPipeline(lang_code="a", repo_id="hexgrad/Kokoro-82M")
    chunks, words, offset = [], [], 0.0
    for r in pipe(a.text, voice=a.voice, speed=a.speed):
        if r.audio is None:
            continue
        audio = r.audio.detach().cpu().numpy().astype(np.float32)
        words += phoneme_times(r.tokens, r.pred_dur, offset)
        chunks.append(audio)
        offset += len(audio) / RATE
    if not chunks:
        sys.exit("Kokoro made no audio for that text")
    audio = np.concatenate(chunks)

    out = pathlib.Path(a.out)
    out.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        wav = pathlib.Path(tmp) / "clip.wav"
        sf.write(wav, audio, RATE)
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", str(wav),
                        "-ac", "1", "-b:a", "64k", str(out.with_suffix(".mp3"))], check=True)

    clip = {
        "format": "bounce-clip/1",
        "text": a.text,
        "audio": out.name + ".mp3",
        "durationMs": round(len(audio) / RATE * 1000),
        "voice": f"kokoro/{a.voice}",
        "segments": [{"text": a.text, "startMs": words[0]["startMs"] if words else 0,
                      "pieces": words}],
    }
    out.with_suffix(".json").write_text(json.dumps(clip, indent=1) + "\n")
    n = sum(len(w["phonemes"]) for w in words)
    print(f"wrote {out}.mp3 and {out}.json: {len(words)} words, {n} phonemes, "
          f"{clip['durationMs']} ms")


if __name__ == "__main__":
    main()
