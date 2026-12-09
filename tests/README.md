# Tests

Node (18+) harnesses that run the page script from `index.html` with a small fake DOM. They use fake Gemini responses, so no API key or network is needed. Run them from the repo root:

```
node tests/harness.mjs index.html tests/fixtures/claude_script.json          # Claude script cleanup, splitting, offline styles, checks
node tests/harness_old.mjs index.html tests/fixtures/old_short_a.txt /tmp/out  # old [tag] script; writes /tmp/out_prompt.txt and _skeleton.txt
node tests/harness_busy.mjs index.html tests/fixtures/old_short_a.txt all-busy   # 503 handling; scenarios: ok | all-busy | busy-then-ok | hang-then-ok | no-thinking | daily-both | daily-key1 | minute-then-ok
node tests/harness_long.mjs index.html tests/fixtures/long_episode.txt   # the main job: whole long episode, per-part retry, auto audio, summary
node tests/harness_quota.mjs index.html tests/fixtures/long_episode.txt  # go on with Gemini: backup text and TTS models, wait for the quota reset, never offline
node tests/harness_github.mjs index.html tests/fixtures/long_episode.txt  # section G: fake GitHub API (list, load, one commit, Short check)
node tests/harness_names.mjs index.html                                         # file names (long-N, next free short-N, long2-N) and the history
node headless/run.mjs --long tests/fixtures/long_episode.txt --out /tmp/vs-headless --episode northwind --fake   # headless run (GitHub Action), fake Gemini: writes 1.wav ... and voice-report.json
node tests/harness_audio.mjs index.html                                         # pause shortening, speed (time-stretch to 150 wpm), style palette; no GitHub code left
```

`harness.mjs` also takes a third argument: `export` writes the Gemini prompt and skeleton next to the fixture, and `check` checks a saved Gemini answer (`<fixture>_long_out.txt`, `<fixture>_shorts_out.txt`).

Fixtures are fictional ("Northwind Video"; `long_episode.txt` is a generated 13-minute episode with scenes and one 2.7-minute paragraph), not channel scripts. Expected results: `errors=0` everywhere; `all-busy` makes 5 attempts, stops and shows the "Try again" button (offline is never used automatically); `busy-then-ok` succeeds on attempt 3; `hang-then-ok` cancels a stuck request after 150 s and succeeds on attempt 2; `no-thinking` resends without thinkingConfig (not counted as an attempt); `daily-both` (both keys out of their daily quota) stops after one request per key and shows the reset time in Iran; `daily-key1` moves to key 2 at once; `minute-then-ok` waits the server's retryDelay (20 s + 2) and succeeds on attempt 2; `harness_busy.mjs` and `harness_long.mjs` turn "audio no matter what" off (they test the retries and NOT READY); `harness_long.mjs`, `harness_quota.mjs`, `harness_names.mjs` and `harness_audio.mjs` print `all passed`.
