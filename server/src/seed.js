import db, { initDb } from './db.js';

initDb();

const existing = db.prepare('SELECT COUNT(*) as count FROM questions').get().count;
if (existing > 0) {
  console.log(`Skipped seed. ${existing} questions already exist.`);
  process.exit(0);
}

const rows = [
  {
    question_text: 'Which command starts both frontend and backend in this project?',
    choice_a: 'npm run build',
    choice_b: 'npm run dev',
    choice_c: 'npm run seed',
    choice_d: 'npm run lint',
    correct_choice: 'B',
    source_name: 'seed-script'
  },
  {
    question_text: 'Which username is valid under the project rule?',
    choice_a: 'Jane Doe',
    choice_b: 'Player-One',
    choice_c: 'player_one',
    choice_d: 'xy',
    correct_choice: 'C',
    source_name: 'seed-script'
  }
];

const insert = db.prepare(`
  INSERT INTO questions (question_text, choice_a, choice_b, choice_c, choice_d, correct_choice, source_name)
  VALUES (@question_text, @choice_a, @choice_b, @choice_c, @choice_d, @correct_choice, @source_name)
`);

for (const row of rows) {
  insert.run(row);
}

console.log(`Seeded ${rows.length} questions.`);
