/**
 * A stand-in for the NVIDIA API, used to exercise the import pipeline
 * end to end without calling the real service.
 *
 *   node scripts/fake-nim.mjs [port]
 */
import { createServer } from 'node:http';

const port = Number.parseInt(process.argv[2] ?? '4100', 10);

const PARSE_REPLY = `
# Answer Key

<class_Section-header>Physics

1. A  <class_Text>
2. C  <class_Text>
3. B  <class_Text>
4. D  <class_Text>
`;

const CHAT_REPLY = JSON.stringify({
  totalQuestions: 4,
  answerOptions: ['A', 'B', 'C', 'D'],
  sections: [{ title: 'Physics', questionNumbers: [1, 2, 3, 4] }],
  answers: [
    { questionNumber: 1, correctAnswer: 'A', status: 'resolved', sourceRef: 'page 1 line 1' },
    { questionNumber: 2, correctAnswer: 'C', status: 'resolved', sourceRef: 'page 1 line 2' },
    { questionNumber: 3, correctAnswer: 'B', status: 'resolved', sourceRef: 'page 1 line 3' },
    { questionNumber: 4, correctAnswer: null, status: 'unresolved', reason: 'The tick is smudged.' },
  ],
  warnings: ['Question 4 could not be read.'],
  confidence: 0.86,
});

const server = createServer((request, response) => {
  const chunks = [];
  request.on('data', (chunk) => chunks.push(chunk));
  request.on('end', () => {
    const body = Buffer.concat(chunks).toString('latin1');
    console.log(`[fake-nim] ${request.method} ${request.url} (${body.length} bytes)`);

    response.setHeader('Content-Type', 'application/json');

    if (request.url === '/v1/parse') {
      response.statusCode = 200;
      response.end(
        JSON.stringify({
          content: PARSE_REPLY,
          finish_reason: 'stop',
          usage: { output_tokens: 256 },
        }),
      );
      return;
    }

    if (request.url === '/v1/chat/completions') {
      response.statusCode = 200;
      response.end(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: CHAT_REPLY } }],
          usage: { prompt_tokens: 400, completion_tokens: 120, total_tokens: 520 },
        }),
      );
      return;
    }

    response.statusCode = 404;
    response.end(JSON.stringify({ message: 'not found' }));
  });
});

server.listen(port, '127.0.0.1', () => {
  console.log(`[fake-nim] listening on http://127.0.0.1:${port}`);
});
