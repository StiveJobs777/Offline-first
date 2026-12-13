const DB_NAME = 'offline-tracker-db';
const DB_VERSION = 1;

export function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('tasks')) {
        db.createObjectStore('tasks', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('outbox')) {
        db.createObjectStore('outbox', { keyPath: 'opId', autoIncrement: true });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function runStore(storeName, mode, action) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, mode);
    const req = action(tx.objectStore(storeName));
    tx.oncomplete = () => { db.close(); resolve(req.result); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}

export const getAllTasks = () => runStore('tasks', 'readonly', (s) => s.getAll());
export const getTask = (id) => runStore('tasks', 'readonly', (s) => s.get(id));
export const putTask = (task) => runStore('tasks', 'readwrite', (s) => s.put(task));
export const deleteTaskLocal = (id) => runStore('tasks', 'readwrite', (s) => s.delete(id));

export const enqueueOp = (op) => runStore('outbox', 'readwrite', (s) => s.add(op));
export const getOutbox = () => runStore('outbox', 'readonly', (s) => s.getAll());
export const removeOp = (opId) => runStore('outbox', 'readwrite', (s) => s.delete(opId));
export const updateOp = (op) => runStore('outbox', 'readwrite', (s) => s.put(op));

// Обновляет tasks данными сервера, не трогая то, что ещё ждёт отправки
export async function replaceAllSyncedTasks(serverTasks) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(['tasks', 'outbox'], 'readwrite');
    const tasks = tx.objectStore('tasks');
    const opsReq = tx.objectStore('outbox').getAll();

    opsReq.onsuccess = () => {
      const busy = new Set(opsReq.result.map((op) => op.taskId));
      const localReq = tasks.getAll();
      localReq.onsuccess = () => {
        for (const t of localReq.result) {
          if (t.syncStatus === 'synced' && !busy.has(t.id)) tasks.delete(t.id);
        }
        for (const t of serverTasks) {
          if (!busy.has(t.id)) tasks.put({ ...t, syncStatus: 'synced' });
        }
      };
    };
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onabort = () => { db.close(); reject(tx.error); };
  });
}
