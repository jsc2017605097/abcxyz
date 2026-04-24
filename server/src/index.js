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

  const sampleQuestions = [
    ['What does HTML stand for?', 'Hyper Text Markup Language', 'High Transfer Machine Language', 'Home Tool Markup Language', 'Hyperlink Transfer Mode Language', 'A'],
    ['Which CSS utility framework is used in this project?', 'Bootstrap', 'Bulma', 'Tailwind CSS', 'Foundation', 'C'],
    ['Which database powers this MVP?', 'MongoDB', 'SQLite', 'PostgreSQL', 'Redis', 'B'],
    ['What method is used for guest access?', 'Email and password', 'Magic link', 'Username only', 'OAuth login', 'C']
  ];

  const insert = db.prepare(`
    INSERT INTO questions (question_text, choice_a, choice_b, choice_c, choice_d, correct_choice, source_name, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1)
  `);

  for (const row of sampleQuestions) {
    insert.run(...row, 'seed');
  }
}

function getLeaderboard() {
  return db.prepare(`
    SELECT username, display_name, best_score AS total_score
    FROM users
    ORDER BY best_score DESC, created_at ASC
    LIMIT 10
  `).all();
}

function getOrCreateActiveSession(userId) {
  let session = db.prepare(`
    SELECT id, user_id, status, score, progress_count, answered_question_ids
    FROM sessions
    WHERE user_id = ? AND status = 'active'
    ORDER BY id DESC
    LIMIT 1
  `).get(userId);

  if (!session) {
    const info = db.prepare(`
      INSERT INTO sessions (user_id, status, score, progress_count, answered_question_ids)
      VALUES (?, 'active', 0, 0, '[]')
    `).run(userId);
    session = db.prepare(`
      SELECT id, user_id, status, score, progress_count, answered_question_ids
      FROM sessions
      WHERE id = ?
    `).get(info.lastInsertRowid);
  }

  return session;
}

function resetSession(userId) {
  db.prepare(`UPDATE sessions SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE user_id = ? AND status = 'active'`).run(userId);
  const info = db.prepare(`
    INSERT INTO sessions (user_id, status, score, progress_count, answered_question_ids)
    VALUES (?, 'active', 0, 0, '[]')
  `).run(userId);
  return db.prepare(`
    SELECT id, user_id, status, score, progress_count, answered_question_ids
    FROM sessions WHERE id = ?
  `).get(info.lastInsertRowid);
}

function getActiveQuestionCount() {
  return db.prepare('SELECT COUNT(*) AS count FROM questions WHERE is_active = 1').get().count;
}

function buildUserPayload(user, session) {
  return {
    id: user.id,
    username: user.username,
    display_name: user.display_name,
    total_score: session.score,
    best_score: user.best_score,
    session_id: session.id,
    progress_count: session.progress_count,
    active_question_count: getActiveQuestionCount()
  };
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true });
});

app.post('/api/auth/guest', (req, res) => {
  const { username } = req.body || {};
  const check = validateUsername(username);
  if (!check.valid) {
    return res.status(400).json({ error: check.message });
  }

  const normalized = check.normalized;
  let user = db.prepare('SELECT id, username, display_name, best_score FROM users WHERE username = ?').get(normalized);
  if (!user) {
    const info = db.prepare('INSERT INTO users (username, display_name) VALUES (?, ?)').run(normalized, normalized);
    user = db.prepare('SELECT id, username, display_name, best_score FROM users WHERE id = ?').get(info.lastInsertRowid);
  }

  const session = getOrCreateActiveSession(user.id);
  res.json({ user: buildUserPayload(user, session), leaderboard: getLeaderboard(), activeQuestionCount: getActiveQuestionCount() });
});

app.get('/api/leaderboard', (_req, res) => {
  res.json({ leaderboard: getLeaderboard() });
});

app.get('/api/questions/next', (req, res) => {
  const userId = Number(req.query.userId);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: 'Valid userId is required.' });
  }

  const user = db.prepare('SELECT id, username, display_name, best_score FROM users WHERE id = ?').get(userId);
  if (!user) {
    return res.status(404).json({ error: 'User not found.' });
  }

  const session = getOrCreateActiveSession(userId);
  const answeredIds = JSON.parse(session.answered_question_ids || '[]');

  let question;
  if (answeredIds.length > 0) {
    const placeholders = answeredIds.map(() => '?').join(',');
    question = db.prepare(`
      SELECT id, question_text, choice_a, choice_b, choice_c, choice_d
      FROM questions
      WHERE is_active = 1 AND id NOT IN (${placeholders})
      ORDER BY RANDOM()
      LIMIT 1
    `).get(...answeredIds);
  } else {
    question = db.prepare(`
      SELECT id, question_text, choice_a, choice_b, choice_c, choice_d
      FROM questions
      WHERE is_active = 1
      ORDER BY RANDOM()
      LIMIT 1
    `).get();
  }

  if (!question) {
    const newSession = resetSession(userId);
    question = db.prepare(`
      SELECT id, question_text, choice_a, choice_b, choice_c, choice_d
      FROM questions
      WHERE is_active = 1
      ORDER BY RANDOM()
      LIMIT 1
    `).get();

    if (!question) {
      return res.status(404).json({ error: 'No active questions available.' });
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
      user: buildUserPayload(user, newSession),
      activeQuestionCount: getActiveQuestionCount()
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
    user: buildUserPayload(user, session),
    activeQuestionCount: getActiveQuestionCount()
  });
});

app.get('/api/questions/fifty-fifty', (req, res) => {
  const questionId = Number(req.query.questionId);
  const question = db.prepare(`
    SELECT choice_a, choice_b, choice_c, choice_d, correct_choice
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
  const { userId, questionId, selectedChoice } = req.body || {};
  const user = db.prepare('SELECT id, username, display_name, best_score FROM users WHERE id = ?').get(userId);
  const question = db.prepare('SELECT id, correct_choice FROM questions WHERE id = ?').get(questionId);

  if (!user || !question) {
    return res.status(400).json({ error: 'Invalid user or question.' });
  }

  let session = getOrCreateActiveSession(userId);
  const picked = String(selectedChoice || 'TIMEOUT').toUpperCase();
  if (!["A", "B", "C", "D", "TIMEOUT", "Z"].includes(picked)) {
    return res.status(400).json({ error: 'Invalid choice.' });
  }

  const normalizedPick = ['A', 'B', 'C', 'D'].includes(picked) ? picked : 'TIMEOUT';
  const isCorrect = normalizedPick === question.correct_choice;
  const scoreDelta = isCorrect ? QUESTION_SCORE : 0;
  const answeredIds = JSON.parse(session.answered_question_ids || '[]');
  const nextAnsweredIds = answeredIds.includes(questionId) ? answeredIds : [...answeredIds, questionId];

  db.prepare(`
    INSERT INTO attempts (user_id, session_id, question_id, selected_choice, is_correct, score_delta)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, session.id, questionId, normalizedPick, isCorrect ? 1 : 0, scoreDelta);

  if (isCorrect) {
    const newScore = session.score + scoreDelta;
    const newProgress = session.progress_count + 1;
    db.prepare(`
      UPDATE sessions
      SET score = ?, progress_count = ?, answered_question_ids = ?, updated_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(newScore, newProgress, JSON.stringify(nextAnsweredIds), session.id);

    if (newScore > user.best_score) {
      db.prepare('UPDATE users SET best_score = ? WHERE id = ?').run(newScore, userId);
      user.best_score = newScore;
    }

    session = db.prepare('SELECT id, user_id, status, score, progress_count, answered_question_ids FROM sessions WHERE id = ?').get(session.id);
    return res.json({
      correct: true,
      correctChoice: question.correct_choice,
      scoreDelta,
      totalScore: session.score,
      user: buildUserPayload(user, session),
      leaderboard: getLeaderboard(),
      sessionReset: false,
      activeQuestionCount: getActiveQuestionCount()
    });
  }

  db.prepare(`UPDATE sessions SET status = 'failed', updated_at = CURRENT_TIMESTAMP WHERE id = ?`).run(session.id);
  const newSession = resetSession(userId);
  return res.json({
    correct: false,
    correctChoice: question.correct_choice,
    scoreDelta: 0,
    totalScore: 0,
    user: buildUserPayload(user, newSession),
    leaderboard: getLeaderboard(),
    sessionReset: true,
    activeQuestionCount: getActiveQuestionCount()
  });
});

app.post('/api/admin/import', upload.single('file'), async (req, res) => {
  if (!req.file) {
    return res.status(400).json({ error: 'Upload a file first.' });
  }

  try {
    const text = await extractTextFromUpload(req.file);
    const questions = parseQuestionsFromText(text, req.file.originalname);

    const insert = db.prepare(`
      INSERT INTO questions (question_text, choice_a, choice_b, choice_c, choice_d, correct_choice, source_name, is_active)
      VALUES (@question_text, @choice_a, @choice_b, @choice_c, @choice_d, @correct_choice, @source_name, 1)
    `);

    const transaction = db.transaction((rows) => {
      for (const row of rows) insert.run(row);
    });

    transaction(questions);

    res.json({ imported: questions.length, preview: questions.slice(0, 3) });
  } catch (error) {
    res.status(400).json({ error: error.message || 'Import failed.' });
  }
});

app.get('/api/admin/questions', (_req, res) => {
  const questions = db.prepare(`
    SELECT id, question_text, choice_a, choice_b, choice_c, choice_d, correct_choice, source_name, is_active, created_at
    FROM questions
    ORDER BY id DESC
    LIMIT 50
  `).all();
  res.json({ questions });
});

app.get('/api/admin/sources', (_req, res) => {
  const sources = db.prepare(`
    SELECT source_name, COUNT(*) AS question_count, MAX(created_at) AS last_imported_at, MIN(is_active) AS is_active
    FROM questions
    WHERE source_name IS NOT NULL AND TRIM(source_name) <> ''
    GROUP BY source_name
    ORDER BY last_imported_at DESC, source_name ASC
  `).all();
  res.json({ sources });
});

app.patch('/api/admin/sources/:sourceName', (req, res) => {
  const sourceName = decodeURIComponent(req.params.sourceName || '').trim();
  const { isActive } = req.body || {};

  if (!sourceName) {
    return res.status(400).json({ error: 'sourceName is required.' });
  }

  if (typeof isActive !== 'boolean') {
    return res.status(400).json({ error: 'isActive boolean is required.' });
  }

  const info = db.prepare('UPDATE questions SET is_active = ? WHERE source_name = ?').run(isActive ? 1 : 0, sourceName);
  res.json({ updated: info.changes, sourceName, isActive });
});

app.delete('/api/admin/sources/:sourceName', (req, res) => {
  const sourceName = decodeURIComponent(req.params.sourceName || '').trim();
  if (!sourceName) {
    return res.status(400).json({ error: 'sourceName is required.' });
  }

  try {
    const questions = db.prepare('SELECT id FROM questions WHERE source_name = ?').all(sourceName);
    const questionIds = questions.map((row) => row.id);

    const transaction = db.transaction(() => {
      if (questionIds.length > 0) {
        const placeholders = questionIds.map(() => '?').join(',');
        db.prepare(`DELETE FROM attempts WHERE question_id IN (${placeholders})`).run(...questionIds);
      }
      return db.prepare('DELETE FROM questions WHERE source_name = ?').run(sourceName);
    });

    const info = transaction();
    res.json({ deleted: info.changes, sourceName });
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
