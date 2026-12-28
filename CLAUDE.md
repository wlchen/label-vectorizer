# CLAUDE.md

Label Vectorizer converts raster label artwork into clean SVG, entirely in the browser. Nothing is uploaded, and it must also
work when the page is opened as a local file. See [README.md](README.md) for the features, limits and layout.

## Build

```bash
python build.py      # inlines src/ into dist/Label Vectorizer.html
```

- Edit `src/`, never `dist/Label Vectorizer.html` by hand. Rebuild after each change and include the rebuilt page.
- There are no automated tests. Check a change in the browser with `samples/energy-label.png`, and say what was checked.
- A text line is replaced by a font only when the fit passes its checks. Otherwise the traced outline is kept.
- Page text is in English and Chinese: change both.

## Module and interface rules

Stay inside one module per piece of work. Changing a second module, or any public interface, needs a person's review first.

**Public interfaces here**

- `Vectorizer` (`core.js`): `convert`, `detectPalette`, `contours`, `fitContour`, `DEFAULTS`, the options and the result of `convert`
- `TextFit` (`textfit.js`): everything on the `api` object, including the settings the page writes to it (`auto`, `typed`, `cjkFamily`)
- `Ocr` (`ocr.js`): `load`, `readLine` and its `{ text, conf }` result
- The `textHook` contract between `core.js` and `textfit.js`
- The `/*__CORE__*/`-style marks that `build.py` replaces, and the files in `dist/ocr/`

**Rules**

- Treat every public interface as frozen, even inside the module you are working on.
- Before proposing an interface or cross-module change, use the `interface-change-review` skill. Write the request in
  `docs/change-requests/` and do not make the change until a person approves it.
- Never change an interface to make a test pass, simplify one implementation, or tidy up naming.
- Never copy code from another module or reach into its internals to avoid a review.
- Do not change behavior that callers rely on, even when the signature stays the same: return values, errors, units, order.
- `.claude/module-guard.json` holds the module map, and hooks enforce it. If blocked, continue with other in-scope work. Do
  not work around the block, and do not edit `.claude/`.
- Use the `change-evidence` skill for every code change and `long-run-delivery` for a long unattended run. They and
  `interface-change-review` are kept in the `coding-agent-skills` repo: do not edit the copies in `.claude/skills/`.
- A person approves a request by setting its status and adding its files to `approved_files` in
  `.claude/module-guard.json`, and removes them again once the change is merged.
- In the final report, list the changed files by module, and state "Interface changes: none" or name the approved request.
