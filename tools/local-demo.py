#!/usr/bin/env python3
"""Serve the shared mascot demo with local CPU speech, bound to loopback only."""
import argparse
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import importlib.util
import json
import sys
from pathlib import Path
from threading import Lock
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[1]
SPEC = importlib.util.spec_from_file_location('batch_export', ROOT / 'tools/batch-export.py')
BATCH = importlib.util.module_from_spec(SPEC)
sys.dont_write_bytecode = True
SPEC.loader.exec_module(BATCH)
FILES = {'index.html', 'host.js', 'rules.js', 'gesture-runtime.js', 'player.js', 'device.js', 'LICENSE-ART', 'LICENSE-CODE', 'bailey/index.html'}
for mascot in BATCH.TITLES:
    FILES.add(f'{mascot}/frame.html')
for pattern in ('bounce/assets/*.wav', 'demo/clips/hello.*', 'bailey/clips/hello.*'):
    FILES.update(str(p.relative_to(ROOT)) for p in ROOT.glob(pattern))
engine = None
lock = Lock()


class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def reply(self, code, obj):
        body = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def send_head(self):
        p = urlsplit(self.path).path.lstrip('/')
        if p in ('', 'bailey/') or p in FILES:
            return super().send_head()
        self.send_error(404)
        return None

    def do_GET(self):
        if urlsplit(self.path).path == '/health':
            self.reply(200, {'ok': True, 'sources': ['local']})
        else:
            super().do_GET()

    def do_POST(self):
        global engine
        if urlsplit(self.path).path != '/speak':
            self.reply(404, {'error': 'Not found'})
            return
        expected = f'http://127.0.0.1:{self.server.server_port}'
        if self.headers.get('Origin') != expected or self.headers.get_content_type() != 'application/json':
            self.reply(403, {'error': 'Open the local demo at ' + expected})
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 4096:
                raise ValueError('Invalid request length')
            job = json.loads(self.rfile.read(length))
            text, voice = job['text'].strip(), job['voice']
            if voice not in BATCH.TITLES or not 1 <= len(text) <= 400:
                raise ValueError('Choose a mascot and enter 1–400 characters')
            with lock:
                if engine is None:
                    engine = BATCH.LocalSpeech()
                clip = engine.clip(text, ROOT / voice / 'voice.wav')
            self.reply(200, {'voice': voice, 'wav': clip['audio'].split(',', 1)[1], 'words': clip['segments'][0]['pieces']})
        except (ValueError, KeyError, TypeError, AttributeError) as e:
            self.reply(400, {'error': str(e)})
        except Exception as e:
            print(f'Local speech failed: {e}', flush=True)
            self.reply(503, {'error': 'Local speech failed; see the terminal for details.'})


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8000)
    args = parser.parse_args()
    with ThreadingHTTPServer(('127.0.0.1', args.port), Handler) as server:
        print(f'Open http://127.0.0.1:{server.server_port}/ (Ctrl+C to stop)', flush=True)
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == '__main__':
    main()
