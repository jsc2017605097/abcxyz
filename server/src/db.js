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

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      best_score INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_text TEXT NOT NULL,
      choice_a TEXT NOT NULL,
      choice_b TEXT NOT NULL,
      choice_c TEXT NOT NULL,
      choice_d TEXT NOT NULL,
      correct_choice TEXT NOT NULL,
      source_name TEXT,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      score INTEGER NOT NULL DEFAULT 0,
      progress_count INTEGER NOT NULL DEFAULT 0,
      answered_question_ids TEXT NOT NULL DEFAULT '[]',
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id)
    );

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      session_id INTEGER,
      question_id INTEGER NOT NULL,
      selected_choice TEXT NOT NULL,
      is_correct INTEGER NOT NULL,
      score_delta INTEGER NOT NULL,
      answered_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (user_id) REFERENCES users(id),
      FOREIGN KEY (session_id) REFERENCES sessions(id),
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

  const attemptColumns = db.prepare("PRAGMA table_info(attempts)").all();
  if (!attemptColumns.some((column) => column.name === 'session_id')) {
    db.exec(`ALTER TABLE attempts ADD COLUMN session_id INTEGER;`);
  }

  const sessionColumns = db.prepare("PRAGMA table_info(sessions)").all();
  if (!sessionColumns.some((column) => column.name === 'answered_question_ids')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN answered_question_ids TEXT NOT NULL DEFAULT '[]';`);
  }

  if (!sessionColumns.some((column) => column.name === 'progress_count')) {
    db.exec(`ALTER TABLE sessions ADD COLUMN progress_count INTEGER NOT NULL DEFAULT 0;`);
  }
}

export default db;
