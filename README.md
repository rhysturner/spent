# Spent — Receipt OCR (Local-first)

A small local-first React application that lets you scan receipt images with in-browser OCR (Tesseract.js) and save them locally using IndexedDB (via Dexie). The app is intended as a starting point / prototype for scanning receipts, extracting text, and keeping data on-device.

This repository contains the minimal scaffolding (Vite + React) and a simple UI to:
- Upload or capture receipt images
- Run OCR in the browser (Tesseract.js)
- Preview OCR output and a guessed total
- Save receipts (image + OCR text + metadata) to IndexedDB using Dexie
- List, view, copy, delete, and export saved receipts

Project layout (key files)
- `Spent/index.html` — Vite HTML entry
- `Spent/package.json` — project config and dependencies
- `Spent/src/main.jsx` — React entry point
- `Spent/src/App.jsx` — main UI and OCR flow
- `Spent/src/db.js` — Dexie DB wrapper and helper functions
- `Spent/src/index.css` — styles

Prerequisites
- Node.js (recommended >= 18)
- npm (or use yarn/pnpm)

Quick start (development)
1. Open a terminal and change to the project directory:
   - `cd "Spent"`
2. Install dependencies:
   - `npm install`
3. Start the dev server:
   - `npm run dev`
4. Open the URL printed by Vite (typically `http://localhost:5173`) in your browser.

Build & preview
- Build a production bundle: `npm run build`
- Preview the production build locally: `npm run preview`

Main features
- In-browser OCR using `tesseract.js` (no external OCR service required)
- Local-first storage in the browser using `dexie` (IndexedDB)
- Image preview and OCR text viewer
- Heuristic `guessTotalFromOCR` to extract a candidate total from OCR output
- Save metadata: merchant, total, timestamps
- List saved receipts, view details, copy OCR text, delete, and quick export (to clipboard)

How it works (high level)
1. The user uploads an image (or captures one via a device camera — camera support can be added).
2. The app shows a preview and runs OCR using `tesseract.js`. OCR runs in a worker thread under the hood.
3. OCR text is shown in the UI. A small heuristic extracts the largest numeric value from the OCR text as a candidate "total".
4. When the user saves, the app stores a record in IndexedDB using `dexie`. Each receipt record includes:
   - `imageDataUrl` (data URL of the image)
   - `ocrText`
   - `merchant` (user or heuristic-provided)
   - `total` (number)
   - `createdAt` / `updatedAt`
5. Saved receipts are listed in the sidebar and are available offline.

Notes, trade-offs & limitations
- Images are stored as data URLs in IndexedDB. This is straightforward and works for prototypes, but for many or large receipts:
  - Storing images as blobs or using a dedicated file/asset store is better to avoid large IndexedDB entries.
- OCR accuracy depends heavily on image quality, rotation, contrast, and noise. Tesseract.js is good for many cases but not perfect.
- The `guessTotalFromOCR` heuristic is simple: it extracts numeric-looking tokens and returns the largest number. It will fail on some receipts.
- No remote sync or authentication included. Data remains on-device.
- Currently language is English (`eng`). You can add other languages supported by Tesseract if needed.

Improving OCR quality (suggestions)
- Preprocess images before OCR:
  - Resize to a reasonable width (e.g. 1200–2000 px) while preserving clarity
  - Convert to grayscale and apply contrast/thresholding
  - Deskew / rotate to correct orientation
- Use Tesseract page segmentation modes (PSM) or config options for receipts (if you expect structured layouts).
- For heavy usage or better accuracy, consider a cloud OCR service (Google Vision API, AWS Textract, Azure OCR), especially for multi-language receipts or specialized parsing.
- Run OCR in a dedicated Web Worker (Tesseract's worker is already used, but you can further isolate heavy tasks).

Next steps / potential enhancements
- Camera capture (getUserMedia) with a mobile-friendly capture flow and automatic cropping.
- Image preprocessing (contrast, threshold, rotation correction) to boost OCR accuracy.
- Structured parsing: extract date, merchant, currency, items, taxes using rules or ML.
- Sync: optional remote sync (with user authentication) or peer sync (CouchDB / PouchDB) for cross-device access.
- Export / import: add downloadable JSON / ZIP with images, or CSV export of parsed fields.
- Better search: client-side full-text index (Fuse.js, Lunr) for fast searching across OCR text.
- Move images to blob store and keep small DB records with references.
- Add tests and CI, accessibility audits, and UX polish.

Troubleshooting
- OCR is slow / CPU spikes:
  - Large images are expensive to OCR — try resizing before OCR.
  - Use modern desktop browsers; mobile devices may take longer.
- IndexedDB errors:
  - Some browsers or private modes restrict IndexedDB. Check the browser console for errors.
- Tesseract worker loading failures:
  - Make sure the browser can fetch Tesseract worker resources. CORS or service worker rules may interfere.

Development notes
- The app uses:
  - `react` + `react-dom`
  - `vite` + `@vitejs/plugin-react`
  - `tesseract.js` for OCR
  - `dexie` for IndexedDB convenience
- Main app UI is in `Spent/src/App.jsx`. The DB wrapper is `Spent/src/db.js`.

License
- MIT (you can change this to your preferred license)

Contributing
- This project is a small prototype. If you want to extend it:
  - Fork the repository, make changes, and open a PR.
  - Open issues describing features or bugs you'd like addressed.

Contact / support
- If you want me to add specific features (camera capture, preprocessing, parsing receipts, export/import, or remote sync), tell me which direction you prefer and I can implement the next iteration.

Enjoy building with Spent — a simple local-first receipt scanner and OCR starter kit.# spent
