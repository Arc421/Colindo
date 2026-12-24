# Contributing

Bugs and ideas: [open an issue](https://github.com/Arc421/colindo/issues/new/choose). Flaws: see [SECURITY.md](SECURITY.md).

## Run your copy

Clone into a folder named `colindo`, then, from its parent: `claude --plugin-dir ./colindo`.

## Tests

```bash
for f in config colindo day guard memory outputs doctor awake risky night; do node hooks/$f.js --test; done
node scripts/receipt.js --test
node tests/test_awake.js
node tests/test_day.js
node tests/test_night.js    # a whole night in the real Claude Code, with a scripted model
python3 tests/test_scripts.py
python3 tests/test_images.py
claude plugin test .       # the band
claude plugin validate .   # on Windows, py -3 replaces python3
```

## Rules of the house

- Standard library only: Node and Python, no dependency to install.
- New logic comes with its self-check.
- No telemetry.
- Below level `strict`, never refuse another plugin's work.
