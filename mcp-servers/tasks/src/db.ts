import Database, { type Database as DatabaseType } from 'better-sqlite3';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Use environment variable or default to data folder
const dbPath = process.env.DATABASE_PATH || path.join(__dirname, '../../../data/personal-os.db');

const db: DatabaseType = new Database(dbPath);

// Enable foreign keys and WAL mode for better performance
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Initialize schema
db.exec(`
  CREATE TABLE IF NOT EXISTS tasks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    description TEXT NOT NULL,
    context TEXT CHECK(context IN ('work', 'startup', 'family', 'personal', 'health')) DEFAULT 'personal',
    status TEXT CHECK(status IN ('captured', 'scheduled', 'in_progress', 'done', 'dropped')) DEFAULT 'captured',
    deadline TEXT,
    estimated_minutes INTEGER,
    actual_minutes INTEGER,
    calendar_event_id TEXT,
    times_rescheduled INTEGER DEFAULT 0,
    notes TEXT,
    created_at TEXT DEFAULT (datetime('now')),
    updated_at TEXT DEFAULT (datetime('now')),
    completed_at TEXT,
    dropped_at TEXT,
    drop_reason TEXT
  );

  CREATE INDEX IF NOT EXISTS idx_tasks_status ON tasks(status);
  CREATE INDEX IF NOT EXISTS idx_tasks_context ON tasks(context);
  CREATE INDEX IF NOT EXISTS idx_tasks_deadline ON tasks(deadline);
`);

// Types
export interface Task {
  id: number;
  description: string;
  context: 'work' | 'startup' | 'family' | 'personal' | 'health';
  status: 'captured' | 'scheduled' | 'in_progress' | 'done' | 'dropped';
  deadline: string | null;
  estimated_minutes: number | null;
  actual_minutes: number | null;
  calendar_event_id: string | null;
  times_rescheduled: number;
  notes: string | null;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  dropped_at: string | null;
  drop_reason: string | null;
}

export interface CreateTaskInput {
  description: string;
  context?: Task['context'];
  deadline?: string;
  estimated_minutes?: number;
  notes?: string;
}

export interface UpdateTaskInput {
  id: number;
  description?: string;
  context?: Task['context'];
  status?: Task['status'];
  deadline?: string;
  estimated_minutes?: number;
  notes?: string;
  times_rescheduled?: number;
}

export interface ListTasksInput {
  status?: Task['status'] | Task['status'][];
  context?: Task['context'] | Task['context'][];
  limit?: number;
  include_completed?: boolean;
  include_dropped?: boolean;
}

// Database operations
export function listTasks(input: ListTasksInput = {}): Task[] {
  const { status, context, limit, include_completed = false, include_dropped = false } = input;

  let query = 'SELECT * FROM tasks WHERE 1=1';
  const params: unknown[] = [];

  // Filter by status
  if (status) {
    if (Array.isArray(status)) {
      query += ` AND status IN (${status.map(() => '?').join(',')})`;
      params.push(...status);
    } else {
      query += ' AND status = ?';
      params.push(status);
    }
  } else {
    // By default, exclude completed and dropped unless requested
    const excludeStatuses: string[] = [];
    if (!include_completed) excludeStatuses.push('done');
    if (!include_dropped) excludeStatuses.push('dropped');

    if (excludeStatuses.length > 0) {
      query += ` AND status NOT IN (${excludeStatuses.map(() => '?').join(',')})`;
      params.push(...excludeStatuses);
    }
  }

  // Filter by context
  if (context) {
    if (Array.isArray(context)) {
      query += ` AND context IN (${context.map(() => '?').join(',')})`;
      params.push(...context);
    } else {
      query += ' AND context = ?';
      params.push(context);
    }
  }

  // Order by deadline (nulls last), then by created_at
  query += ' ORDER BY CASE WHEN deadline IS NULL THEN 1 ELSE 0 END, deadline ASC, created_at DESC';

  if (limit) {
    query += ' LIMIT ?';
    params.push(limit);
  }

  return db.prepare(query).all(...params) as Task[];
}

export function getTask(id: number): Task | undefined {
  return db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as Task | undefined;
}

export function createTask(input: CreateTaskInput): Task {
  const { description, context = 'personal', deadline, estimated_minutes, notes } = input;

  const result = db.prepare(`
    INSERT INTO tasks (description, context, deadline, estimated_minutes, notes)
    VALUES (?, ?, ?, ?, ?)
  `).run(description, context, deadline || null, estimated_minutes || null, notes || null);

  return getTask(result.lastInsertRowid as number)!;
}

export function updateTask(input: UpdateTaskInput): Task | undefined {
  const { id, ...updates } = input;

  const task = getTask(id);
  if (!task) return undefined;

  const fields: string[] = ['updated_at = datetime("now")'];
  const params: unknown[] = [];

  if (updates.description !== undefined) {
    fields.push('description = ?');
    params.push(updates.description);
  }
  if (updates.context !== undefined) {
    fields.push('context = ?');
    params.push(updates.context);
  }
  if (updates.status !== undefined) {
    fields.push('status = ?');
    params.push(updates.status);
  }
  if (updates.deadline !== undefined) {
    fields.push('deadline = ?');
    params.push(updates.deadline);
  }
  if (updates.estimated_minutes !== undefined) {
    fields.push('estimated_minutes = ?');
    params.push(updates.estimated_minutes);
  }
  if (updates.notes !== undefined) {
    fields.push('notes = ?');
    params.push(updates.notes);
  }
  if (updates.times_rescheduled !== undefined) {
    fields.push('times_rescheduled = ?');
    params.push(updates.times_rescheduled);
  }

  params.push(id);

  db.prepare(`UPDATE tasks SET ${fields.join(', ')} WHERE id = ?`).run(...params);

  return getTask(id);
}

export function completeTask(id: number, actual_minutes?: number): Task | undefined {
  const task = getTask(id);
  if (!task) return undefined;

  db.prepare(`
    UPDATE tasks
    SET status = 'done',
        completed_at = datetime('now'),
        updated_at = datetime('now'),
        actual_minutes = COALESCE(?, actual_minutes)
    WHERE id = ?
  `).run(actual_minutes || null, id);

  return getTask(id);
}

export function dropTask(id: number, reason?: string): Task | undefined {
  const task = getTask(id);
  if (!task) return undefined;

  db.prepare(`
    UPDATE tasks
    SET status = 'dropped',
        dropped_at = datetime('now'),
        updated_at = datetime('now'),
        drop_reason = ?
    WHERE id = ?
  `).run(reason || null, id);

  return getTask(id);
}

export function rescheduleTask(id: number, new_deadline?: string): Task | undefined {
  const task = getTask(id);
  if (!task) return undefined;

  db.prepare(`
    UPDATE tasks
    SET deadline = ?,
        times_rescheduled = times_rescheduled + 1,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(new_deadline || null, id);

  return getTask(id);
}

export function getTaskStats(): {
  total_active: number;
  by_context: Record<string, number>;
  by_status: Record<string, number>;
  overdue: number;
  due_today: number;
  due_this_week: number;
} {
  const active = db.prepare(`
    SELECT COUNT(*) as count FROM tasks WHERE status NOT IN ('done', 'dropped')
  `).get() as { count: number };

  const byContext = db.prepare(`
    SELECT context, COUNT(*) as count FROM tasks
    WHERE status NOT IN ('done', 'dropped')
    GROUP BY context
  `).all() as { context: string; count: number }[];

  const byStatus = db.prepare(`
    SELECT status, COUNT(*) as count FROM tasks GROUP BY status
  `).all() as { status: string; count: number }[];

  const overdue = db.prepare(`
    SELECT COUNT(*) as count FROM tasks
    WHERE status NOT IN ('done', 'dropped')
    AND deadline < date('now')
  `).get() as { count: number };

  const dueToday = db.prepare(`
    SELECT COUNT(*) as count FROM tasks
    WHERE status NOT IN ('done', 'dropped')
    AND deadline = date('now')
  `).get() as { count: number };

  const dueThisWeek = db.prepare(`
    SELECT COUNT(*) as count FROM tasks
    WHERE status NOT IN ('done', 'dropped')
    AND deadline BETWEEN date('now') AND date('now', '+7 days')
  `).get() as { count: number };

  return {
    total_active: active.count,
    by_context: Object.fromEntries(byContext.map(r => [r.context, r.count])),
    by_status: Object.fromEntries(byStatus.map(r => [r.status, r.count])),
    overdue: overdue.count,
    due_today: dueToday.count,
    due_this_week: dueThisWeek.count,
  };
}

export default db;
