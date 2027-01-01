# Change request: asynchronous convert with progress

- Status: approved (decided by the reviewer in chat on 2027-01-01; recorded by Claude at their request)
- Reviewer: wlchen
- Pull request: wlchen/label-vectorizer#1. The code was written on 2026-12-18, before these rules reached `main`, so this request
  comes after the implementation. It should be decided before the merge.

## Why the current module cannot solve this alone

The page must show how far a conversion has got, including redrawing text lines from fonts. `convert` runs in one block, so the
browser cannot paint until it returns. Only `core.js` and `textfit.js` know how much is done, and only `template.html` can draw it.

## Files to change outside the approved scope

- `src/core.js`: `convert`, and the call to the text hook
- `src/textfit.js`: `hook`, `fitTyped`, `fitTyped1`
- `src/template.html`: both callers of `convert`, and the progress bar
- `dist/Label Vectorizer.html`: rebuilt

## Interface before and after

```js
// before
Vectorizer.convert(px, w, h, opts)            // -> result; throws
opts.textHook({ cov, w, h, loops, color })    // -> { skip, d, top, lines }
TextFit.hook(ctx)                             // synchronous

// after
Vectorizer.convert(px, w, h, opts)            // -> Promise of the same result; rejects
opts.onProgress(f)                            // new, optional; f is 0..1; a returned promise is awaited
opts.textHook({ cov, w, h, loops, color, progress })  // -> { skip, d, lines }, or a promise of it
                                              //    progress: f => void or promise, or null
                                              //    lines[i].top: outline of a line redrawn from typed text
TextFit.hook(ctx)                             // asynchronous
```

- `top` moved from the hook's result to each line, so that `core.js` can decide per line whether it is painted above every colour.
  This belongs to the paint-order fix, not to the progress bar.
- Threading: conversions share the `TextFit` settings (`typed`, `auto`, `wdBias`), so only one may run at a time. Before, that could
  not go wrong. Now the caller must ensure it; the page does so with its `busy` flag.
- Errors: `convert` rejects instead of throwing.

## Affected modules and callers

- `src/template.html`: `run()` and the "Download all" handler. Both await the result. `opts()` passes `TextFit.hook`.
- No other caller in this repository. `core.js` also exports through `module.exports`; whether anyone outside uses it is unknown.

## Compatibility

- Source: breaking for any outside caller. `convert(...).svg` is `undefined` without `await`.
- Mixed versions of `core.js` and `textfit.js` lose text without an error: a new core ignores the old `top`. The shipped page cannot
  mix them, because `build.py` puts both into one file.
- Data: the fields of the result are unchanged.

## Alternatives inside the module, and why they are not enough

- **An animated bar of unknown length** (the previous state): shows activity, not progress.
- **A synchronous `onProgress` only**: the value changes, but the page cannot paint while `convert` runs.
- **A Web Worker**: also changes the interface. Fonts, canvas and opening the page as a local file are not verified there.
- **Add `convertAsync` and `TextFit.hookAsync` beside the synchronous versions**, sharing generator bodies. This meets the need and
  breaks nobody, at the cost of two entry points to maintain. **It is the better choice if anyone outside this page uses `convert`.**

## Strongest objection from the independent review

One change bundles three breaks, and the one in the hook is silent. Answer: this only affects outside users or mixed versions, and none
are known. If that is wrong, use the additive alternative and let `core.js` accept `top` in either place.

The review also reported these effects in the page, from reading the code. They are not fixed:

- Download and Copy stay enabled during a repeat conversion, so a click then saves the previous SVG.
- "Download all" does not check again for a finished result after waiting, so it can convert one image twice.
- An error thrown by `onProgress` inside the hook is caught there and costs that line or colour its font redraw.

## Tests that prove callers still work

- `tests/redrawn-lines.html`: where redrawn lines are painted, through the public `convert` and `textHook`.
- By hand in the browser: the sample converts and its line is redrawn; the bar was seen filling; `samples/energy-label.png` converts.
- Missing: "Download all" with several images.
