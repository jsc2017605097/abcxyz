import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync, spawnSync } from 'child_process';

function tryTikaHttp(buffer, filename) {
  const tikaUrl = process.env.TIKA_URL;
  if (!tikaUrl || typeof fetch !== 'function') return null;
  return fetch(tikaUrl.replace(/\/$/, '') + '/tika', {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${filename}"`
    },
    body: buffer
  }).then(async (res) => {
    if (!res.ok) throw new Error(`Tika HTTP failed with status ${res.status}`);
    return res.text();
  });
}

function tryTikaCli(buffer, filename) {
  const tmpPath = path.join(os.tmpdir(), `${Date.now()}-${filename}`);
  fs.writeFileSync(tmpPath, buffer);
  try {
    const probe = spawnSync('tika', ['--help'], { encoding: 'utf8' });
    if (probe.error) return null;
    const text = execFileSync('tika', ['-t', tmpPath], { encoding: 'utf8' });
    return text;
  } catch {
    return null;
  } finally {
    fs.rmSync(tmpPath, { force: true });
  }
}

export async function extractTextFromUpload(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  if (ext === '.txt') {
    return file.buffer.toString('utf8');
  }

  const httpResult = await tryTikaHttp(file.buffer, file.originalname).catch(() => null);
  if (httpResult) return httpResult;

  const cliResult = tryTikaCli(file.buffer, file.originalname);
  if (cliResult) return cliResult;

  throw new Error('Unable to extract text from this file. TXT works directly. For DOC, DOCX, or PDF, configure Apache Tika via TIKA_URL or install the tika CLI.');
}

function stripHtml(text) {
  return text
    .replace(/<\/?p[^>]*>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#0;/g, ' ');
}

function cleanupLine(line) {
  return line.replace(/\r/g, '').trim();
}

function parseQuestionBlock(block, sourceName) {
  const lines = block.split('\n').map(cleanupLine).filter(Boolean);
  if (lines.length < 5) return null;

  let questionText = '';
  const choices = {};
  let correctChoice = '';

  for (const line of lines) {
    const choiceMatch = line.match(/^([A-D])[\).:-]\s*(.+)$/i);
    if (choiceMatch) {
      choices[choiceMatch[1].toUpperCase()] = choiceMatch[2].trim();
      continue;
    }

    const answerMatch = line.match(/^(ANSWER|CORRECT)\s*[:=-]\s*([A-D])\b/i);
    if (answerMatch) {
      correctChoice = answerMatch[2].toUpperCase();
      continue;
    }

    if (!questionText) {
      questionText = line.replace(/^Q(?:UESTION)?\s*\d*[\).:-]?\s*/i, '').trim();
    } else {
      questionText += ' ' + line;
    }
  }

  if (!questionText || !choices.A || !choices.B || !choices.C || !choices.D || !correctChoice) {
    return null;
  }

  return {
    question_text: questionText,
    choice_a: choices.A,
    choice_b: choices.B,
    choice_c: choices.C,
    choice_d: choices.D,
    correct_choice: correctChoice,
    source_name: sourceName
  };
}

export function parseQuestionsFromText(rawText, sourceName = 'manual-import') {
  const normalized = stripHtml(rawText).replace(/\r\n/g, '\n');
  const blocks = normalized
    .split(/\n\s*\n(?=(?:Q(?:UESTION)?\s*\d*|\d+[\).]|[^\n]+\nA[\).:-]))/i)
    .map((chunk) => chunk.trim())
    .filter(Boolean);

  const parsed = blocks.map((block) => parseQuestionBlock(block, sourceName)).filter(Boolean);

  if (parsed.length > 0) return parsed;

  const fallbackBlocks = normalized.split(/\n(?=Q(?:UESTION)?\s*\d*[\).:-]?\s*)/i).map((s) => s.trim()).filter(Boolean);
  const fallback = fallbackBlocks.map((block) => parseQuestionBlock(block, sourceName)).filter(Boolean);
  if (fallback.length > 0) return fallback;

  throw new Error('No valid questions were detected. Check docs/import-template.md for the expected format.');
}
