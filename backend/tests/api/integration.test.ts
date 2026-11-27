import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../../src/app.js';

const here = dirname(fileURLToPath(import.meta.url));
const fixtureDir = resolve(here, '../../../fixtures/omr');

let app: FastifyInstance;

beforeAll(async () => {
  const context = await buildApp();
  app = context.app;
  await app.ready();
});

afterAll(async () => {
  await app.close();
});

/**
 * Builds a small but genuinely valid PDF.
 *
 * A malformed file makes the PDF parser hang, so the test uses a document
 * with a correct cross-reference table.
 */
function buildPdf(lines: readonly string[]): Buffer {
  const objects: string[] = [];
  const content = lines
    .map((line) => `(${line}) Tj 0 -20 Td`)
    .join('\n');

  objects.push('<< /Type /Catalog /Pages 2 0 R >>');
  objects.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  objects.push(
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 200] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
  );
  objects.push(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`);
  objects.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

  let pdf = '%PDF-1.4\n';
  const offsets: number[] = [];

  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });

  const xrefOffset = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (const offset of offsets) {
    pdf += `${offset.toString().padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\n`;
  pdf += `startxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

/**
 * Builds a multipart body for `app.inject`.
 *
 * Fastify's test injector needs the boundary to match the body, so the
 * payload is assembled here rather than handed over as a raw buffer.
 */
function multipart(
  fieldName: string,
  filename: string,
  contentType: string,
  content: Buffer,
): { payload: Buffer; headers: Record<string, string> } {
  const boundary = `----omrtest${Math.random().toString(36).slice(2)}`;
  const head = Buffer.from(
    `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="${fieldName}"; filename="${filename}"\r\n` +
      `Content-Type: ${contentType}\r\n\r\n`,
    'utf8',
  );
  const tail = Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8');

  return {
    payload: Buffer.concat([head, content, tail]),
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
  };
}

describe('open access without login or signup', () => {
  it('answers root and health probes cleanly', async () => {
    const [root, health] = await Promise.all([
      app.inject({ method: 'GET', url: '/' }),
      app.inject({ method: 'GET', url: '/health' }),
    ]);

    expect(root.statusCode).toBe(200);
    expect(health.statusCode).toBe(200);
  });

  it('handles concurrent cold-start requests without any authentication header', async () => {
    const [sheets, history, settings, models] = await Promise.all([
      app.inject({ method: 'GET', url: '/api/v1/answer-sheets' }),
      app.inject({ method: 'GET', url: '/api/v1/history' }),
      app.inject({ method: 'GET', url: '/api/v1/settings' }),
      app.inject({ method: 'GET', url: '/api/v1/models' }),
    ]);

    expect(sheets.statusCode).toBe(200);
    expect(history.statusCode).toBe(200);
    expect(settings.statusCode).toBe(200);
    expect(models.statusCode).toBe(200);
  });

  it('does not expose login or registration endpoints', async () => {
    const [login, register] = await Promise.all([
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/login',
        payload: { email: 'user@omr.app', password: 'password123' },
      }),
      app.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: 'user@omr.app', password: 'password123' },
      }),
    ]);

    expect(login.statusCode).toBe(404);
    expect(register.statusCode).toBe(404);
  });

  it('ignores any stale authorization header instead of blocking access', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/answer-sheets',
      headers: { authorization: 'Bearer stale-token-from-previous-build' },
    });

    expect(response.statusCode).toBe(200);
  });
});

describe('answer sheets', () => {
  it('creates, reads, updates, duplicates and deletes a sheet', async () => {
    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets',
      payload: {
        title: 'Physics Mock Test',
        totalQuestions: 3,
        answerOptions: ['A', 'B', 'C', 'D'],
        entries: [
          { questionNumber: 1, correctAnswer: 'A' },
          { questionNumber: 2, correctAnswer: 'C' },
          { questionNumber: 3, correctAnswer: 'B' },
        ],
      },
    });

    expect(create.statusCode).toBe(201);
    const created = (create.json() as { answerSheet: { id: string } }).answerSheet;

    const read = await app.inject({
      method: 'GET',
      url: `/api/v1/answer-sheets/${created.id}`,
    });
    expect(read.statusCode).toBe(200);
    expect((read.json() as { answerSheet: { title: string } }).answerSheet.title).toBe(
      'Physics Mock Test',
    );

    const update = await app.inject({
      method: 'PATCH',
      url: `/api/v1/answer-sheets/${created.id}`,
      payload: { title: 'Physics Mock Test v2' },
    });
    expect(update.statusCode).toBe(200);
    expect((update.json() as { answerSheet: { title: string } }).answerSheet.title).toBe(
      'Physics Mock Test v2',
    );

    const duplicate = await app.inject({
      method: 'POST',
      url: `/api/v1/answer-sheets/${created.id}/duplicate`,
    });
    expect(duplicate.statusCode).toBe(201);
    const copy = (duplicate.json() as { answerSheet: { id: string; title: string } }).answerSheet;
    expect(copy.id).not.toBe(created.id);
    expect(copy.title).toContain('copy');

    const remove = await app.inject({
      method: 'DELETE',
      url: `/api/v1/answer-sheets/${created.id}`,
    });
    expect(remove.statusCode).toBe(200);

    const gone = await app.inject({
      method: 'GET',
      url: `/api/v1/answer-sheets/${created.id}`,
    });
    expect(gone.statusCode).toBe(404);
  });

  it('refuses a key with a duplicate question number', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets',
      payload: {
        title: 'Broken',
        totalQuestions: 2,
        answerOptions: ['A', 'B'],
        entries: [
          { questionNumber: 1, correctAnswer: 'A' },
          { questionNumber: 1, correctAnswer: 'B' },
        ],
      },
    });

    expect(response.statusCode).toBe(400);
    const details = (response.json() as { error: { details: Array<{ code: string }> } }).error
      .details;
    expect(details.some((issue) => issue.code === 'duplicate_question_number')).toBe(true);
  });

  it('refuses an answer outside the allowed options', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets',
      payload: {
        title: 'Broken',
        totalQuestions: 1,
        answerOptions: ['A', 'B'],
        entries: [{ questionNumber: 1, correctAnswer: 'Z' }],
      },
    });

    expect(response.statusCode).toBe(400);
  });

  it('validates a key without saving it', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets/validate',
      payload: {
        title: 'Check',
        totalQuestions: 1,
        answerOptions: ['A', 'B'],
        entries: [{ questionNumber: 1, correctAnswer: 'A' }],
      },
    });

    expect(response.statusCode).toBe(200);
    expect((response.json() as { valid: boolean }).valid).toBe(true);
  });

  it('searches and filters the library', async () => {
    const search = await app.inject({
      method: 'GET',
      url: '/api/v1/answer-sheets?query=Physics',
    });

    expect(search.statusCode).toBe(200);
    const body = search.json() as { items: Array<{ title: string }> };
    expect(body.items.every((sheet) => sheet.title.includes('Physics'))).toBe(true);
  });
});

describe('scanning and evaluation', () => {
  it('reads a scanned sheet and evaluates it against a key', async () => {
    const image = await readFile(resolve(fixtureDir, 'filled.png'));

    const form = multipart('file', 'sheet.png', 'image/png', image);
    const upload = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      headers: form.headers,
      payload: form.payload,
    });

    expect(upload.statusCode).toBe(201);
    const scan = (upload.json() as { scan: { id: string; responses: unknown[] } }).scan;
    expect(scan.responses).toHaveLength(20);

    // The fixture marks A, B, C, D in turn.
    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets',
      payload: {
        title: 'Fixture key',
        totalQuestions: 20,
        answerOptions: ['A', 'B', 'C', 'D'],
        entries: Array.from({ length: 20 }, (_, index) => ({
          questionNumber: index + 1,
          correctAnswer: 'ABCD'[index % 4] as string,
        })),
      },
    });
    const sheetId = (create.json() as { answerSheet: { id: string } }).answerSheet.id;

    const evaluate = await app.inject({
      method: 'POST',
      url: `/api/v1/scans/${scan.id}/evaluate`,
      payload: { answerSheetId: sheetId },
    });

    expect(evaluate.statusCode).toBe(201);
    const evaluation = (evaluate.json() as {
      evaluation: { id: string; correctCount: number; accuracy: number; questions: unknown[] };
    }).evaluation;

    expect(evaluation.correctCount).toBe(20);
    expect(evaluation.accuracy).toBe(100);
    expect(evaluation.questions).toHaveLength(20);

    const exported = await app.inject({
      method: 'GET',
      url: `/api/v1/evaluations/${evaluation.id}/export?format=csv`,
    });
    expect(exported.statusCode).toBe(200);
    expect(exported.body).toContain('Question,Your answer,Correct answer,Status,Score,Note');
  });

  it('refuses an evaluation when the question counts do not match', async () => {
    const image = await readFile(resolve(fixtureDir, 'filled.png'));

    const form = multipart('file', 'sheet.png', 'image/png', image);
    const upload = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      headers: form.headers,
      payload: form.payload,
    });
    const scan = (upload.json() as { scan: { id: string } }).scan;

    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets',
      payload: {
        title: 'Short key',
        totalQuestions: 10,
        answerOptions: ['A', 'B', 'C', 'D'],
        entries: Array.from({ length: 10 }, (_, index) => ({
          questionNumber: index + 1,
          correctAnswer: 'A',
        })),
      },
    });
    const sheetId = (create.json() as { answerSheet: { id: string } }).answerSheet.id;

    const refused = await app.inject({
      method: 'POST',
      url: `/api/v1/scans/${scan.id}/evaluate`,
      payload: { answerSheetId: sheetId },
    });

    expect(refused.statusCode).toBe(409);
    const body = refused.json() as {
      error: { code: string; message: string; details: { warning: string; detail: string } };
    };

    expect(body.error.code).toBe('question_count_mismatch');
    expect(body.error.message).toBe(
      'The selected answer sheet contains 10 questions, but the scanned OMR sheet contains 20 questions.',
    );
    expect(body.error.details.detail).toMatch(/NOT EVALUATED/i);

    // Once the mismatch is acknowledged the evaluation runs, and the extra
    // questions are marked as not evaluated rather than incorrect.
    const accepted = await app.inject({
      method: 'POST',
      url: `/api/v1/scans/${scan.id}/evaluate`,
      payload: { answerSheetId: sheetId, acknowledgeMismatch: true },
    });

    expect(accepted.statusCode).toBe(201);
    const evaluation = (accepted.json() as {
      evaluation: { notEvaluatedCount: number; incorrectCount: number; correctCount: number };
    }).evaluation;

    expect(evaluation.notEvaluatedCount).toBe(10);
    expect(evaluation.correctCount).toBe(3);
    expect(evaluation.incorrectCount).toBe(7);
  });

  it('reports the count mismatch in the preflight check', async () => {
    const image = await readFile(resolve(fixtureDir, 'filled.png'));

    const form = multipart('file', 'sheet.png', 'image/png', image);
    const upload = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      headers: form.headers,
      payload: form.payload,
    });
    const scan = (upload.json() as { scan: { id: string } }).scan;

    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/answer-sheets',
      payload: {
        title: 'Long key',
        totalQuestions: 25,
        answerOptions: ['A', 'B', 'C', 'D'],
        entries: Array.from({ length: 25 }, (_, index) => ({
          questionNumber: index + 1,
          correctAnswer: 'A',
        })),
      },
    });
    const sheetId = (create.json() as { answerSheet: { id: string } }).answerSheet.id;

    const preflight = await app.inject({
      method: 'GET',
      url: `/api/v1/scans/${scan.id}/preflight?answerSheetId=${sheetId}`,
    });

    expect(preflight.statusCode).toBe(200);
    const body = preflight.json() as {
      detectedQuestionCount: number;
      mismatch: { warning: string; keyQuestionCount: number } | null;
    };

    expect(body.detectedQuestionCount).toBe(20);
    expect(body.mismatch?.keyQuestionCount).toBe(25);
    expect(body.mismatch?.warning).toBe(
      'The selected answer sheet contains 25 questions, but the scanned OMR sheet contains only 20 questions.',
    );
  });

  it('stores the answers the user corrected', async () => {
    const image = await readFile(resolve(fixtureDir, 'filled.png'));

    const form = multipart('file', 'sheet.png', 'image/png', image);
    const upload = await app.inject({
      method: 'POST',
      url: '/api/v1/scans',
      headers: form.headers,
      payload: form.payload,
    });
    const scan = (upload.json() as { scan: { id: string } }).scan;

    const responses = Array.from({ length: 20 }, (_, index) => ({
      questionNumber: index + 1,
      status: 'answered',
      selectedOption: 'A',
      markedOptions: ['A'],
      confidence: 1,
      fillRatio: 1,
    }));

    const save = await app.inject({
      method: 'PATCH',
      url: `/api/v1/scans/${scan.id}/responses`,
      payload: { responses },
    });

    expect(save.statusCode).toBe(200);
    const saved = (save.json() as { scan: { responses: Array<{ selectedOption: string }> } }).scan;
    expect(saved.responses).toHaveLength(20);
    expect(saved.responses.every((r) => r.selectedOption === 'A')).toBe(true);
  });

  it('lists and searches the scan history', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/history',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { items: Array<{ id: string }>; total: number };
    expect(body.total).toBeGreaterThan(0);

    const firstId = body.items[0]?.id ?? '';
    const searched = await app.inject({
      method: 'GET',
      url: `/api/v1/history?query=${encodeURIComponent(firstId)}`,
    });
    expect(searched.statusCode).toBe(200);
    expect((searched.json() as { items: Array<{ id: string }> }).items.some((i) => i.id === firstId)).toBe(true);
  });
});

describe('settings and models', () => {
  it('reads and updates the preferences', async () => {
    const read = await app.inject({
      method: 'GET',
      url: '/api/v1/settings',
    });
    expect(read.statusCode).toBe(200);

    const update = await app.inject({
      method: 'PATCH',
      url: '/api/v1/settings',
      payload: { theme: 'dark', moreSettingsEnabled: true },
    });
    expect(update.statusCode).toBe(200);

    const settings = (update.json() as { settings: { theme: string; moreSettingsEnabled: boolean } })
      .settings;
    expect(settings.theme).toBe('dark');
    expect(settings.moreSettingsEnabled).toBe(true);
  });

  it('lists the model roles', async () => {
    const response = await app.inject({
      method: 'GET',
      url: '/api/v1/models',
    });

    expect(response.statusCode).toBe(200);
    const body = response.json() as { roles: Array<{ role: string }> };
    expect(body.roles.map((role) => role.role)).toEqual([
      'vision',
      'document',
      'interpretation',
    ]);
  });

  it('never returns a stored API key', async () => {
    const create = await app.inject({
      method: 'POST',
      url: '/api/v1/secrets',
      payload: { name: 'My key', apiKey: 'nvapi-abcdefghijklmnopqrstuvwxyz123456' },
    });

    expect(create.statusCode).toBe(201);
    const secret = (create.json() as { secret: { hint: string } }).secret;
    expect(secret.hint).toBe('3456');
    expect(JSON.stringify(create.json())).not.toContain('nvapi-abcdefghijklmnopqrstuvwxyz');
  });

  it('rejects a model configuration for the wrong role', async () => {
    const response = await app.inject({
      method: 'PUT',
      url: '/api/v1/models/vision',
      payload: { adapterKind: 'nim-parse', model: 'nvidia/nemotron-3.5-parse' },
    });

    expect(response.statusCode).toBe(400);
  });
});

describe('uploads', () => {
  it('refuses a file that is not a supported document', async () => {
    const form = multipart(
      'file',
      'payload.php',
      'application/x-php',
      Buffer.from('<?php echo "not a document"; ?>'),
    );
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers: form.headers,
      payload: form.payload,
    });

    expect(response.statusCode).toBe(400);
    expect((response.json() as { error: { code: string } }).error.code).toBe(
      'unsupported_file_type',
    );
  });

  it('accepts a PDF and queues an import job', async () => {
    const pdf = buildPdf(['1  A', '2  B', '3  C', '4  D']);

    const form = multipart('file', 'key.pdf', 'application/pdf', pdf);
    const response = await app.inject({
      method: 'POST',
      url: '/api/v1/documents',
      headers: form.headers,
      payload: form.payload,
    });

    expect(response.statusCode).toBe(202);
    const body = response.json() as { document: { id: string }; jobId: string };
    expect(body.jobId.length).toBeGreaterThan(10);

    const job = await app.inject({
      method: 'GET',
      url: `/api/v1/jobs/${body.jobId}`,
    });
    expect(job.statusCode).toBe(200);
    expect((job.json() as { job: { type: string } }).job.type).toBe('document_import');
  });
});
