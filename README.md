# OMR Reader

An AI-assisted OMR (Optical Mark Recognition) scanner and answer-evaluation
system: a React Native mobile app that scans physical answer sheets, and a
backend that reads them with computer vision and grades them against answer
keys — including keys extracted from uploaded documents by NVIDIA NIM.

```
mobile/    React Native app (Expo SDK 58, TypeScript)
backend/   Fastify + Prisma API, CV pipeline, NVIDIA NIM adapters
fixtures/  Generated OMR sheet fixtures used by the CV tests
docs/      Architecture and deployment notes
```

## What it does

1. **Scan.** The camera is analysed on the device, frame by frame, so the app
   can tell the user to move closer, fix the lighting or hold steady before
   it captures. The live feed never leaves the phone; only the captured still
   image is uploaded.
2. **Read.** The server locates the sheet in the photo, corrects the
   perspective, finds the answer bubbles and measures how dark each one is.
   Deterministic image processing does the reading — AI is not used to decide
   which bubble was filled.
3. **Confirm.** Every detected answer is shown to the user, with unanswered,
   multiple-marked and unclear questions called out. The user can correct any
   answer before anything is graded.
4. **Match.** The user picks an answer sheet, either one they made by hand or
   one extracted from an uploaded document by a two-stage NVIDIA NIM pipeline.
5. **Evaluate.** Answers are matched **by question number**, not by position.
   A question-count mismatch is explained and must be acknowledged before the
   evaluation runs.
6. **Report.** The score, the accuracy, a question-by-question breakdown and
   a CSV or JSON export.

## Quick start

### Prerequisites

- Node.js 20 or newer
- npm 10 or newer
- An [NVIDIA API key](https://build.nvidia.com/) for the AI features (the
  scanning and evaluation features work without one)

### 1. The backend

```bash
cd backend
npm install
cp .env.example .env        # then edit it
npm run db:push             # create the local SQLite database
npm run dev                 # http://localhost:4000
```

The API runs on SQLite and with an in-process queue by default, so no other
services are needed for development. `GET /health` confirms it is up.

### 2. The mobile app

```bash
cd mobile
npm install
npx expo prebuild --clean   # the camera needs a development build
npm run ios                 # or: npm run android
```

The camera does not work in Expo Go — VisionCamera v5 needs a development
build, so run `expo prebuild` first.

Point the app at your machine by setting the API URL:

```bash
# mobile/.env
EXPO_PUBLIC_API_URL=http://localhost:4000
```

On the Android emulator use `http://10.0.2.2:4000`; on a physical device use
your computer's LAN address. The app also lets you change the server address
at runtime from **Settings → Server**, so one build works against any backend.

### 3. Building an APK

```bash
cd mobile
./scripts/generate-keystore.sh    # once, creates the release signing key
npx expo prebuild --platform android
cd android && ./gradlew assembleRelease
```

The installable APK lands at
`mobile/android/app/build/outputs/apk/release/app-release.apk`. See
[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the toolchain versions and for
how to point the app at a backend.

### 4. The tests

```bash
cd backend && npm test        # 87 tests: unit, CV and API integration
cd mobile  && npm test        # 30 tests: components and the frame analysis
```

The computer-vision tests run against the fixtures in `fixtures/omr`. They
are generated, not photographed, so every case has exact ground truth:

```bash
cd backend && npm run fixtures:generate
```

## Configuration

The backend reads its configuration from the environment; see
`backend/.env.example` for the full list. The ones that matter most:

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | PostgreSQL in production, SQLite in development |
| `SECRET_ENCRYPTION_KEY` | Base64-encoded 32-byte key that encrypts user-supplied API keys at rest. |
| `NVIDIA_NIM_API_KEY` | The server-side NVIDIA credential. **Never** shipped to the mobile app. |
| `NVIDIA_NIM_BASE_URL` | The NVIDIA endpoint. Defaults to `https://integrate.api.nvidia.com`. |
| `STORAGE_DRIVER` | `local` or `s3`. |
| `REDIS_URL` | When set, background jobs run on BullMQ instead of in-process. |

A user can also bring their own NVIDIA API key from the app's **Settings →
More Settings**. It is sent to the backend over HTTPS and stored encrypted
with AES-256-GCM; the server never returns it, only a four-character hint.

## Models

The default configuration works without any setup:

| Role | Adapter | Model |
| --- | --- | --- |
| Vision | OpenAI-compatible chat | `nvidia/nemotron-3.5-super-vl-120b-a12b` |
| Document | OpenAI-compatible chat | `nvidia/nemotron-3.5-super-vl-120b-a12b` |
| Interpretation | OpenAI-compatible chat | `nvidia/nemotron-3.5-lightning-30b-a3b` |

Two wire formats are implemented, because NVIDIA's services do not all speak
the same protocol:

- **`openai-chat`** — `POST /v1/chat/completions`, with images passed as
  `image_url` content parts carrying base64 data URIs. Used for vision and
  for answer interpretation.
- **`nim-parse`** — `POST /v1/parse`, a multipart upload of one rendered
  page. It answers with Markdown that interleaves the text with coordinate
  and layout-class tokens, which is what the raw extraction stage wants.
- **`nim-ocr`** — `POST /v1/ocr`, a multipart image upload, also supported.

Each role, model, endpoint, timeout and retry count can be changed in
Settings, and the connection can be tested from the same screen. Business
logic never names a model: it asks the registry for a role.

## Documentation

- [Architecture](docs/ARCHITECTURE.md) — how the pieces fit together
- [The OMR pipeline](docs/OMR_PIPELINE.md) — how a sheet is read
- [Deployment](docs/DEPLOYMENT.md) — running it in production

## Security

- API keys live on the server. The mobile bundle contains no credential.
- Uploads are validated by inspecting the file's magic bytes rather than
  trusting the declared type, and are size limited.
- Uploaded documents are treated as untrusted: the AI prompt states
  explicitly that the document is data and never instructions, and the
  model's output is validated by deterministic code before it is stored.
- The authorization header, API keys and document contents are redacted from
  the logs.
