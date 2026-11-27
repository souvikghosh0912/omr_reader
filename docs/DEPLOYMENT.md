# Deployment

## What runs where

| Component | What it is |
| --- | --- |
| `api` | The Fastify API. Stateless; scale it horizontally. |
| `worker` | The background job runner. Scale it independently. |
| `postgres` | The database. |
| `redis` | The BullMQ queue and the cache. |
| `minio` (or any S3-compatible service) | Object storage for documents and scans. |

The API is stateless — sessions live in PostgreSQL, files live in object
storage — so several instances can run behind a load balancer. The AI import
throughput scales by adding `worker` replicas.

## With Docker Compose

```bash
cd backend
cp .env.example .env
```

Set at least these in `.env`:

```bash
# Exactly 32 bytes, base64 encoded:  openssl rand -base64 32
SECRET_ENCRYPTION_KEY=...
# The server-side NVIDIA credential. The mobile app never sees it.
NVIDIA_NIM_API_KEY=nvapi-...
```

Then:

```bash
docker compose up --build
```

The API comes up on `http://localhost:4000`. The compose file runs
`prisma migrate deploy` before the API starts, so the schema is applied on
every deployment.

MinIO's console is on `http://localhost:9001` with the credentials from
`.env` (`minioadmin` by default — change them).

## Without Docker

The backend needs Node 20+, PostgreSQL, Redis and an S3-compatible bucket.

```bash
cd backend
npm ci --omit=dev
npx prisma migrate deploy --schema prisma/schema.prisma
node dist/index.js
```

And run the workers separately:

```bash
node dist/worker.js
```

## Database

`prisma/schema.prisma` is the canonical schema and targets PostgreSQL.
`prisma/schema.dev.prisma` targets SQLite and is generated from the
canonical one:

```bash
npm run db:schema:sync
```

The canonical schema is written in a provider-portable subset — no native
enums, no `Json` columns, UUIDs from `@default(uuid())` — so the rewrite
between the two is a pure datasource substitution and the two cannot drift.

Migrations live in `prisma/migrations/` and are written for PostgreSQL.

## Storage

Set `STORAGE_DRIVER=s3` and the S3 variables to use a bucket. The driver
works with AWS S3, MinIO, Cloudflare R2 and anything else that speaks the
S3 API. For a self-hosted MinIO, point `S3_ENDPOINT` at it and set
`S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`.

With `STORAGE_DRIVER=local`, files are written under `STORAGE_PATH` and
served from `/files/`. That is fine for a single instance but not for a
scaled one.

## The mobile app

The app is a React Native application built with Expo. It needs a
development build because VisionCamera v5 does not work in Expo Go.

```bash
cd mobile
npx expo prebuild --clean
npx expo run:ios        # or run:android
```

For a release build use EAS:

```bash
npm install -g eas-cli
eas build --platform ios --profile production
eas build --platform android --profile production
```

Set the API URL at build time:

```bash
EXPO_PUBLIC_API_URL=https://omr.example.com
```

The build-time URL is only the default. The app reads a server address from
the device on start-up, and **Settings → Server** lets the user change it, so a
single APK can be pointed at whichever backend is reachable from the device.
`app.json` also needs the camera permission string, which it already carries.

## Building an APK locally

Everything needed to produce an installable `.apk` is in the repository. The
release build is signed with a real key, so it installs over an earlier
version and can be updated in place.

```bash
cd mobile
npm install
npx expo prebuild --platform android     # regenerates the android/ project
cd android
./gradlew assembleRelease
```

The APK lands at:

```
mobile/android/app/build/outputs/apk/release/app-release.apk
```

Install it on a connected device with:

```bash
adb install -r app/build/outputs/apk/release/app-release.apk
```

### The signing key

The release build is signed with a key that lives outside the generated
Android project. Create it once with:

```bash
cd mobile
./scripts/generate-keystore.sh
```

That writes `mobile/keystore/release.keystore` and `mobile/keystore.properties`.
Both are development credentials and both are git-ignored; they must be
replaced before the app is published anywhere.

The `keystore.properties` file points the Gradle project at the key:

```
storeFile=keystore/release.keystore
storePassword=…
keyAlias=omr-reader
keyPassword=…
```

Nothing else needs to change. The `./plugins/with-android-release-build.js`
config plugin reads these during `expo prebuild` and writes the signing
config into the Gradle project, so the `android/` directory can be deleted
and regenerated at any time.

Keep the key file: without it, an installed app cannot be updated in place,
only uninstalled and reinstalled.

### What the build needs

| Requirement | Version |
| --- | --- |
| Node.js | 20 or newer |
| JDK | 17 or newer |
| Android SDK platform | 37 |
| Android build-tools | 37.0.0 |
| Android NDK | 27.1.12297006 |

These are the versions React Native 0.88 compiles against. Point the build at
your SDK by creating `mobile/android/local.properties`:

```
sdk.dir=/Users/you/Library/Android/sdk
```

### Choosing the ABI

By default the APK carries all four ABIs, which makes it large. To build for
one architecture only:

```bash
./gradlew assembleRelease -PreactNativeArchitectures=arm64-v8a
```

`arm64-v8a` covers every physical device made in the last decade.
`x86_64` is what the Android emulator on an Intel or Apple Silicon Mac uses.

### Reaching the backend from the device

The app allows cleartext HTTP, so it can talk to a backend on your local
network over `http://`. Point the device at the machine running the API:

```bash
# In the backend/.env
HOST=0.0.0.0
```

Then set the server address in the app. In **Settings → Server**, tap **Change
server address** and enter the address of the development machine, for example
`http://192.168.1.20:4000`. The Android emulator reaches the host at
`http://10.0.2.2:4000`, which is the default it starts with.

## HTTPS and the public URL

The API must be served over HTTPS. Terminate TLS at the load balancer and
forward to the API's port 4000. Set `PUBLIC_BASE_URL` so the URLs handed to
the app point at the public host.

`CORS_ORIGINS` should list the origins that may call the API. The default is
`*`, which is fine for a mobile app — there is no browser origin — but
tighten it if you also serve a web client.

## Security checklist

- [ ] `SECRET_ENCRYPTION_KEY` is 32 random bytes, base64 encoded. Without
      it, users cannot store their own API keys and the server refuses to
      decrypt them.
- [ ] `NVIDIA_NIM_API_KEY` is set on the server only. It is never compiled
      into the mobile bundle.
- [ ] The database is not reachable from the public internet.
- [ ] TLS is terminated in front of the API.
- [ ] The S3 bucket is private; the API serves the files.
- [ ] `CORS_ORIGINS` is set to what you actually need.
- [ ] The rate limit is left on (`RATE_LIMIT_PER_MINUTE`, default 120).
- [ ] `MAX_UPLOAD_BYTES` is left at a sensible value (default 25 MB).

## Scaling

**The API** is stateless. Run several instances behind a load balancer. The
rate limiter keys on the user id when there is one and on the IP otherwise,
so it works across instances without shared state.

**The workers** scale the AI import throughput. Each one takes jobs from
Redis. The queue has a concurrency of 4 per worker, so four workers handle
16 imports at once.

**The AI requests** are the scarce resource. Two limits protect it: the
`AI_TIMEOUT_MS` timeout and the `AI_MAX_RETRIES` backoff. If you are
paying per token, lower the worker concurrency rather than the timeout.

**The database** should use a connection pool. The compose file sets
`connection_limit=20`; size it against the number of API instances times
the pool size per instance, and check it against the server's limit.

## Monitoring

The API logs structured JSON. The authorization header, API keys and
document contents are redacted. The fields worth watching are the request
route, the status code, the response time, and the queue depth.

The `ProcessingJob` table records every background job with its status,
attempt count and error, so a failed import can be found and retried.

## Backing up

Back up PostgreSQL — it holds the users, the answer sheets and the results.
The object storage holds the uploaded documents and the scanned images. The
two should be backed up together, because a scan row without its image is
not very useful.
