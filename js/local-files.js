/**
 * SYNTH OS v2.0 — IndexedDB Local Files Storage (LOCAL ONLY)
 * Stores large binary assets (CAD .stl/.step/.f3d, large PDFs, archives) locally
 * in the user's browser indexed by projectId, with automatic cleanup when a
 * project or account is deleted.
 */

const DB_NAME = 'synth_os_local_files';
const DB_VERSION = 1;
const STORE_NAME = 'files';
const MAX_LOCAL_FILE_BYTES = 250 * 1024 * 1024; // 250 MB safety cap

function isIndexedDbAvailable() {
  return typeof indexedDB !== 'undefined';
}

function openDatabase() {
  return new Promise((resolve, reject) => {
    if (!isIndexedDbAvailable()) {
      reject(new Error('Prohlížeč nepodporuje lokální úložiště IndexedDB.'));
      return;
    }

    const req = indexedDB.open(DB_NAME, DB_VERSION);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('by_project', 'projectId', { unique: false });
      }
    };

    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Nepodařilo se otevřít IndexedDB.'));
  });
}

function makeFileId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return 'lfile_' + crypto.randomUUID().slice(0, 12);
  }
  return 'lfile_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 7);
}

/**
 * Saves a File/Blob locally in IndexedDB linked to projectId.
 */
export async function saveLocalFile(projectId, file, meta = {}) {
  if (!projectId) throw new Error('Chybí ID projektu.');
  if (!file || !(file instanceof Blob)) throw new Error('Nebyl vybrán žádný soubor.');
  if (file.size > MAX_LOCAL_FILE_BYTES) {
    throw new Error('Soubor překračuje bezpečný limit 250 MB pro prohlížeč.');
  }

  const db = await openDatabase();
  const record = {
    id: makeFileId(),
    projectId: String(projectId),
    name: String(meta.name || file.name || 'Soubor').trim().slice(0, 200),
    fileName: String(file.name || meta.name || 'soubor.bin').slice(0, 255),
    description: String(meta.description || '').trim().slice(0, 1000),
    mimeType: String(file.type || 'application/octet-stream').slice(0, 120),
    byteSize: Number(file.size) || 0,
    blob: file,
    createdAt: Date.now()
  };

  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(record);
    tx.oncomplete = () => {
      db.close();
      resolve({
        id: record.id,
        projectId: record.projectId,
        name: record.name,
        fileName: record.fileName,
        description: record.description,
        mimeType: record.mimeType,
        byteSize: record.byteSize,
        createdAt: record.createdAt
      });
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Uložení lokálního souboru selhalo.'));
    };
  });
}

/**
 * Lists metadata of all locally stored files for a given projectId (newest first).
 */
export async function listLocalFiles(projectId) {
  if (!projectId || !isIndexedDbAvailable()) return [];

  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const index = tx.objectStore(STORE_NAME).index('by_project');
    const req = index.getAll(String(projectId));

    req.onsuccess = () => {
      db.close();
      const rows = (req.result || []).map((r) => ({
        id: r.id,
        projectId: r.projectId,
        name: r.name,
        fileName: r.fileName,
        description: r.description || '',
        mimeType: r.mimeType || 'application/octet-stream',
        byteSize: Number(r.byteSize) || 0,
        createdAt: Number(r.createdAt) || 0
      }));
      rows.sort((a, b) => b.createdAt - a.createdAt);
      resolve(rows);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Načtení lokálních souborů selhalo.'));
    };
  });
}

/**
 * Retrieves full local file record including Blob for download/preview.
 */
export async function getLocalFile(id) {
  if (!id) return null;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const req = tx.objectStore(STORE_NAME).get(String(id));
    req.onsuccess = () => {
      db.close();
      resolve(req.result || null);
    };
    req.onerror = () => {
      db.close();
      reject(req.error || new Error('Čtení lokálního souboru selhalo.'));
    };
  });
}

/**
 * Triggers a browser download for a locally stored IndexedDB file.
 */
export async function downloadLocalFile(id) {
  const record = await getLocalFile(id);
  if (!record || !record.blob) {
    throw new Error('Lokální soubor nebyl v tomto prohlížeči nalezen.');
  }

  const url = URL.createObjectURL(record.blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = record.fileName || record.name || 'soubor';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}

/**
 * Deletes a single local file from IndexedDB.
 */
export async function deleteLocalFile(id) {
  if (!id || !isIndexedDbAvailable()) return;
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(String(id));
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error || new Error('Smazání lokálního souboru selhalo.'));
    };
  });
}

/**
 * Deletes all local files belonging to a specific projectId (prevents orphaned files).
 */
export async function deleteLocalFilesForProject(projectId) {
  if (!projectId || !isIndexedDbAvailable()) return 0;

  let db;
  try {
    db = await openDatabase();
  } catch {
    return 0;
  }

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    const index = store.index('by_project');
    const req = index.getAllKeys(String(projectId));
    let removed = 0;

    req.onsuccess = () => {
      const keys = req.result || [];
      removed = keys.length;
      keys.forEach((key) => store.delete(key));
    };

    tx.oncomplete = () => {
      db.close();
      resolve(removed);
    };
    tx.onerror = () => {
      db.close();
      resolve(removed);
    };
  });
}

/**
 * Clears all locally stored files across all projects (used on GDPR full account purge).
 */
export async function clearAllLocalFiles() {
  if (!isIndexedDbAvailable()) return;
  let db;
  try {
    db = await openDatabase();
  } catch {
    return;
  }

  return new Promise((resolve) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).clear();
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      resolve();
    };
  });
}
