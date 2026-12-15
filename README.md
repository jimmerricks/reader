# Zotero PDF/EPUB/HTML reader and annotator

> **This is a modified version** of [zotero/reader](https://github.com/zotero/reader), made
> for the built-in reader of [Zoot Suit](https://github.com/jimmerricks/zoot-suit), an
> Android app for Zotero libraries. Branch `development` (from upstream's `5581a8da`) adds
> touch text selection with handles and a magnifier, insets for host bars, memory release,
> a zoom fix for Chromium before 128 and the removal of resource hints, among others; the
> commit history lists each change and its date. Its pdf.js is
> [jimmerricks/pdf.js](https://github.com/jimmerricks/pdf.js). Licence: AGPL-3.0, as upstream.

## Build

Clone the repository:

```
git clone https://github.com/zotero/reader --recursive
```

With Node 18+, run the following:

```
NODE_OPTIONS=--openssl-legacy-provider npm i
NODE_OPTIONS=--openssl-legacy-provider npm run build
```

This will produce `dev`, `web` and `zotero` builds in the `build/` directory.

## Development

Run `npm start` and open http://localhost:3000/dev/reader.html.

