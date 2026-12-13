import { getOutbox, removeOp, updateOp, getTask, putTask, deleteTaskLocal } from './db.js';

let isSyncing = false;

function sendOperationToServer(op) {
  const url = op.type === 'CREATE' ? '/api/tasks' : `/api/tasks/${op.taskId}`;
  const method = { CREATE: 'POST', UPDATE: 'PATCH', DELETE: 'DELETE' }[op.type];
  const options = { method };
  if (op.type !== 'DELETE') {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(op.payload);
  }
  return fetch(url, options);
}

export async function syncOutbox(onProgress) {
  if (isSyncing || !navigator.onLine) return { skipped: true };
  isSyncing = true;
  let sent = 0;
  let errors = 0;

  try {
    // очередь перечитывается каждый раз: новые операции тоже уйдут
    let queue = await getOutbox();
    while (queue.length) {
      const op = queue[0];
      let res = null;
      try { res = await sendOperationToServer(op); } catch { /* нет связи */ }

      // сетевая ошибка или 5xx: останавливаемся, порядок FIFO сохраняется
      if (!res || res.status >= 500) {
        await updateOp({ ...op, retries: op.retries + 1, lastAttempt: Date.now() });
        errors++;
        break;
      }

      await removeOp(op.opId);
      queue = await getOutbox();

      if (res.ok) {
        sent++;
        const task = await getTask(op.taskId);
        if (task && !queue.some((o) => o.taskId === op.taskId)) {
          await putTask({ ...task, syncStatus: 'synced' });
        }
      } else {
        // 4xx: повтор не поможет, убираем операцию, чтобы очередь не застряла
        errors++;
        if (res.status === 404) await deleteTaskLocal(op.taskId);
      }
      if (onProgress) await onProgress();
    }
  } finally {
    isSyncing = false;
  }
  return { sent, errors };
}
