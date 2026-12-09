-- Выполняй в Console базы D1 по ОДНОМУ запросу (Execute после каждого).
-- Внимание: первый запрос удаляет старую таблицу вместе с тестовыми бронями.

DROP TABLE IF EXISTS bookings;

CREATE TABLE bookings (id INTEGER PRIMARY KEY AUTOINCREMENT, date TEXT NOT NULL, time TEXT NOT NULL, table_id INTEGER NOT NULL, name TEXT NOT NULL, phone TEXT NOT NULL, guests INTEGER NOT NULL, token TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pending', created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

-- Один столик на один слот: отклонённые брони столик не блокируют
CREATE UNIQUE INDEX bookings_slot ON bookings (date, time, table_id) WHERE status != 'rejected';
