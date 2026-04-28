import fs from 'fs';
import path from 'path';
import Database from 'better-sqlite3';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const dataDir = path.resolve(__dirname, '../data');

fs.mkdirSync(dataDir, { recursive: true });

const db = new Database(path.join(dataDir, 'exam-system.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      best_score INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS rooms (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      source_name TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER,
      question_text TEXT NOT NULL,
      choice_a TEXT NOT NULL,
      choice_b TEXT NOT NULL,
      choice_c TEXT NOT NULL,
      choice_d TEXT NOT NULL,
      correct_choice TEXT NOT NULL,
      source_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (room_id) REFERENCES rooms(id)
    );

    CREATE TABLE IF NOT EXISTS user_room_scores (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      room_id INTEGER NOT NULL,
      best_score INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      UNIQUE(user_id, room_id),
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (room_id) REFERENCES rooms(id)
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      room_id INTEGER,
      status TEXT NOT NULL DEFAULT 'active',
      score INTEGER NOT NULL DEFAULT 0,
      progress_count INTEGER NOT NULL DEFAULT 0,
      answered_question_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (room_id) REFERENCES rooms(id)
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      session_id INTEGER,
      room_id INTEGER,
      question_id INTEGER NOT NULL,
      selected_choice TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      score_delta INTEGER NOT NULL,
      answered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (session_id) REFERENCES sessions(id),
      FOREIGN KEY (room_id) REFERENCES rooms(id),
      FOREIGN KEY (question_id) REFERENCES questions(id)
    );
  `);

  const userColumns = db.prepare("PRAGMA table_info(users)").all();
  if (!userColumns.some((column) => column.name === 'best_score')) {
    db.exec(`ALTER TABLE users ADD COLUMN best_score INTEGER NOT NULL DEFAULT 0;`);
  }
  if (userColumns.some((column) => column.name === 'total_score')) {
    db.exec(`UPDATE users SET best_score = CASE WHEN best_score > total_score THEN best_score ELSE total_score END;`);
  }

  const questionColumns = db.prepare("PRAGMA table_info(questions)").all();
  if (!questionColumns.some((column) => column.name === 'is_active')) {
    db.exec(`ALTER TABLE questions ADD COLUMN is_active INTEGER NOT NULL DEFAULT 1;`);
  }
  if (!questionColumns.some((column) => column.name === 'room_id')) {
    db.exec(`ALTER TABLE questions ADD COLUMN room_id INTEGER;`);
  }

  const sessionColumns = db.prepare("PRAGMA table_info(sessions)").all();
  if (!sessionColumns.some((column) => column.name === 'answered_question_ids')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN answered_question_ids TEXT NOT NULL DEFAULT '[]';`);
  }
  if (!sessionColumns.some((column) => column.name === 'progress_count')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN progress_count INTEGER NOT NULL DEFAULT 0;`);
  }
  if (!sessionColumns.some((column) => column.name === 'room_id')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN room_id INTEGER;`);
  }

  const attemptColumns = db.prepare("PRAGMA table_info(attempts)").all();
  if (!attemptColumns.some((column) => column.name === 'session_id')) {
    db.exec(`ALTER TABLE attempts ADD COLUMN session_id INTEGER;`);
  }
  if (!attemptColumns.some((column) => column.name === 'room_id')) {
    db.exec(`ALTER TABLE attempts ADD COLUMN room_id INTEGER;`);
  }

  migrateRoomsFromQuestions();
}

function migrateRoomsFromQuestions() {
  const sourceRows = db.prepare(`
    SELECT source_name, MIN(is_active) AS is_active
    FROM questions
    WHERE source_name IS NOT NULL AND TRIM(source_name) <> ''
    GROUP BY source_name
  `).all();

  const insertRoom = db.prepare(`
    INSERT INTO rooms (source_name, display_name, is_active)
    VALUES (?, ?, ?)
    ON CONFLICT(source_name) DO UPDATE SET
      is_active = excluded.is_active,
      updated_at = CURRENT_TIMESTAMP
  `);

  const roomBySource = new Map();
  const findRoom = db.prepare(`SELECT id, source_name FROM rooms WHERE source_name = ?`);

  const transaction = db.transaction(() => {
    for (const row of sourceRows) {
      const sourceName = row.source_name;
      insertRoom.run(sourceName, sourceName, row.is_active ? 1 : 0);
      const room = findRoom.get(sourceName);
      roomBySource.set(sourceName, room.id);
    }

    for (const [sourceName, roomId] of roomBySource.entries()) {
      db.prepare(`UPDATE questions SET room_id = ?, is_active = (SELECT is_active FROM rooms WHERE id = ?) WHERE source_name = ?`).run(roomId, roomId, sourceName);
    }

    const seedRoom = findRoom.get('seed');
    if (seedRoom) {
      db.prepare(`UPDATE questions SET room_id = ? WHERE source_name = 'seed' AND room_id IS NULL`).run(seedRoom.id);
    }
  });

  transaction();
}

export default db;
