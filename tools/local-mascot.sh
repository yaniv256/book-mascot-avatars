#!/usr/bin/env bash
# Install the local engines once, then run the demo or batch exporter.
set -euo pipefail
root=$(cd -- "$(dirname -- "$0")" && pwd)
venv=${MASCOT_TURBO_ENV:-${XDG_CACHE_HOME:-$HOME/.cache}/mascot-turbo-env}
unset PYTHONPATH PYTHONHOME
if [[ ! -f "$venv/.mascot-cpu-v1" ]]; then
  command -v uv >/dev/null || { echo 'Install uv to set up the local speech environment.' >&2; exit 1; }
  [[ -x "$venv/bin/python" ]] || uv venv --python 3.11 "$venv"
  uv pip install --python "$venv/bin/python" --index https://download.pytorch.org/whl/cpu 'torch==2.6.0' 'torchaudio==2.6.0'
  uv pip install --python "$venv/bin/python" 'chatterbox-tts==0.1.7' 'pocketsphinx==5.1.1' 'setuptools<81'
  "$venv/bin/python" -c 'from chatterbox.tts_turbo import ChatterboxTurboTTS; from pocketsphinx import Decoder; from perth import PerthImplicitWatermarker; assert PerthImplicitWatermarker is not None'
  touch "$venv/.mascot-cpu-v1"
fi
export OMP_NUM_THREADS=${OMP_NUM_THREADS:-6}
case ${1:-} in
  demo) shift; exec "$venv/bin/python" "$root/local-demo.py" "$@" ;;
  batch) shift; exec "$venv/bin/python" "$root/batch-export.py" "$@" ;;
  *) echo 'Usage: bash tools/local-mascot.sh demo|batch [arguments]' >&2; exit 2 ;;
esac
