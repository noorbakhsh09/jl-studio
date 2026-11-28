# Contributing to JL Studio

Thanks for helping out!

1. Fork and clone the repo, then run `npm install`.
2. Run `npm run dev` to start the app with hot reload.
3. Keep pull requests focused. Before opening one, run `npm run typecheck && npm test && npm run smoke`.
4. Put pure logic (timeline math, encoders) in `src/audio/timeline.ts` or `src/lib/` and add tests in `tests/`.
5. Performance matters: draw anything with many elements on a canvas, and avoid re-rendering during playback
   (use `usePlayhead` or `requestAnimationFrame`).

Please don't contribute code, samples or artwork copied from commercial products.
