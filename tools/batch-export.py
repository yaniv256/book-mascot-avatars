#!/usr/bin/env python3
"""Build one offline, embeddable mascot HTML file per entry in a JSON manifest."""
import argparse
import base64
import json
import mimetypes
from pathlib import Path
import re
import subprocess
import sys

ROOT = Path(__file__).resolve().parents[1]
TITLES = {'bounce': 'Bounce', 'bailey': 'Bailey the Beaver'}


def data(path, mime=None):
    mime = mime or mimetypes.guess_type(path.name)[0] or 'application/octet-stream'
    return f'data:{mime};base64,' + base64.b64encode(path.read_bytes()).decode('ascii')


def check_gestures(job):
    if 'gestures' not in job:
        return
    rules = job['gestures']
    runtime = (ROOT / 'gesture-runtime.js').read_text()
    defaults = json.JSONDecoder().raw_decode(runtime.split('const defaults = ', 1)[1])[0]
    poses = {avatar: {r['name'] for r in rules} for avatar, rules in defaults.items()}
    if not isinstance(rules, list) or len(rules) > 32:
        raise ValueError('gestures must be an array of up to 32 rules')
    for rule in rules:
        if (not isinstance(rule, dict) or set(rule) != {'name', 'words'} or rule['name'] not in poses[job['avatar']]
                or not isinstance(rule['words'], str) or len(rule['words']) > 512
                or not re.fullmatch(r'[a-z]+(?:\|[a-z]+)*', rule['words'])):
            raise ValueError(f'{job["id"]}: invalid gesture rule: {rule!r}')


class LocalSpeech:
    def __init__(self):
        from chatterbox.tts_turbo import ChatterboxTurboTTS
        from pocketsphinx import Decoder
        self.decoder = Decoder(samprate=16000, loglevel='ERROR')
        self.model = ChatterboxTurboTTS.from_pretrained('cpu')

    def clip(self, text, reference):
        import io
        import wave
        import numpy as np
        import torch
        import torchaudio.functional as audio

        tokens = re.findall(r"[a-z]+(?:'[a-z]+)*", text.lower().replace('’', "'"))
        if not tokens or re.search(r'[0-9]', text):
            raise ValueError('use English words and spell out numbers for alignment')
        unknown = sorted({word for word in tokens if not self.decoder.lookup_word(word)})
        if unknown:
            raise ValueError('not in the local pronunciation dictionary: ' + ', '.join(unknown))
        with torch.inference_mode():
            rendered = self.model.generate(text, audio_prompt_path=str(reference)).float().cpu()
        pcm = lambda x: (x.clamp(-1, 1).numpy().reshape(-1) * 32767).astype(np.dtype('<i2')).tobytes()
        signal = pcm(audio.resample(rendered, self.model.sr, 16000))
        def decode():
            self.decoder.start_utt()
            self.decoder.process_raw(signal, full_utt=True)
            self.decoder.end_utt()
        self.decoder.set_align_text(' '.join(tokens))
        decode()
        self.decoder.set_alignment()
        decode()
        span = lambda item: dict(startMs=item.start * 10, endMs=(item.start + item.duration) * 10)
        words = [dict(text=w.name, kind='word', **span(w), phonemes=[dict(p=m.name, **span(m)) for m in w])
                 for w in self.decoder.get_alignment() if not w.name.startswith('<')]
        if [re.sub(r'\(\d+\)$', '', w['text']) for w in words] != tokens or any(not w['phonemes'] for w in words):
            raise RuntimeError('local aligner did not return a complete word and phoneme timeline')
        output = io.BytesIO()
        with wave.open(output, 'wb') as wav:
            wav.setparams((1, 2, self.model.sr, 0, 'NONE', 'not compressed'))
            wav.writeframes(pcm(rendered))
        return dict(format='bounce-clip/1', text=text, durationMs=round(1000 * rendered.shape[-1] / self.model.sr),
                    audio='data:audio/wav;base64,' + base64.b64encode(output.getvalue()).decode(),
                    segments=[dict(text=text, startMs=0, pieces=words)])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('manifest', type=Path)
    parser.add_argument('output', type=Path)
    args = parser.parse_args()
    jobs = json.loads(args.manifest.read_text())
    if not isinstance(jobs, list) or not jobs:
        parser.error('manifest must be a nonempty array')
    ids = set()
    for job in jobs:
        slug = job['id']
        if not re.fullmatch(r'[a-z0-9][a-z0-9-]{0,63}', slug) or slug in ids:
            parser.error(f'invalid or duplicate id: {slug}')
        ids.add(slug)
        if job['avatar'] not in TITLES or ('text' in job) == ('clip' in job):
            parser.error(f'{slug}: choose a supported avatar and exactly one of text or clip')
        if 'text' in job and (not isinstance(job['text'], str) or not job['text'].strip()):
            parser.error(f'{slug}: text must not be blank')
        check_gestures(job)
        if (args.output / f'{slug}.html').exists():
            parser.error(f'{slug}.html already exists; choose a new output directory')
    args.output.mkdir(parents=True, exist_ok=True)
    player = re.sub(r'</script', lambda m: r'<\/script', (ROOT / 'player.js').read_text(), flags=re.I)
    speech = None
    for job in jobs:
        slug, avatar = job['id'], job['avatar']
        if 'clip' in job:
            source = (args.manifest.parent / job['clip']).resolve()
            clip = json.loads(source.read_text())
            if clip.get('format') != 'bounce-clip/1':
                raise ValueError(f'{slug}: expected bounce-clip/1 timing JSON')
            clip['audio'] = data(source.parent / clip['audio'])
        else:
            if speech is None:
                speech = LocalSpeech()
            clip = speech.clip(job['text'], ROOT / avatar / 'voice.wav')
        effects = {name: data(ROOT / avatar / 'assets' / f'{name}.wav', 'audio/wav')
                   for name in ('land', 'dots-b')} if avatar == 'bounce' else {}
        packet = json.dumps(dict(clip=clip, title=TITLES[avatar], effects=effects,
                                 frame=data(ROOT / avatar / 'frame.html', 'text/html'), gestures=job.get('gestures')), ensure_ascii=True).replace('<', r'\u003c')
        html = f'''<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{TITLES[avatar]} — playable clip</title>
<main style="max-width:44rem;margin:auto"><div id="clip"></div><p>Character art: Dan McCreary, book-mascots (CC BY-NC-SA 4.0). Player code: Apache-2.0.</p></main>
<script id="clip-data" type="application/json">{packet}</script>
<script>{player}</script>
<script>const p=JSON.parse(document.getElementById('clip-data').textContent); BouncePlayer.mount(document.getElementById('clip'),{{frame:p.frame,title:p.title,embeddedSounds:p.effects,gestures:p.gestures}}).load(p.clip);</script></html>
'''
        out = args.output / f'{slug}.html'
        with out.open('x', encoding='utf-8') as f:
            f.write(html)
        print(out, flush=True)

if __name__ == '__main__':
    main()
