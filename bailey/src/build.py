#!/usr/bin/env python3
"""build.py: writes bailey/frame.html and bailey/manifest.json from the files beside it. The version is VERSION in live.js. Python's standard library only."""
import base64, hashlib, json, os, re
S = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.dirname(S); read = lambda f: open(os.path.join(S, f), encoding='utf-8').read()
live = read('live.js'); V = re.search(r"VERSION = '([\d.]+)'", live).group(1); name = 'Bailey the Beaver ' + V
plate = base64.b64encode(open(os.path.join(S, 'plate.webp'), 'rb').read()).decode()
html = ('<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>' + name + '</title>'
        '<!-- Bailey the Beaver, a mascot by Dan McCreary (github.com/dmccreary/book-mascots), CC BY-NC-SA 4.0. Changed: a drawn mouth, eyelids and gestures were added; same licence. The code is Apache-2.0. -->'
        '<style>html,body{margin:0;height:100%;background:transparent;overflow:hidden}canvas{display:block;width:100%;height:100%;object-fit:contain;object-position:50% 100%}</style></head><body><canvas id="c"></canvas><script>\n'
        + read('mouth.js') + '\nconst TORSO=' + read('torso.json') + ';\n' + read('core.js') + read('gestures.js') + '\nconst PLATE="data:image/webp;base64,' + plate + '";\n' + open(os.path.join(os.path.dirname(OUT), 'gesture-runtime.js'), encoding='utf-8').read() + live + '</script></body></html>')
open(os.path.join(OUT, 'frame.html'), 'w', encoding='utf-8').write(html)
sha = lambda f: hashlib.sha256(open(os.path.join(OUT, f), 'rb').read()).hexdigest()
json.dump({'id': 'bailey', 'name': name, 'version': V, 'entry': 'frame.html', 'sandbox': 'allow-scripts', 'needs': ['voice'], 'optional': ['events'], 'size': 300, 'protocol': 'b3plugin/0', 'features': ['voice'],
           'description': "Bailey the Beaver, the mascot of Dan McCreary's Ecology textbook. His own drawing with a drawn mouth and eyelids: ten mouth shapes chosen by the times of the sounds, still front teeth, nods on stressed words, blinks, a head tilt on questions and a hop on a sentence that ends in an exclamation mark. Three gestures started by words he says: arms wide with laughing eyes, a raised open hand, hands on his hips. The tail doesn't move yet.",
           'credit': 'Character and drawing: Dan McCreary, github.com/dmccreary/book-mascots, CC BY-NC-SA 4.0. Mouth, eyelids, gestures and movement: added for this avatar; same licence. Voice sample: the sound of a clip generated with Seedance 2.5 from the drawing.',
           'license': 'CC-BY-NC-SA-4.0', 'voice': {'file': 'voice.wav'}, 'sha256': {f: sha(f) for f in ('frame.html', 'voice.wav')}}, open(os.path.join(OUT, 'manifest.json'), 'w', encoding='utf-8'), indent=1)
print('built', name, len(html))
