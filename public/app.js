import * as db from './db.js';
import { syncOutbox } from './sync.js';

const $ = (id) => document.getElementById(id);
const PRIORITY = { low: 'Низкий', medium: 'Средний', high: 'Высокий' };

function log(message) {
  const li = document.createElement('li');
  const time = new Date().toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  li.textContent = `${time} - ${message}`;
  $('log').prepend(li);
}

async function render() {
  const tasks = await db.getAllTasks();
  const queue = await db.getOutbox();
  tasks.sort((a, b) => (b.createdAt || b.updatedAt).localeCompare(a.createdAt || a.updatedAt));

  $('queue').textContent = queue.length;
  $('network').textContent = navigator.onLine ? 'Онлайн' : 'Офлайн';
  $('network').className = navigator.onLine ? 'online' : 'offline';
  $('empty').hidden = tasks.length > 0;

  $('list').replaceChildren(...tasks.map((task) => {
    const li = document.createElement('li');
    li.className = `${task.priority} ${task.done ? 'done' : ''}`;

    const box = document.createElement('input');
    box.type = 'checkbox';
    box.checked = task.done;
    box.setAttribute('aria-label', 'Выполнено');
    box.onchange = () => toggle(task.id);

    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = `${task.title} (${PRIORITY[task.priority]})`;

    const badge = document.createElement('span');
    badge.className = `badge ${task.syncStatus}`;
    badge.textContent = task.syncStatus === 'synced' ? 'Синхронизировано' : 'Ожидает отправки';

    const del = document.createElement('button');
    del.textContent = 'Удалить';
    del.onclick = () => remove(task.id);

    li.append(box, title, badge, del);
    return li;
  }));
}

async function commit(type, taskId, payload) {
  await db.enqueueOp({ type, taskId, payload, createdAt: Date.now(), retries: 0 });
  if (!navigator.onLine) log(`Офлайн: операция ${type} добавлена в очередь`);
  await render();
  sync();
}

async function toggle(id) {
  const task = await db.getTask(id);
  if (!task) return;
  const changes = { done: !task.done, updatedAt: new Date().toISOString() };
  await db.putTask({ ...task, ...changes, syncStatus: 'pending' });
  await commit('UPDATE', id, changes);
}

async function remove(id) {
  await db.deleteTaskLocal(id);
  await commit('DELETE', id, null);
}

async function sync() {
  const result = await syncOutbox(render);
  if (!result.skipped && (result.sent || result.errors)) {
    log(`Отправлено операций: ${result.sent}, ошибок: ${result.errors}`);
  }
  await render();
}

async function pull() {
  if (!navigator.onLine) return;
  try {
    const res = await fetch('/api/tasks');
    if (res.ok) await db.replaceAllSyncedTasks(await res.json());
  } catch {
    log('Сервер недоступен, показаны локальные данные');
  }
  await render();
}

$('form').onsubmit = async (event) => {
  event.preventDefault();
  const title = $('title').value.trim();
  if (!title) return;
  const now = new Date().toISOString();
  const task = {
    id: crypto.randomUUID(), title, priority: $('priority').value,
    done: false, createdAt: now, updatedAt: now, syncStatus: 'pending'
  };
  $('title').value = '';
  await db.putTask(task);
  await commit('CREATE', task.id, task);
};

$('sync').onclick = async () => {
  if (!navigator.onLine) return log('Нет сети, отправка отложена');
  await sync();
  await pull();
};

window.addEventListener('online', async () => {
  log('Сеть восстановлена');
  await sync();
  await pull();
});
window.addEventListener('offline', () => { log('Сеть пропала'); render(); });

if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js');

await render();
await sync();
await pull();
