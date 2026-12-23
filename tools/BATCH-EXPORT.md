# Batch-export playable mascot HTML

From the repository root, run:

```sh
bash tools/batch-export.sh tools/batch-example.json ./exported-clips
```

The command needs `uv` on Linux or macOS and an internet connection for the first setup. Run the example first; it writes two HTML files to the output directory.

The manifest is a JSON array. Each entry names an `id` (the output filename without `.html`) and an `avatar` (`bounce` or `bailey`). Choose one input:

- `clip`: a path relative to the manifest, pointing to existing `bounce-clip/1` timing JSON and its referenced local audio file. This repackages the original audio without synthesis or Python audio dependencies.
- `text`: English text synthesized on the CPU by Chatterbox Turbo, using the selected mascot’s own reference WAV. PocketSphinx aligns the generated recording to words and phonemes on the same machine. Spell numbers out; unsupported dictionary words fail explicitly rather than silently producing guessed timings.

The launcher requires `uv`. On first use it installs the Python environment and PocketSphinx (including its English acoustic model and pronunciation dictionary). Chatterbox downloads its model on first use and caches it. No text or voice sample goes to a speech provider. Set `HF_HUB_OFFLINE=1` to require cached Chatterbox weights on later runs. The browser demo uses Chatterbox Turbo too, but its WebGPU runtime is separate from this CPU batch tool.

Both avatars accept a `gestures` array. See [the instruction reference](../INSTRUCTIONS.md) for the fields, supported poses, and timing format.

Open an exported file and press Play, or upload it and embed it with an iframe. It contains the audio, timing, avatar and player; no speech server is needed during generation or playback. The tool refuses to overwrite existing HTML files. If a later clip fails, completed files stay in the output directory.
