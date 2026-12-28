# Barehands, the board in Jarvis

Move glass cards, notes, pictures and 3D models around with your bare hands, in front of your webcam. Press **Barehands** at the top of Jarvis's window, or say "open the board".

Inspired by [barehands](https://github.com/jaredrhod/barehands) by Jared Rhodenizer, used with his OK.

- `stage.html`: the board, the hand tracking and the gestures. `jarvis.css` and `jarvis.js`: his look and his reactor.
- `server.js`: serves the board on this PC only. Jarvis starts and stops it. On its own: `node server.js`, then http://127.0.0.1:8794/stage.html in Chrome.
- `media/`: pictures (`misc`), see-through props (`fx`), 3D models (`models`), holograms (`holo`). The board shows nothing from outside this folder and your notes folders.
- `barehands.json`: which folders are on the board. Copy `barehands.json.example` to make it.
- The gestures are in `sample-notes/Getting Started/The Gestures.md`. If one misfires, see `TROUBLESHOOTING.md`.

The hand tracking is Google MediaPipe and the 3D is three.js, both loaded from the internet. The font is Kumbh Sans (`KumbhSans-LICENSE.txt`).
