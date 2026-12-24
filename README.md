# Comic Vault — English Edition

A separate English-first edition of **Comic Vault** (276 series · 8,432 issues across DC, Absolute DC, Marvel, and X-Men) — kept completely separate from the original `comic-vault` repository.

## What's Included

- **English Catalog Titles**: All 6 collections, 276 series titles, 459 story arcs, and 8,432 issue names translated into comic-book English (while keeping Portuguese titles searchable too).
- **Automatic In-Page English Speech-Bubble Translation**: Enabled by default (`EN (Auto)`), with a selector in the reader toolbar to switch between **English (`EN`)**, **Spanish (`ES`)**, and **Original (`PT`)**.
- **Cross-Device Archive & PDF Reader**: Single-stream downloading, IndexedDB caching, pure-JS ZIP/CBZ extraction, `libarchive.js` WASM for RAR/CBR/7z, and local-file reader fallback.

## Deploy to Surge.sh

```bash
git clone https://github.com/stfu911/comic-vault-en.git
cd comic-vault-en
npx surge . comic-vault-en.surge.sh
```
