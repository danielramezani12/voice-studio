# Tests

Node (18+) harnesses that run the page script from `index.html` with a small fake DOM. They use fake Gemini responses, so no API key or network is needed. Run them from the repo root:

```
node tests/harness.mjs index.html tests/fixtures/claude_script.json          # Claude script cleanup, splitting, offline styles, checks
node tests/harness_old.mjs index.html tests/fixtures/old_short_a.txt /tmp/out  # old [tag] script; writes /tmp/out_prompt.txt and _skeleton.txt
node tests/harness_busy.mjs index.html tests/fixtures/old_short_a.txt main-busy  # 503 handling; scenarios: ok | main-busy | all-busy
node tests/harness_audio.mjs index.html                                         # pause shortening, speed (time-stretch to 150 wpm), style palette; no GitHub code left
```

`harness.mjs` also takes a third argument: `export` writes the Gemini prompt and skeleton next to the fixture, and `check` checks a saved Gemini answer (`<fixture>_long_out.txt`, `<fixture>_shorts_out.txt`).

Fixtures are fictional ("Northwind Video"), not channel scripts. Expected results: `errors=0` everywhere; `main-busy` falls back to a second model, and `all-busy` to offline styles; `harness_audio.mjs` prints `all passed`.
