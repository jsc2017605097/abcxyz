import express from 'express';
import cors from 'cors';
import multer from 'multer';
import path from 'path';
import { fileURLToPath } from 'url';
import db, { initDb } from './db.js';
import { extractTextFromUpload, parseQuestionsFromText } from './importer.js';
import { normalizeUsername, validateUsername } from './username.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../../');
const clientDistDir = path.join(rootDir, 'client', 'dist');

initDb();
seedIfEmpty();

const app = express();
const upload = multer({ storage: multer.memoryStorage() });
const port = process.env.PORT || 3001;
const QUESTION_SCORE = 10;

app.use(cors());
app.use(express.json());

function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) as count FROM questions').get().count;
  if (count > 0) return;

  const roomInsert = db.prepare(`
    INSERT INTO rooms (source_name, display_name, is_active)
    VALUES (?, ?, 1)
    ON CONFLICT(source_name) DO NOTHING
  `);
  roomInsert.run('seed', 'seed');
  const seedRoom = db.prepare(`SELECT id FROM rooms WHERE source_name = 'seed'`).get();

  const sampleQuestions = [
    ['What does HTML stand for?', 'Hyper Text Markup Language', 'High Transfer Machine Language', 'Home Tool Markup Language', 'Hyperlink Transfer Mode Language', 'A'],
    ['Which CSS utility framework is used in this project?', 'Bootstrap', 'Bulma', 'Tailwind CSS', 'Foundation', 'C'],
    ['Which database powers this MVP?', 'MongoDB', 'SQLite', 'PostgreSQL', 'Redis', 'B'],
    ['What method is used for guest access?', 'Email and password', 'Magic link', 'Username only', 'OAuth login', 'C']
  ];

  const insert = db.prepare(`
    INSERT INTO questions (room_id, question_text, choice_a, choice_b, choice_c, choice_d, correct_choice, source_name, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const row of sampleQuestions) {
    insert.run(seedRoom.id, ...row, 'seed');
  }
}

function getActiveQuestionCount(roomId) {
  return db.prepare('SELECT COUNT(*) AS count FROM questions WHERE is_active = 1 AND room_id = ?').get(roomId).count;
}

function getLeaderboard(roomId) {
  return db.prepare(`
    SELECT u.username, u.display_name, urs.best_score AS total_score
    FROM user_room_scores urs
    JOIN users u ON u.id = urs.user_id
    WHERE urs.room_id = ?
    ORDER BY urs.best_score DESC, urs.updated_at ASC
    LIMIT 10
  `).all(roomId);
}

function getGlobalLeaderboard() {
  return db.prepare(`
    SELECT u.username, u.display_name, urs.best_score AS total_score, r.display_name AS room_display_name
    FROM user_room_scores urs
    JOIN users u ON u.id = urs.user_id
    JOIN rooms r ON r.id = urs.room_id
    WHERE urs.id IN (
      SELECT urs2.id
      FROM user_room_scores urs2
      WHERE urs2.user_id = urs.user_id
      ORDER BY urs2.best_score DESC, urs2.updated_at ASC
      LIMIT 1
    )
    ORDER BY urs.best_score DESC, u.created_at ASC
    LIMIT 10
  `).all();
}

function getRooms(includeInactive = false) {
  const baseQuery = `
    SELECT r.id, r.source_name, r.display_name, r.is_active,
           COUNT(q.id) AS question_count,
           MAX(q.created_at) AS last_imported_at
    FROM rooms r
    LEFT JOIN questions q ON q.room_id = r.id
    ${includeInactive ? '' : 'WHERE r.is_active = 1'}
    GROUP BY r.id, r.source_name, r.display_name, r.is_active
    ORDER BY r.updated_at DESC, r.display_name ASC
  `;
  return db.prepare(baseQuery).all();
}

function ensureUserRoomScore(userId, roomId) {
  db.prepare(`
    INSERT INTO user_room_scores (user_id, room_id, best_score)
    VALUES (?, ?, 0)
    ON CONFLICT(user_id, room_id) DO NOTHING
  `).run(userId, roomId);

  return db.prepare(`
    SELECT best_score FROM user_room_scores WHERE user_id = ? AND room_id = ?
  `).get(userId, roomId);
}

function getOrCreateActiveSession(userId, roomId) {
  let session = db.prepare(`
    SELECT id, user_id, room_id, status, score, progress_count, answered_question_ids
    FROM sessions
    WHERE user_id = ? AND room_id = ? AND status = 'active'
    ORDER BY id DESC
    LIMIT 1
  `).get(userId, roomId);

  if (!session) {
    const info = db.prepare(`
      INSERT INTO sessions (user_id, room_id, status, score, progress_count, answered_question_ids)
      VALUES (?, ?, 'active', 0, 0, '[]')
    `).run(userId, roomId);
    session = db.prepare(`
      SELECT id, user_id, room_id, status, score, progress_count, answered_question_ids
      FROM sessions
      WHERE id = ?
    `).get(info.lastInsertRowid);
  }

  return session;
}

function resetSession(userId, roomId) {
  db.prepare(`UPDATE sessions SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND room_id = ? AND status = 'active'`).run(userId, roomId);
  const info = db.prepare(`
    INSERT INTO sessions (user_id, room_id, status, score, progress_count, answered_question_ids)
    VALUES (?, ?, 'active', 0, 0, '[]')
  `).run(userId, roomId);
  return db.prepare(`
    SELECT id, user_id, room_id, status, score, progress_count, answered_question_ids
    FROM sessions WHERE id = ?
  `).get(info.lastInsertRowid);
}

function buildUserPayload(user, session, roomId) {
  const scoreRow = ensureUserRoomScore(user.id, roomId);
  return {
    id: user.id,
    username: user.username,
    display_name: user.display_name,
    total_score: session.score,
    best_score: scoreRow?.best_score ?? 0,
    session_id: session.id,
    progress_count: session.progress_count,
    active_question_count: getActiveQuestionCount(roomId),
    room_id: roomId
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.get('/api/rooms', (_req, res) => {
  res.json({ rooms: getRooms(false) });
});

app.post('/api/auth/guest', (req, res) => {
  const { username, roomId } = req.body || {};
  const check = validateUsername(username);
  if (!check.valid) {
    return res.status(400).json({ error: check.message });
  }

  const normalized = check.normalized;
  const room = db.prepare('SELECT id, source_name, display_name, is_active FROM rooms WHERE id = ?').get(Number(roomId));
  if (!room || !room.is_active) {
    return res.status(400).json({ error: 'Please choose an active room.' });
  }

  let user = db.prepare('SELECT id, username, display_name FROM users WHERE username = ?').get(normalized);
  if (!user) {
    const info = db.prepare('INSERT INTO users (username, display_name) VALUES (?, ?)').run(normalized, normalized);
    user = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(info.lastInsertRowid);
  }

  const session = getOrCreateActiveSession(user.id, room.id);
  res.json({
    user: buildUserPayload(user, session, room.id),
    leaderboard: getLeaderboard(room.id),
    activeQuestionCount: getActiveQuestionCount(room.id),
    room
  });
});

app.get('/api/leaderboard', (req, res) => {
  const roomId = Number(req.query.roomId);
  if (!Number.isInteger(roomId) || roomId <= 0) {
    return res.json({ leaderboard: getGlobalLeaderboard(), scope: 'global' });
  }
  res.json({ leaderboard: getLeaderboard(roomId), scope: 'room' });
});

app.get('/api/questions/next', (req, res) => {
  const userId = Number(req.query.userId);
  const roomId = Number(req.query.roomId);
  if (!Number.isInteger(userId) || userId <= 0 || !Number.isInteger(roomId) || roomId <= 0) {
    return res.status(400).json({ error: 'Valid userId and roomId are required.' });
  }

  const user = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const session = getOrCreateActiveSession(userId, roomId);
  const answeredIds = JSON.parse(session.answered_question_ids || '[]');

  let question;
  if (answeredIds.length > 0) {
    const placeholders = answeredIds.map(() => '?').join(',');
    question = db.prepare(`
      SELECT id, question_text, choice_a, choice_b, choice_c, choice_d, correct_choice
      FROM questions
      WHERE room_id = ? AND is_active = 1 AND id NOT IN (${placeholders})
      ORDER BY RANDOM()
      LIMIT 1
    `).get(roomId, ...answeredIds);
  } else {
    question = db.prepare(`
      SELECT id, question_text, choice_a, choice_b, choice_c, choice_d, correct_choice
      FROM questions
      WHERE room_id = ? AND is_active = 1
      ORDER BY RANDOM()
      LIMIT 1
    `).get(roomId);
  }

  if (!question) {
    const newSession = resetSession(userId, roomId);
    question = db.prepare(`
      SELECT id, question_text, choice_a, choice_b, choice_c, choice_d, correct_choice
      FROM questions
      WHERE room_id = ? AND is_active = 1
      ORDER BY RANDOM()
      LIMIT 1
    `).get(roomId);

    if (!question) {
      return res.status(404).json({ error: 'No active questions available in this room.' });
    }

    return res.json({
      question: {
        id: question.id,
        text: question.question_text,
        correctChoice: question.correct_choice,
        choices: {
          A: question.choice_a,
          B: question.choice_b,
          C: question.choice_c,
          D: question.choice_d
        }
      },
      user: buildUserPayload(user, newSession, roomId),
      activeQuestionCount: getActiveQuestionCount(roomId)
    });
  }

  res.json({
    question: {
      id: question.id,
      text: question.question_text,
      correctChoice: question.correct_choice,
      choices: {
        A: question.choice_a,
        B: question.choice_b,
        C: question.choice_c,
        D: question.choice_d
      }
    },
    user: buildUserPayload(user, session, roomId),
    activeQuestionCount: getActiveQuestionCount(roomId)
  });
});

app.get('/api/questions/fifty-fifty', (req, res) => {
  const questionId = Number(req.query.questionId);
  const question = db.prepare(`
    SELECT correct_choice
    FROM questions
    WHERE id = ?
  `).get(questionId);

  if (!question) {
    return res.status(404).json({ error: 'Question not found.' });
  }

  const wrongKeys = ['A', 'B', 'C', 'D'].filter((key) => key !== question.correct_choice);
  const shuffled = [...wrongKeys].sort(() => Math.random() - 0.5);
  res.json({ hiddenChoices: shuffled.slice(0, 2), correctChoice: question.correct_choice });
});

app.post('/api/questions/answer', (req, res) => {
  const { userId, roomId, questionId, selectedChoice } = req.body || {};
  const user = db.prepare('SELECT id, username, display_name FROM users WHERE id = ?').get(userId);
  const question = db.prepare('SELECT id, room_id, correct_choice FROM questions WHERE id = ?').get(questionId);

  if (!user || !question || Number(roomId) !== question.room_id) {
    return res.status(400).json({ error: 'Invalid user, room, or question.' });
  }

  let session = getOrCreateActiveSession(userId, roomId);
  const picked = String(selectedChoice || 'TIMEOUT').toUpperCase();
  if (!['A', 'B', 'C', 'D', 'TIMEOUT', 'Z'].includes(picked)) {
    return res.status(400).json({ error: 'Invalid choice.' });
  }

  const normalizedPick = ['A', 'B', 'C', 'D'].includes(picked) ? picked : 'TIMEOUT';
  const isCorrect = normalizedPick === question.correct_choice;
  const scoreDelta = isCorrect ? QUESTION_SCORE : 0;
  const answeredIds = JSON.parse(session.answered_question_ids || '[]');
  const nextAnsweredIds = answeredIds.includes(questionId) ? answeredIds : [...answeredIds, questionId];

  db.prepare(`
    INSERT INTO attempts (user_id, session_id, room_id, question_id, selected_choice, is_correct, score_delta)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(userId, session.id, roomId, questionId, normalizedPick, isCorrect ? 1 : 0, scoreDelta);

  if (isCorrect) {
    const newScore = session.score + scoreDelta;
    const newProgress = session.progress_count + 1;
    db.prepare(`
      UPDATE sessions
      SET score = ?, progress_count = ?, answered_question_ids = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newScore, newProgress, JSON.stringify(nextAnsweredIds), session.id);

    const scoreRow = ensureUserRoomScore(userId, roomId);
    if (newScore > (scoreRow?.best_score ?? 0)) {
      db.prepare(`
        UPDATE user_room_scores
        SET best_score = ?, updated_at = CURRENT_TIMESTAMP
        WHERE user_id = ? AND room_id = ?
      `).run(newScore, userId, roomId);
    }

    session = db.prepare('SELECT id, user_id, room_id, status, score, progress_count, answered_question_ids FROM sessions WHERE id = ?').get(session.id);
    return res.json({
      correct: true,
      correctChoice: question.correct_choice,
      scoreDelta,
      totalScore: session.score,
      user: buildUserPayload(user, session, roomId),
      leaderboard: getLeaderboard(roomId),
      sessionReset: false,
      activeQuestionCount: getActiveQuestionCount(roomId)
    });
  }

  db.prepare(`UPDATE sessions SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(session.id);
  const newSession = resetSession(userId, roomId);
  return res.json({
    correct: false,
    correctChoice: question.correct_choice,
    scoreDelta: 0,
    totalScore: 0,
    user: buildUserPayload(user, newSession, roomId),
    leaderboard: getLeaderboard(roomId),
    sessionReset: true,
    activeQuestionCount: getActiveQuestionCount(roomId)
  });
});

app.post('/api/admin/import', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Upload a file first.' });
  }

  try {
    const roomInsert = db.prepare(`
      INSERT INTO rooms (source_name, display_name, is_active)
      VALUES (?, ?, 1)
      ON CONFLICT(source_name) DO NOTHING
    `);
    roomInsert.run(req.file.originalname, req.file.originalname);
    const room = db.prepare(`SELECT id, source_name FROM rooms WHERE source_name = ?`).get(req.file.originalname);

    const text = await extractTextFromUpload(req.file);
    let questions;
    try {
      questions = parseQuestionsFromText(text, req.file.originalname).map((row) => ({
        ...row,
        room_id: room.id
      }));
    } catch (parseError) {
      return res.status(400).json({
        error: parseError.message || 'Import failed.',
        extractedPreview: String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1200)
      });
    }

    const insert = db.prepare(`
      INSERT INTO questions (room_id, question_text, choice_a, choice_b, choice_c, choice_d, correct_choice, source_name, is_active)
      VALUES (@room_id, @question_text, @choice_a, @choice_b, @choice_c, @choice_d, @correct_choice, @source_name, 1)
    `);

    const transaction = db.transaction((rows) => {
      for (const row of rows) insert.run(row);
    });

    transaction(questions);

    res.json({ imported: questions.length, preview: questions.slice(0, 3), room });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Import failed.' });
  }
});

app.get('/api/admin/questions', (_req, res) => {
  const questions = db.prepare(`
    SELECT q.id, q.question_text, q.choice_a, q.choice_b, q.choice_c, q.choice_d, q.correct_choice,
           q.source_name, q.is_active, q.created_at, r.display_name AS room_name
    FROM questions q
    LEFT JOIN rooms r ON r.id = q.room_id
    ORDER BY q.id DESC
    LIMIT 50
  `).all();
  res.json({ questions });
});

app.get('/api/admin/sources', (_req, res) => {
  res.json({ sources: getRooms(true) });
});

app.patch('/api/admin/sources/:roomId', (req, res) => {
  const roomId = Number(req.params.roomId);
  const { displayName, isActive } = req.body || {};
  if (!Number.isInteger(roomId) || roomId <= 0) {
    return res.status(400).json({ error: 'Valid roomId is required.' });
  }

  const room = db.prepare('SELECT id, source_name, display_name, is_active FROM rooms WHERE id = ?').get(roomId);
  if (!room) {
    return res.status(404).json({ error: 'Room not found.' });
  }

  const nextName = typeof displayName === 'string' && displayName.trim() ? displayName.trim() : room.display_name;
  const nextActive = typeof isActive === 'boolean' ? (isActive ? 1 : 0) : room.is_active;

  db.prepare(`
    UPDATE rooms
    SET display_name = ?, is_active = ?, updated_at = CURRENT_TIMESTAMP
    WHERE id = ?
  `).run(nextName, nextActive, roomId);

  db.prepare(`UPDATE questions SET is_active = ? WHERE room_id = ?`).run(nextActive, roomId);

  const updated = db.prepare('SELECT id, source_name, display_name, is_active FROM rooms WHERE id = ?').get(roomId);
  res.json({ room: updated });
});

app.delete('/api/admin/sources/:roomId', (req, res) => {
  const roomId = Number(req.params.roomId);
  if (!Number.isInteger(roomId) || roomId <= 0) {
    return res.status(400).json({ error: 'Valid roomId is required.' });
  }

  try {
    const questionIds = db.prepare('SELECT id FROM questions WHERE room_id = ?').all(roomId).map((row) => row.id);

    const transaction = db.transaction(() => {
      if (questionIds.length > 0) {
        const placeholders = questionIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM attempts WHERE question_id IN (${placeholders})`).run(...questionIds);
      }
      db.prepare('DELETE FROM sessions WHERE room_id = ?').run(roomId);
      db.prepare('DELETE FROM user_room_scores WHERE room_id = ?').run(roomId);
      db.prepare('DELETE FROM questions WHERE room_id = ?').run(roomId);
      return db.prepare('DELETE FROM rooms WHERE id = ?').run(roomId);
    });

    const info = transaction();
    res.json({ deleted: info.changes, roomId });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Delete failed.' });
  }
});

if (process.env.NODE_ENV === 'production') {
  app.use(express.static(clientDistDir));
  app.use((req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(clientDistDir, 'index.html'));
  });
}

app.listen(port, () => {
  console.log(`Exam system server listening on http://localhost:${port}`);
});
