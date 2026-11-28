<p align="center">
  <img src="assets/logo-256.png" width="128" alt="JL Studio logo" />
</p>

<h1 align="center">JL Studio</h1>

<p align="center">
  A free, open-source, pattern-based music production studio (DAW) for <b>macOS</b> and <b>Windows</b>.<br/>
  Built with Electron, React, Vite and the Web Audio API. Small, fast, and free.
</p>

<p align="center"><img src="assets/screenshot.png" alt="JL Studio screenshot" /></p>

> JL Studio is an independent project. It uses the familiar **pattern + playlist** workflow that many
> producers know, but all of its code, UI, instruments, and file format are original. It is not affiliated
> with, and does not contain code or assets from, any commercial DAW.

## Features

| Area | What you get |
|---|---|
| **Channel rack** | Step sequencer (8–64 steps) with per-step velocity (mouse wheel), paint by dragging, swing, volume/pan knobs, mute/solo, routing to a mixer insert, plus fill, randomize, clone and reorder |
| **Piano roll** | Draw, paint, select, delete and slice tools. Move or resize notes, drag a box to select, velocity lane, scale highlighting (8 scales), chord stamping, quantize, copy/cut/paste/duplicate, ghost notes from other channels, and a clickable keyboard |
| **Playlist** | Arrange pattern, audio and automation clips across unlimited tracks. Snap, paint, slice, duplicate (Ctrl+B), trim clips from the left or right, mute tracks, set a loop region (Shift+click the ruler), click the ruler to seek, and zoom |
| **Mixer** | Master plus 16 inserts (you can add up to 128), with faders, pan, mute/solo, routing between inserts, peak meters, and up to 10 effects per insert |
| **Effects** | Parametric EQ, compressor, limiter, convolution reverb, tempo-synced delay, chorus, distortion, and a multimode filter, each with a dry/wet control |
| **Instruments** | JL Synth (3 oscillators, unison, resonant filter with an envelope, ADSR). Synthesized kick, snare, clap, hi-hat and tom. A pitched sampler for any audio file |
| **Automation** | Automation clips for tempo, channel volume/pan/cutoff and mixer volume/pan, with a point editor |
| **Audio** | Import WAV/MP3/OGG/FLAC/AIFF/M4A by drag-and-drop. Audio clips show their waveform in the playlist |
| **Input** | Computer-keyboard piano (Z–M, Q–P) and Web MIDI controllers |
| **Export** | Song or pattern to WAV (16/24-bit, rendered faster than real time) and to multi-track MIDI |
| **Project** | Save/open `.jlsp` files (samples are embedded), unlimited undo/redo (200 steps), drag a project onto the window to open it |
| **Metronome, PAT/SONG modes, tempo 10–999 BPM** | ✓ |

### Lightweight by design
- The renderer bundle is about **100 KB gzipped** (React + zustand + immer, no UI framework).
- The playlist and piano roll are drawn on `<canvas>`, so large projects stay smooth.
- The scheduler looks 120 ms ahead on the audio clock, so timing holds steady even when the UI is busy.
- The packaged app payload (`app.asar`) is under 1 MB. The rest of the download is the Electron runtime.

## Keyboard shortcuts

| Key | Action |
|---|---|
| Space | Play / stop |
| L | Switch pattern / song mode |
| P B E D C | Draw / Paint / Select / Delete / Slice tool |
| F5 F6 F7 F9 | Playlist / Channel rack / Piano roll / Mixer |
| Alt+F8 | Browser |
| Ctrl/⌘ + Z, Shift+Z | Undo / redo |
| Ctrl/⌘ + S, O, N | Save, open, new |
| Ctrl/⌘ + R | Export WAV |
| Ctrl/⌘ + A, C, X, V, B, Q | Select all, copy, cut, paste, duplicate, quantize |
| Ctrl/⌘ + wheel | Zoom horizontally · Alt + wheel: change row height |
| Right-click | Delete notes or clips (on a channel name it opens the menu) |

## Download

Get the latest build from [Releases](../../releases):
- **macOS (Apple Silicon, M1 and newer)**: `JL-Studio-x.y.z-mac-arm64.dmg`
- **Windows 10/11 (64-bit)**: `JL-Studio-x.y.z-win-x64-setup.exe`

Intel Macs: there is no prebuilt download yet. Build from source with `npm run dist:mac`.

> The builds are not code-signed. On macOS, right-click the app and choose **Open** the first time.
> On Windows, click **More info → Run anyway** in SmartScreen.

## Development

```bash
npm install
npm run dev        # Vite dev server + Electron
npm run dev:web    # run it in the browser only (http://localhost:5183)
npm test           # unit tests (vitest)
npm run smoke      # build + launch Electron, render audio, check the transport, undo and UI
npm run dist:mac   # build a .dmg
npm run dist:win   # build an .exe installer
npm run icons      # regenerate icons from assets/logo-mark.svg
```

### Project layout

```
electron/          main process + preload (file dialogs, menu, IPC)
src/audio/         engine (scheduler, mixer graph, offline render), instruments, effects, timeline math
src/store/         zustand store + undo/redo + all edit actions
src/components/    Playlist, ChannelRack, PianoRoll, Mixer, Browser, Transport …
src/lib/           WAV/MIDI encoders, project (de)serialization, file I/O
tests/             vitest unit tests
scripts/           dev runner, smoke test, icon generator
```

The timeline logic (`src/audio/timeline.ts`) is pure and unit-tested. The engine turns those note events into Web Audio nodes.

## Roadmap
- [ ] VST3/AU/CLAP plugin hosting (needs a native audio backend)
- [ ] Audio recording from an input device
- [ ] Time-stretching and pitch-shifting for audio clips
- [ ] More synths and an FM instrument
- [ ] Sidechain and send busses
- [ ] Themes

Contributions are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## License
[MIT](LICENSE)
