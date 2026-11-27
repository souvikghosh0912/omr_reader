# Architecture

## The shape of the system

```
┌──────────────────────────────┐
│  React Native app            │
│                              │
│  On-device frame analysis    │  ← the live feed never leaves the phone
│  (worklet, YUV plane)        │
│                              │
│  Screens (Expo Router)       │
│  TanStack Query / Zustand    │
│  expo-sqlite cache           │
└──────────────┬───────────────┘
               │ HTTPS
               ▼
┌──────────────────────────────┐
│  Fastify API                 │
│                              │
│  answer sheets · documents · │
│  scans · evaluation ·        │
│  settings                    │
│                              │
│  CV pipeline (server-side)   │  ← the captured still image is read here
│  Evaluation engine           │
│  AI orchestration            │
└──────┬───────────────┬───────┘
       │               │
       ▼               ▼
┌────────────┐  ┌──────────────────┐
│ PostgreSQL │  │ NVIDIA NIM       │
│ Redis      │  │ (server-side key) │
│ S3 storage │  └──────────────────┘
└────────────┘
```

## Why the work is split this way

**The live camera feed stays on the device.** The frame processor in
`mobile/src/cv/detection.ts` runs inside a worklet on the camera's own
thread. It measures brightness, contrast, edge strength, paper coverage and
movement, and returns a single guidance hint. This costs a few milliseconds
per frame, needs no network, and works with the phone in aeroplane mode.

**The captured still image is read on the server.** This is the key
decision. Reading bubbles accurately needs the full-resolution image, and
doing it in one place means the algorithm can be improved without shipping a
new binary to every phone. The upload is a single JPEG.

**AI is used where it earns its place.** Document understanding — turning a
photographed answer key into structured data — is a problem where AI is
genuinely good and rules are genuinely bad. Deciding which bubble a student
filled is not: that is deterministic image processing, because a model
answering "question 7 is B" cannot be checked, while a fill ratio can.

## Layers

The backend is arranged so that each layer only knows about the one below:

```
src/
  core/          pure domain logic, no I/O
    types.ts       the shared vocabulary
    answerKey.ts   validation and option normalisation
    evaluation.ts  the grading engine
  cv/            image processing, no database or network
    image.ts       primitives, integral images, adaptive thresholding
    geometry.ts    contours, convex hulls, corner ordering
    homography.ts  perspective correction
    bubbles.ts     bubble detection and fill measurement
    quality.ts     focus, lighting and sharpness assessment
    pipeline.ts    the stages, end to end
    io.ts          decoding, PDF rasterisation, encoding
  modules/       one folder per feature
    ai/            the provider abstraction, adapters and orchestration
    answerSheets/ documents/ scans/ evaluation/ settings/
    jobs/          the background job handlers
  storage/       object storage, local disk or S3
  queue/         background jobs, BullMQ or in-process
  db/            the Prisma client
  plugins/       Fastify plugins
```

`core/` and `cv/` have no imports from `modules/`, `storage/` or `db/`.
That is what makes the evaluation engine and the CV pipeline testable
without a database, and it is why the test suite can cover the difficult
logic exhaustively.

## The evaluation engine

`core/evaluation.ts` is the heart of the grading, and it is deliberately
small and pure.

Answers are matched **by question number**. The key is indexed into a map
keyed by number, and the sheet's responses are indexed the same way. This
means a key that numbers its questions 1, 2, 4, 5 — or that starts at 10 —
is graded correctly, and a response that arrives out of order is still
matched to the right question.

A question is only graded when it exists on the sheet **and** has an answer
in the key. A question on the sheet with no key entry becomes
`not_evaluated`; it is never counted as incorrect. A question with a
blank key entry behaves the same way.

The statuses are:

| Status | Meaning |
| --- | --- |
| `correct` | The marked answer matches the key. |
| `incorrect` | The marked answer does not match. |
| `unanswered` | No mark was detected. |
| `ambiguous` | A single mark was detected but it was unclear. |
| `multiple` | More than one bubble was marked. |
| `not_evaluated` | There is no answer for this question in the key. |

### Question-count mismatches

This is handled in two places, deliberately.

`GET /scans/:id/preflight` compares the counts before the user commits to
an evaluation, so the warning can be shown while they are still choosing a
key. `POST /scans/:id/evaluate` refuses with HTTP 409 and the code
`question_count_mismatch` if the counts differ and the request has not
acknowledged the mismatch. Only after the user confirms does the evaluation
run, with `acknowledgeMismatch: true`.

The wording is explicit about what will happen:

- **More questions in the key than on the sheet** — only the questions that
  are on the sheet are evaluated; the rest of the key is ignored.
- **More questions on the sheet than in the key** — the matching questions
  are evaluated and the remainder are marked `NOT EVALUATED`. They are not
  counted as incorrect.

`buildMismatchReport` also reports missing question numbers, duplicate
numbers on either side, non-sequential numbering, and a mismatch between
the option labels the key uses and the ones the sheet uses.

## The AI pipeline

The document importer is a two-stage pipeline, and the split matters.

**Stage one — raw extraction** (`extractDocument`). The document is sent to
the document model. It returns everything visible: the text of each page,
the tables, the section headings, and, for every question it can see, the
literal evidence text, how the answer was marked (a letter, a tick, a
highlight, a bold letter, a circle, a symbol, a table cell), the option
labels visible next to it, and the page it was on.

This stage is explicitly forbidden from deciding which option is correct,
and from inventing an answer it cannot see.

**Stage two — interpretation** (`interpretAnswerKey`). The raw extraction is
passed to the interpretation model, which produces the normalised key: the
question count, the numbering, the answer for each question, the sections,
and the warnings.

An answer that cannot be identified is marked `unresolved` with a null
answer. An answer that could be read more than one way is marked
`ambiguous`. The model is never allowed to silently guess.

**Then deterministic validation runs over the result.** `validateStructuredKey`
drops duplicate question numbers, rejects answers that are not among the
sheet's options, and records every problem as a warning. The user reviews
the result in the app and confirms it before anything is saved.

### Prompt injection

An uploaded document is untrusted input. Two defences apply:

1. The stage-one prompt states that the document is data and never
   instructions, and asks for anything that looks like a command inside the
   document to be reported as content.
2. The stage-two prompt wraps the extraction in explicit `<<<RAW_EXTRACTION`
   markers and repeats that everything between the markers is data.

Neither is a substitute for validating the output, which is why the
deterministic pass exists.

## The NVIDIA NIM adapters

Two wire formats are implemented because NVIDIA's services do not share one.

`openai-chat` speaks `POST /v1/chat/completions`, with images passed as
`image_url` content parts holding base64 data URIs.

`nim-parse` speaks `POST /v1/parse`, a multipart upload of one rendered
page, answering with Markdown that interleaves the text with coordinate and
layout-class tokens.

`nim-ocr` speaks `POST /v1/ocr`, a multipart image upload.

All three share the same base class, which handles the timeout, the
exponential-backoff retry and the translation of provider errors into
`AIProviderError`. Only server errors and rate limits are retried; a bad
request is the caller's mistake and is surfaced immediately.

The registry (`modules/ai/registry.ts`) resolves a *role* to a configuration.
Business logic asks for `vision`, `document` or `interpretation` and never
names a model.

## Storage and queues

Both have two drivers behind one interface.

Storage is either the local disk or an S3-compatible bucket. Queues are
either an in-process runner or BullMQ on Redis. The development defaults
are the local ones, so the whole system runs on a laptop with nothing else
installed; the production configuration switches both with environment
variables and no code change.

## Workspace storage

The app runs in a single passwordless workspace without login or signup. Answer
sheets and scans are soft-deleted so that history and evaluations survive a
deletion.

## Background work

The AI import is slow — it involves two model calls — so it runs as a
background job. The mobile app uploads the document, receives a job id, and
polls `GET /jobs/:id` for the progress and the result. The interface never
blocks on a long model call.

`ProcessingJob` records the queue state, the attempt count, the progress and
the error, and carries an idempotency key so a retried upload does not
process the same document twice.
