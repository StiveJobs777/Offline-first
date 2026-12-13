const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const FILE = path.join(__dirname, 'data', 'tasks.json');

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

const load = () =>
  fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : [];

const save = (tasks) => {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(tasks, null, 2));
};

app.get('/api/tasks', (req, res) => res.json(load()));

app.post('/api/tasks', (req, res) => {
  const { id, title, priority, done, updatedAt } = req.body;
  if (!id || !title) return res.status(400).json({ error: 'id и title обязательны' });

  const tasks = load();
  const existing = tasks.find((t) => t.id === id);
  if (existing) return res.json(existing); // идемпотентность: дубля нет

  const task = { id, title, priority, done: Boolean(done), updatedAt };
  tasks.push(task);
  save(tasks);
  res.status(201).json(task);
});

app.patch('/api/tasks/:id', (req, res) => {
  const tasks = load();
  const task = tasks.find((t) => t.id === req.params.id);
  if (!task) return res.status(404).json({ error: 'Задача не найдена' });

  for (const key of ['title', 'done', 'priority', 'updatedAt']) {
    if (req.body[key] !== undefined) task[key] = req.body[key];
  }
  save(tasks);
  res.json(task);
});

app.delete('/api/tasks/:id', (req, res) => {
  save(load().filter((t) => t.id !== req.params.id));
  res.status(204).end(); // повторное удаление тоже успешно
});

app.listen(3000, () => console.log('http://localhost:3000'));
