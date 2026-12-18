# Label Vectorizer

Converts raster label artwork (PNG, JPG, BMP, TIFF, WebP, GIF) into clean SVG, entirely in the browser. Built for packaging and compliance labels:
QR / 2D codes, logos, certification marks, and small Chinese / Latin text.

## Use

Open `dist/Label Vectorizer.html` in Chrome or Edge and keep the `dist/ocr/` folder next to it. Nothing is uploaded; images
stay on the computer.

1. Open or drop images. Each is converted straight away.
2. Text lines are read automatically (first use loads the recognition model, about 25 MB) and redrawn from installed
   fonts. Lines marked "recognised – check" must be compared with their picture; correct the text box and press Enter
   if a line is wrong, or untick "use font" to keep the traced outline.
3. Download the SVG.

## What it does

- **Tracing** – colour layers found from the image, sub-pixel outlines, straight edges and corners kept sharp, curves fitted
  as Béziers, shallow curve-to-line joins bridged with an arc ("Round the joins").
- **2D codes** – rebuilt as exact squares from the module grid (no decoding needed).
- **Text** – each line's wording comes from on-device recognition or from the user; the line is then fitted with an
  installed font (size, position, width, letter-spacing, stroke weight) and drawn as outlines. A line is only replaced
  when the fit passes its checks; otherwise the traced outline is kept.

## Limits

- Recognition can misread characters. Every recognised line needs a human check before the SVG is used.
- Replaced text uses the fonts installed on the computer, so glyph shapes can differ slightly from the original.
- Text set in a face that is not installed (for example wide display lettering) stays traced.
- TIFF files compressed with JPEG are refused (save them as LZW / uncompressed TIFF or PNG); other TIFFs are decoded in the page.
- Tested in Chromium on Linux; not verified on other browsers.

## Layout

| Path | Contents |
|---|---|
| `src/core.js` | tracing engine (`Vectorizer`) |
| `src/textfit.js` | font fitting for text lines (`TextFit`) |
| `src/ocr.js` | text recognition wrapper (`Ocr`) |
| `src/template.html` | page and UI (English / 中文) |
| `src/vendor/` | TIFF decoding: UTIF.js and pako (inflate) |
| `build.py` | inlines `src/` into `dist/Label Vectorizer.html` |
| `dist/ocr/` | recognition runtime and model, loaded on first use |
| `samples/energy-label.png` | a test image |

Rebuild after editing `src/`: `python build.py`

## Third-party components

- PP-OCRv3 Chinese/English recognition model from PaddleOCR (Apache-2.0), in `dist/ocr/rec.b64.js` (base64 of the ONNX file).
- ONNX Runtime Web 1.17.3 (MIT): `dist/ocr/ort.wasm.min.js`, `ort-wasm-simd.wasm`, and `wasm.b64.js` (base64 of the same
  WebAssembly file, used when the page is opened as a local file).
- UTIF.js 3.1.0 (MIT) and pako 1.0.11 (MIT and Zlib), inlined into the page for TIFF decoding.

## License

Apache License 2.0 – see `LICENSE`. Bundled third-party components keep their own licenses; see `NOTICE`.
