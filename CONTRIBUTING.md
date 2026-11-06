# Contributing

```bash
npm install
npm run dev          # the demo, running against the package source
npm test             # unit and jsdom tests
npm run test:browser # Playwright, real layout
npm run lint
npm run typecheck
npm run check:package             # build, publint, and attw
node scripts/check-examples.mjs   # build every example against the packed tarball
```

The library is in `packages/glitch-decode`. The demo is the Vite app at the repo root, so the Vercel project needs no special settings. It imports only from `glitch-decode`, which `vite.config.ts` aliases to the package source.

## Two things that are easy to miss

- **Cyberpunk stays muted**, with no pink, magenta, or yellow. The owner asked for this on purpose, even though the reference clip itself is lime and violet. A test enforces it.
- **Tune Chroma split by comparing frames against the reference clip**, not from memory. Two earlier passes built from impressions of the clip missed it. Chroma updates at 20 Hz, so compare at 50 ms steps.

## Changesets

Add one with `npx changeset` for any change that users of the package will notice.

## Turning on releases

Publishing is off for now. To turn it on:

1. Add a `LICENSE` and a `license` field in `packages/glitch-decode/package.json`.
2. Make the repo public, and remove `"private": true` from `packages/glitch-decode/package.json`.
3. Add `repository` to that `package.json`, which npm provenance requires.
4. Publish the first version by hand, then set up npm trusted publishing for `release.yml`.
5. Set the repo variable `RELEASE_ENABLED` to `true`.
