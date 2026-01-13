/**
 * Dexie DB wrapper for Spent - Receipt OCR app
 *
 * Responsibilities:
 * - Define a local-first IndexedDB schema for receipts using Dexie
 * - Provide typed helper functions for CRUD and import/export
 *
 * Notes:
 * - Receipts store the image as a data URL (base64) in `imageDataUrl`. In a
 *   production app you may want to store images separately (FileSystem / blob store)
 *   to avoid very large IndexedDB entries.
 * - `items` is an array of { name, price, qty } objects — stored as JSON.
 * - This file uses JSDoc typedefs so editors get type hints in JS projects.
 */

import Dexie from "dexie";

/**
 * @typedef {Object} ReceiptItem
 * @property {string} name
 * @property {number} price
 * @property {number} [qty]
 */

/**
 * @typedef {Object} Receipt
 * @property {number} [id] - auto-incremented primary key
 * @property {string} imageDataUrl - base64/png data URL of the receipt image
 * @property {string} ocrText - raw text extracted by OCR
 * @property {string} [merchant]
 * @property {number} [total]
 * @property {string} [currency]
 * @property {string} [notes]
 * @property {ReceiptItem[]} [items]
 * @property {string} [date] - ISO date string parsed from receipt (or user-supplied)
 * @property {string} createdAt - ISO date string when saved locally
 * @property {string} updatedAt - ISO date string when last updated
 */

/**
 * Initialize Dexie database and define the schema.
 *
 * receipts table:
 *  - ++id: primary key
 *  - createdAt: timestamp used for sorting
 *  - merchant, total, date: searchable fields
 *
 * Additional indexes can be added as needed.
 */
class SpentDB extends Dexie {
  constructor() {
    super("SpentDB");
    this.version(1).stores({
      // Use createdAt for sorting; other fields are useful indexes for queries.
      receipts: "++id, createdAt, merchant, total, date",
    });

    // Map table for typed access
    this.receipts = this.table("receipts");
  }
}

/** @type {SpentDB} */
const db = new SpentDB();

/**
 * Create and save a new receipt.
 *
 * @param {Object} input
 * @param {string} input.imageDataUrl
 * @param {string} input.ocrText
 * @param {string} [input.merchant]
 * @param {number} [input.total]
 * @param {string} [input.currency]
 * @param {ReceiptItem[]} [input.items]
 * @param {string} [input.date]
 * @param {string} [input.notes]
 * @returns {Promise<number>} inserted id
 */
export async function addReceipt(input) {
  const now = new Date().toISOString();
  const receipt = {
    imageDataUrl: input.imageDataUrl || "",
    ocrText: input.ocrText || "",
    merchant: input.merchant || "",
    total: typeof input.total === "number" ? input.total : null,
    currency: input.currency || "USD",
    items: Array.isArray(input.items) ? input.items : [],
    date: input.date || null,
    notes: input.notes || "",
    createdAt: now,
    updatedAt: now,
  };
  return db.receipts.add(receipt);
}

/**
 * Get a single receipt by id.
 * @param {number} id
 * @returns {Promise<Receipt | undefined>}
 */
export function getReceipt(id) {
  return db.receipts.get(id);
}

/**
 * Get all receipts, sorted by createdAt (desc or asc).
 * @param {'desc'|'asc'} [order='desc']
 * @returns {Promise<Receipt[]>}
 */
export async function getAllReceipts(order = "desc") {
  // createdAt is stored as ISO strings so sorting lexicographically works
  if (order === "asc") {
    return db.receipts.orderBy("createdAt").toArray();
  } else {
    return db.receipts.orderBy("createdAt").reverse().toArray();
  }
}

/**
 * Update a receipt partially.
 * @param {number} id
 * @param {Partial<Receipt>} updates
 * @returns {Promise<number>} number of rows modified (0 or 1)
 */
export async function updateReceipt(id, updates) {
  if (!id) return 0;
  const sanitized = { ...updates, updatedAt: new Date().toISOString() };
  // Dexie update returns number of rows modified
  return db.receipts.update(id, sanitized);
}

/**
 * Delete a receipt.
 * @param {number} id
 * @returns {Promise<void>}
 */
export async function deleteReceipt(id) {
  return db.receipts.delete(id);
}

/**
 * Clear the entire receipts table.
 * Use with caution.
 * @returns {Promise<void>}
 */
export async function clearAllReceipts() {
  return db.receipts.clear();
}

/**
 * Search receipts by merchant name or OCR text (simple substring match).
 * For more advanced search you'd add indexes or use a client-side full-text index.
 *
 * @param {string} q
 * @returns {Promise<Receipt[]>}
 */
export async function searchReceipts(q) {
  if (!q) return getAllReceipts();
  const term = q.toLowerCase();

  // Dexie doesn't provide built-in full-text search. Read all entries and filter.
  // This is OK for small datasets (typical for local receipts). For many records,
  // consider using an indexed search library (lunr, fuse.js) or add more indexes.
  const all = await db.receipts.toArray();
  return all.filter((r) => {
    const fields = [
      String(r.merchant || ""),
      String(r.ocrText || ""),
      String(r.notes || ""),
      String(r.date || ""),
    ].join(" ").toLowerCase();
    return fields.includes(term);
  });
}

/**
 * Export DB receipts to a JSON object (safe for copy/download).
 * @returns {Promise<{ receipts: Receipt[] }>}
 */
export async function exportToJson() {
  const receipts = await db.receipts.toArray();
  // Remove potentially very large fields if you want lighter export (optionally)
  return { receipts };
}

/**
 * Import receipts from a JSON object exported by `exportToJson`.
 * - If an incoming receipt has an `id`, it will be ignored and a new id will be created.
 * - updatedAt/createdAt are preserved if present, otherwise set to now.
 *
 * @param {{ receipts: Receipt[] }} data
 * @returns {Promise<number[]>} array of created ids
 */
export async function importFromJson(data) {
  if (!data || !Array.isArray(data.receipts)) return [];
  const now = new Date().toISOString();
  const receipts = data.receipts.map((r) => ({
    imageDataUrl: r.imageDataUrl || "",
    ocrText: r.ocrText || "",
    merchant: r.merchant || "",
    total: typeof r.total === "number" ? r.total : null,
    currency: r.currency || "USD",
    items: Array.isArray(r.items) ? r.items : [],
    date: r.date || null,
    notes: r.notes || "",
    createdAt: r.createdAt || now,
    updatedAt: r.updatedAt || now,
  }));
  return db.transaction("rw", db.receipts, async () => {
    const ids = [];
    for (const rec of receipts) {
      // add returns new id
      // eslint-disable-next-line no-await-in-loop
      const id = await db.receipts.add(rec);
      ids.push(id);
    }
    return ids;
  });
}

/**
 * A small helper to compute an approximate total from OCR text when OCR doesn't produce structured items.
 * This extracts numbers and returns the largest one as a candidate total. It's a heuristic.
 *
 * @param {string} ocrText
 * @returns {number|null}
 */
export function guessTotalFromOCR(ocrText) {
  if (!ocrText) return null;
  // Find currency-like numbers: 12.34, 1,234.56
  const matches = ocrText.match(/\\d{1,3}(?:[.,]\\d{3})*(?:[.,]\\d{2})?/g);
  if (!matches) return null;

  // Normalize matches to numbers and take the largest plausible value
  const nums = matches
    .map((s) => {
      // Remove thousands separators and normalize decimal separator to '.'
      const normalized = s.replace(/,/g, "");
      const n = parseFloat(normalized);
      return Number.isFinite(n) ? n : null;
    })
    .filter((n) => n !== null);

  if (!nums.length) return null;
  // Heuristic: highest number is often the total
  return Math.max(...nums);
}

export default db;
