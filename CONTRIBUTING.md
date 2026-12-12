# Contributing

```bash
npm install
npm run dev      # app with hot reload
npm test         # engine tests
npm run typecheck
```

Keep the engine (`src/main/engine/`) free of Electron imports: it is tested with plain
`node --test`, and anything that imports `electron` cannot be.

New behaviour in the engine should come with a test. The test server in `tests/test-server.mjs`
can throttle responses, drop a connection mid-body, ignore `Range` and record every request, so
most download edge cases can be reproduced locally.
