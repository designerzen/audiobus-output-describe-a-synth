import type { SavedPatch } from "./types.js";

export type BankEntry = {
  id: string;
  name: string;
  savedAt: number;
  patch: SavedPatch;
};

const DB_NAME = "describe-synth-bank-v1";
const STORE = "patches";
const MAX_ENTRIES = 24;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Failed to open patch bank."));
  });
}

/** Local persistent patch bank (IndexedDB with clean in-memory fallback). */
export class PatchBank {
  private memory: BankEntry[] = [];

  async list(): Promise<BankEntry[]> {
    try {
      const db = await openDb();
      return await new Promise<BankEntry[]>((resolve, reject) => {
        const tx = db.transaction(STORE, "readonly");
        const req = tx.objectStore(STORE).getAll();
        req.onsuccess = () => {
          db.close();
          resolve((req.result as BankEntry[]).sort((a, b) => b.savedAt - a.savedAt));
        };
        req.onerror = () => { db.close(); reject(req.error); };
      });
    } catch {
      return [...this.memory].sort((a, b) => b.savedAt - a.savedAt);
    }
  }

  async save(name: string, patch: SavedPatch): Promise<BankEntry> {
    const entry: BankEntry = {
      id: `patch-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: name.trim().slice(0, 80) || patch.description.slice(0, 60) || "Untitled sound",
      savedAt: Date.now(),
      patch,
    };
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).put(entry);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      });
      const all = await this.list();
      if (all.length > MAX_ENTRIES) {
        await Promise.all(all.slice(MAX_ENTRIES).map(old => this.remove(old.id)));
      }
    } catch {
      this.memory.unshift(entry);
      if (this.memory.length > MAX_ENTRIES) this.memory.length = MAX_ENTRIES;
    }
    return entry;
  }

  async remove(id: string): Promise<void> {
    try {
      const db = await openDb();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(STORE, "readwrite");
        tx.objectStore(STORE).delete(id);
        tx.oncomplete = () => { db.close(); resolve(); };
        tx.onerror = () => { db.close(); reject(tx.error); };
      });
    } catch {
      this.memory = this.memory.filter(item => item.id !== id);
    }
  }
}
