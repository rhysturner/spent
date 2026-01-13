import React, { useEffect, useRef, useState } from "react";
import Tesseract from "tesseract.js";
import {
  addReceipt,
  getAllReceipts,
  deleteReceipt,
  guessTotalFromOCR,
} from "./db";

import "./index.css";

/**
 * App.jsx
 *
 * Main application component for Spent - Receipt OCR
 *
 * Features:
 * - Upload or capture receipt images
 * - Run OCR via Tesseract.js (in-browser)
 * - Preview OCR text and image
 * - Save receipt (image + OCR text + guessed metadata) to local IndexedDB (Dexie)
 * - List saved receipts, view details, delete receipts
 *
 * Notes:
 * - Images are stored as data URLs. For large-scale apps consider storing Blobs
 *   or using a backend / filesystem.
 * - OCR runs in the browser and will consume CPU. For better performance in
 *   production consider running OCR on a worker / separate thread or using a remote OCR.
 */

/* ---------- Small helper components ---------- */

function Spinner({ size = 20, dark = false }) {
  return (
    <span
      className={`spinner ${dark ? "dark" : ""}`}
      style={{ width: size, height: size }}
    />
  );
}

function formatDate(iso) {
  if (!iso) return "";
  try {
    const d = new Date(iso);
    return d.toLocaleString();
  } catch {
    return iso;
  }
}

/* ---------- Main App Component ---------- */

export default function App() {
  // UI state
  const [imageDataUrl, setImageDataUrl] = useState(null);
  const [ocrText, setOcrText] = useState("");
  const [ocrRunning, setOcrRunning] = useState(false);
  const [ocrProgress, setOcrProgress] = useState(0); // 0..1
  const [receipts, setReceipts] = useState([]);
  const [selectedReceipt, setSelectedReceipt] = useState(null);
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");

  // Form fields for merchant/total override before save
  const [merchant, setMerchant] = useState("");
  const [total, setTotal] = useState("");

  const fileInputRef = useRef(null);

  // Camera capture state & refs
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const [isCameraOn, setIsCameraOn] = useState(false);

  useEffect(() => {
    loadReceipts();
    // cleanup camera on unmount
    return () => {
      try {
        if (streamRef.current) {
          streamRef.current.getTracks().forEach((t) => {
            try {
              t.stop();
            } catch (e) {
              /* ignore */
            }
          });
          streamRef.current = null;
        }
      } catch (e) {
        // ignore cleanup errors
      }
    };
  }, []);

  async function loadReceipts() {
    try {
      const list = await getAllReceipts();
      setReceipts(list);
    } catch (err) {
      console.error("Failed to load receipts", err);
      setStatus("Failed to load receipts");
    }
  }

  // Convert File to data URL
  function fileToDataUrl(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = () => {
        reader.abort();
        reject(new Error("Failed to read file"));
      };
      reader.onload = () => {
        resolve(reader.result);
      };
      reader.readAsDataURL(file);
    });
  }

  // Camera helpers: start/stop preview and capture frame
  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setStatus("Camera not supported in this browser");
      return;
    }
    try {
      setStatus("Starting camera...");
      const constraints = {
        video: { facingMode: "environment" },
        audio: false,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        try {
          await videoRef.current.play();
        } catch (e) {
          // play() may be blocked until user gesture; still set state
        }
      }
      setIsCameraOn(true);
      setStatus("");
    } catch (err) {
      console.error("startCamera error", err);
      setStatus("Unable to access camera");
    }
  }

  function stopCamera() {
    try {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => {
          try {
            t.stop();
          } catch (e) {
            /* ignore */
          }
        });
        streamRef.current = null;
      }
      if (videoRef.current) {
        try {
          videoRef.current.pause();
        } catch (e) {}
        try {
          videoRef.current.srcObject = null;
        } catch (e) {}
      }
    } catch (e) {
      // ignore
    }
    setIsCameraOn(false);
    setStatus("");
  }

  function captureFromCamera() {
    if (!videoRef.current) {
      setStatus("No camera available");
      return;
    }
    const video = videoRef.current;
    // create or reuse canvas to capture current frame
    let canvas = canvasRef.current;
    if (!canvas) {
      canvas = document.createElement("canvas");
      canvasRef.current = canvas;
    }
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    // draw current frame
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    setImageDataUrl(dataUrl);
    setOcrText("");
    setMerchant("");
    setTotal("");
    setStatus("Captured photo from camera");
    // Optionally stop camera after capture:
    stopCamera();
  }

  // Handle selecting an image file (upload)
  async function handleFileChange(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    setStatus("Loading image...");
    try {
      const dataUrl = await fileToDataUrl(file);
      setImageDataUrl(dataUrl);
      setOcrText("");
      setMerchant("");
      setTotal("");
      setStatus("");
    } catch (err) {
      console.error(err);
      setStatus("Failed to load image");
    } finally {
      // reset input so same file can be selected again
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  // Run OCR on the currently selected image
  async function runOCR() {
    if (!imageDataUrl) {
      setStatus("No image to scan");
      return;
    }

    setOcrRunning(true);
    setOcrProgress(0);
    setStatus("Starting OCR...");

    try {
      // Tesseract needs a worker; we use the promise-based API and track progress
      const worker = Tesseract.createWorker({
        logger: (m) => {
          // m: { status, progress, jobId }
          if (
            m.status === "recognizing text" &&
            typeof m.progress === "number"
          ) {
            setOcrProgress(m.progress);
            setStatus(`Recognizing text — ${Math.round(m.progress * 100)}%`);
          } else if (m.status) {
            setStatus(m.status);
          }
        },
      });

      await worker.load();
      await worker.loadLanguage("eng");
      await worker.initialize("eng");

      // For receipts with numbers and punctuation, configure tesseract to better detect digits
      // We can set a whitelist, but for general receipts keep default.
      const {
        data: { text },
      } = await worker.recognize(imageDataUrl);

      await worker.terminate();

      setOcrText(text || "");
      setStatus("OCR complete");
      setOcrProgress(1);

      // Try to auto-fill merchant and total fields using simple heuristics
      setMerchant(guessMerchantFromText(text) || "");
      const guessed = guessTotalFromOCR(text);
      setTotal(guessed != null ? String(guessed) : "");
    } catch (err) {
      console.error("OCR error", err);
      setStatus("OCR failed: " + (err.message || String(err)));
    } finally {
      setOcrRunning(false);
    }
  }

  // Heuristic to guess merchant name: take the first non-empty line of OCR text that looks like words
  function guessMerchantFromText(text) {
    if (!text) return null;
    const lines = text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (!lines.length) return null;
    // The first line is often the merchant name if it contains letters and is short
    for (const line of lines.slice(0, 5)) {
      // skip lines that just contain numbers or generic words like 'receipt'
      if (/^[\d\W]+$/.test(line)) continue;
      if (/receipt/i.test(line)) continue;
      // prefer short-ish lines as merchant
      if (line.length <= 60) return line;
    }
    // fallback to first line
    return lines[0] || null;
  }

  // Save current image + ocr to DB
  async function handleSave() {
    if (!imageDataUrl) {
      setStatus("Nothing to save");
      return;
    }
    setStatus("Saving...");
    try {
      const parsedTotal = parseFloat(
        String(total || "").replace(/[^0-9.-]+/g, "")
      );
      const totalNum = Number.isFinite(parsedTotal) ? parsedTotal : null;

      const id = await addReceipt({
        imageDataUrl,
        ocrText,
        merchant: merchant || null,
        total: totalNum,
        date: null,
      });

      setStatus("Saved");
      // reload list
      await loadReceipts();
      // clear preview (optional)
      setImageDataUrl(null);
      setOcrText("");
      setMerchant("");
      setTotal("");
      setSelectedReceipt(await (await getAllReceipts())[0]); // choose latest
    } catch (err) {
      console.error("Save failed", err);
      setStatus("Failed to save");
    }
  }

  async function handleDelete(id) {
    if (!confirm("Delete this receipt?")) return;
    try {
      await deleteReceipt(id);
      setStatus("Deleted");
      if (selectedReceipt && selectedReceipt.id === id)
        setSelectedReceipt(null);
      await loadReceipts();
    } catch (err) {
      console.error("Delete failed", err);
      setStatus("Delete failed");
    }
  }

  // When a saved receipt is selected, show it
  function openReceipt(receipt) {
    setSelectedReceipt(receipt);
  }

  // Filter receipts by query (client-side)
  const filteredReceipts = receipts.filter((r) => {
    if (!query) return true;
    const joined = [
      r.merchant || "",
      r.ocrText || "",
      r.notes || "",
      r.date || "",
      String(r.total || ""),
    ]
      .join(" ")
      .toLowerCase();
    return joined.includes(query.toLowerCase());
  });

  // Render
  return (
    <div className="container app">
      <header className="app-header">
        <div>
          <h1 className="app-title">Spent</h1>
          <div className="app-sub small">
            Scan receipts with OCR — local-first (IndexedDB)
          </div>
        </div>

        <div className="controls">
          <label className="btn input-file" title="Upload receipt image">
            Upload image
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              onChange={handleFileChange}
              aria-label="Upload receipt image"
            />
          </label>

          <button
            className={`btn ${isCameraOn ? "" : "btn-primary"}`}
            onClick={async () => {
              if (isCameraOn) {
                stopCamera();
              } else {
                await startCamera();
              }
            }}
            title="Start or stop camera"
          >
            {isCameraOn ? "Stop Camera" : "Open Camera"}
          </button>

          <button
            className={`btn btn-primary ${!imageDataUrl ? "disabled" : ""}`}
            onClick={runOCR}
            disabled={!imageDataUrl || ocrRunning}
            title="Run OCR on the selected image"
          >
            {ocrRunning ? <Spinner dark /> : "Scan (OCR)"}
          </button>

          <button
            className="btn"
            onClick={handleSave}
            disabled={!imageDataUrl || ocrRunning}
            title="Save current scanned receipt to local database"
          >
            Save
          </button>

          <button
            className="btn"
            onClick={() => {
              if (isCameraOn) {
                captureFromCamera();
              }
            }}
            disabled={!isCameraOn}
            title="Capture photo from camera"
          >
            Capture
          </button>

          <div style={{ minWidth: 180 }}>
            <input
              className="input"
              placeholder="Search saved receipts..."
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search receipts"
            />
          </div>
        </div>
      </header>

      <main className="main-grid">
        <section className="preview card">
          {!imageDataUrl && !isCameraOn ? (
            <div className="placeholder">
              <div style={{ marginBottom: 10 }}>
                <strong>No image selected</strong>
              </div>
              <div className="muted small">
                Use "Upload image" or "Open Camera" to take a receipt photo,
                then click Scan.
              </div>
            </div>
          ) : (
            <>
              <div
                style={{ display: "flex", gap: 12, alignItems: "flex-start" }}
              >
                <div style={{ flex: 1 }}>
                  {isCameraOn && !imageDataUrl ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      style={{ width: "100%", borderRadius: 6 }}
                    />
                  ) : (
                    <img src={imageDataUrl} alt="Receipt preview" />
                  )}
                </div>

                <div style={{ width: 260 }}>
                  <div
                    className="details card"
                    style={{ display: "flex", flexDirection: "column", gap: 8 }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                      }}
                    >
                      <div className="small muted">Preview</div>
                      <div className="small muted">{status}</div>
                    </div>

                    <label className="small muted">Merchant</label>
                    <input
                      className="input"
                      value={merchant}
                      onChange={(e) => setMerchant(e.target.value)}
                    />

                    <label className="small muted">Total</label>
                    <input
                      className="input"
                      value={total}
                      onChange={(e) => setTotal(e.target.value)}
                    />

                    <div
                      style={{
                        display: "flex",
                        gap: 8,
                        justifyContent: "flex-end",
                        marginTop: 6,
                      }}
                    >
                      <button
                        className="btn"
                        onClick={() => {
                          setImageDataUrl(null);
                          setOcrText("");
                          setMerchant("");
                          setTotal("");
                        }}
                      >
                        Clear
                      </button>
                      <button
                        className="btn btn-primary"
                        onClick={handleSave}
                        disabled={ocrRunning}
                      >
                        Save
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                  }}
                >
                  <div className="small muted">OCR result</div>
                  <div className="small muted">
                    {ocrRunning ? (
                      <>
                        <Spinner dark size={14} />{" "}
                        {Math.round((ocrProgress || 0) * 100)}%
                      </>
                    ) : (
                      <span>{ocrText ? "Done" : "Not scanned"}</span>
                    )}
                  </div>
                </div>

                <div className="ocr-result" aria-live="polite">
                  {ocrText || (
                    <span className="muted">
                      OCR output will appear here after scanning.
                    </span>
                  )}
                </div>
              </div>
            </>
          )}
        </section>

        <aside className="sidebar">
          <div
            className="card list-header"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
            }}
          >
            <div>
              <div className="list-title">Saved Receipts</div>
              <div className="small muted">{receipts.length} total</div>
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                className="btn"
                onClick={async () => {
                  setStatus("Refreshing...");
                  await loadReceipts();
                  setStatus("");
                }}
                title="Reload receipts"
              >
                Refresh
              </button>
              <button
                className="btn"
                onClick={() => {
                  // quick export: copy JSON to clipboard
                  (async () => {
                    try {
                      const exportData = { receipts };
                      await navigator.clipboard.writeText(
                        JSON.stringify(exportData, null, 2)
                      );
                      setStatus("Exported receipts JSON to clipboard");
                    } catch (err) {
                      console.error(err);
                      setStatus("Export failed");
                    }
                  })();
                }}
                title="Copy receipts JSON to clipboard"
              >
                Export
              </button>
            </div>
          </div>

          <div className="receipt-list card" role="list">
            {filteredReceipts.length === 0 ? (
              <div className="muted small" style={{ padding: 12 }}>
                No receipts found.
              </div>
            ) : (
              filteredReceipts.map((r) => (
                <div
                  key={r.id}
                  className="receipt-card"
                  role="listitem"
                  tabIndex={0}
                  onClick={() => openReceipt(r)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") openReceipt(r);
                  }}
                >
                  <div className="receipt-thumb" aria-hidden>
                    {r.imageDataUrl ? (
                      <img src={r.imageDataUrl} alt="thumbnail" />
                    ) : (
                      <div className="muted small">Image</div>
                    )}
                  </div>

                  <div className="receipt-meta">
                    <div className="name">
                      {r.merchant ||
                        (r.ocrText ? r.ocrText.split("\n")[0] : "Untitled")}
                    </div>
                    <div className="date small muted">
                      {formatDate(r.createdAt)}
                    </div>
                  </div>

                  <div className="receipt-actions">
                    <div className="small muted" title="Total">
                      {r.total != null ? `$${Number(r.total).toFixed(2)}` : ""}
                    </div>
                    <button
                      className="btn"
                      onClick={(ev) => {
                        ev.stopPropagation();
                        if (confirm("Delete receipt?")) handleDelete(r.id);
                      }}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>

          <div className="card">
            <div className="small muted" style={{ marginBottom: 6 }}>
              Details
            </div>

            {selectedReceipt ? (
              <>
                <div style={{ display: "flex", gap: 12 }}>
                  <div style={{ width: 110 }}>
                    {selectedReceipt.imageDataUrl ? (
                      <img
                        src={selectedReceipt.imageDataUrl}
                        alt="selected receipt"
                        style={{ width: "100%", borderRadius: 6 }}
                      />
                    ) : (
                      <div className="muted small" style={{ padding: 12 }}>
                        No image
                      </div>
                    )}
                  </div>

                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>
                      {selectedReceipt.merchant || "—"}
                    </div>
                    <div className="small muted">
                      {formatDate(selectedReceipt.createdAt)}
                    </div>

                    <div style={{ marginTop: 8 }}>
                      <div className="small muted">Total</div>
                      <div className="total">
                        {selectedReceipt.total != null
                          ? `$${Number(selectedReceipt.total).toFixed(2)}`
                          : "—"}
                      </div>
                    </div>
                  </div>
                </div>

                <div style={{ marginTop: 10 }}>
                  <div className="small muted">OCR text</div>
                  <div className="ocr-result">
                    {selectedReceipt.ocrText || (
                      <span className="muted">No OCR text</span>
                    )}
                  </div>
                </div>

                <div
                  style={{
                    display: "flex",
                    gap: 8,
                    justifyContent: "flex-end",
                    marginTop: 8,
                  }}
                >
                  <button
                    className="btn"
                    onClick={() => {
                      // copy OCR text to clipboard
                      navigator.clipboard.writeText(
                        selectedReceipt.ocrText || ""
                      );
                      setStatus("Copied OCR text to clipboard");
                    }}
                  >
                    Copy OCR
                  </button>

                  <button
                    className="btn"
                    onClick={() => {
                      // open a new tab showing image only
                      if (selectedReceipt.imageDataUrl) {
                        const w = window.open();
                        w.document.write(
                          `<img src="${selectedReceipt.imageDataUrl}" style="max-width:100%"/>`
                        );
                      }
                    }}
                  >
                    Open Image
                  </button>

                  <button
                    className="btn btn-danger"
                    onClick={() => {
                      if (confirm("Delete selected receipt?"))
                        handleDelete(selectedReceipt.id);
                    }}
                  >
                    Delete
                  </button>
                </div>
              </>
            ) : (
              <div className="muted small">
                Select a saved receipt to view details.
              </div>
            )}
          </div>
        </aside>
      </main>

      <footer style={{ marginTop: 18, textAlign: "center" }}>
        <div className="small muted">Status: {status || "idle"}</div>
        <div className="small muted" style={{ marginTop: 6 }}>
          Spent — local receipt scanner • OCR runs in your browser using
          Tesseract.js • Data stored locally in IndexedDB
        </div>
      </footer>
    </div>
  );
}
