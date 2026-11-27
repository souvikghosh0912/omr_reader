# Mobile screen contract

Every screen in this app is built from the same primitives. Read this before
writing a screen — it exists so that independently written screens still look
and behave like one product.

## Stack

- React Native + Expo SDK 58, TypeScript (`strict`, `noUncheckedIndexedAccess`).
- Expo Router for navigation. File-based routes live in `mobile/app/`.
- TanStack Query for server state (`useQuery`, `useMutation`, `useQueryClient`).
- Zustand for client state (`mobile/src/state/`).
- `react-native-reanimated` and `react-native-gesture-handler` for animation.

## Theme

```ts
import { useTheme } from '@/theme/ThemeProvider';
const { colors, spacing, radii, typography, shadows, isDark } = useTheme();
```

- Never hard-code a colour. Use `colors.*` for everything.
- Never hard-code padding. Use `spacing.*` (4, 8, 12, 16, 20, 24, 32, 40, 48).
- Never hard-code a corner radius. Use `radii.*`.
- Text styles come from `typography.*` — for example `typography.title2`,
  `typography.body`, `typography.captionStrong`.
- Semantic colours: `colors.success`, `colors.danger`, `colors.warning`,
  `colors.info`, and their matching `*Surface` variants for backgrounds.

## Components

Import from `@/components`:

| Component | Purpose |
| --- | --- |
| `Screen` | Page shell: background, safe area, scroll. Use it as the root of every screen. |
| `AppHeader` | Title bar with an optional back button and a right-hand action. |
| `Button` | `variant`: `primary` \| `secondary` \| `ghost` \| `danger` \| `outline`. `size`: `sm` \| `md` \| `lg`. |
| `Chip` | A toggleable pill for filters and multi-select. |
| `Badge` | A small status pill. `tone`: `neutral` \| `success` \| `danger` \| `warning` \| `info` \| `primary`. |
| `Card` | A raised surface. Give it `onPress` to make it tappable. |
| `CardHeader` | Title + subtitle row inside a card. |
| `DetailRow` | A label/value row. |
| `StatTile` | A large number with a label. |
| `TextField` | A labelled input. Supports `error` and `hint`. |
| `NumberField` | A numeric-only input. |
| `SearchField` | A search input with a clear button. |
| `EmptyState` | The placeholder for an empty list. |
| `LoadingState` | A centred spinner. |
| `ErrorState` | An error message with a retry action. |
| `Banner` | A prominent message. `tone`: `info` \| `success` \| `warning` \| `danger`. |
| `ModalSheet` | A bottom sheet modal. |
| `ProgressRing` | The circular accuracy ring (SVG). |
| `ProgressBar` | A linear progress bar. |
| `GradientBackground`, `HorizontalGradient`, `Divider`, `SectionHeader` | Layout helpers. |

## Data

```ts
import { apiGet, apiPost, apiPatch, apiDelete, apiUpload, ApiError } from '@/lib/api';
```

Every endpoint lives under `/api/v1`. Response types are in `@/types/api`.

- `apiGet<T>(path)` — JSON GET.
- `apiPost<T>(path, body)` — JSON POST.
- `apiUpload<T>(path, { uri, name, type })` — multipart upload.
- Errors are thrown as `ApiError` with `.status`, `.code` and `.message`.

Use TanStack Query for anything remote:

```ts
const query = useQuery({
  queryKey: ['answer-sheets', search],
  queryFn: () => apiGet<Paginated<AnswerSheet>>(`/answer-sheets?query=${encodeURIComponent(search)}`),
});
```

Local persistence lives in `@/lib/database` (expo-sqlite): `cacheAnswerSheets`,
`readCachedAnswerSheets`, `cacheHistory`, `readCachedHistory`,
`removeCachedAnswerSheet`, `removeCachedHistory`.

## Rules

1. Every screen renders a `LoadingState` while loading and an `ErrorState`
   with a retry action when the request fails. Never leave a blank screen.
2. Every destructive action asks first — use `Alert.alert`.
3. Every list that the user can search or filter is paginated by the server.
4. Show real empty states with a call to action. Never show placeholder text.
5. Use `Alert.alert` for confirmations and `ModalSheet` for pickers.
6. Disable a submit button while it is in flight and pass `loading` to `Button`.
7. Add `accessibilityLabel` to icon-only buttons and `testID` to anything a
   test will query.

## Routes

| Route | File | Purpose |
| --- | --- | --- |
| `(tabs)/index` | `app/(tabs)/index.tsx` | Dashboard |
| `(tabs)/answers` | `app/(tabs)/answers.tsx` | Answer-sheet library |
| `(tabs)/history` | `app/(tabs)/history.tsx` | Scan history |
| `scan` | `app/scan.tsx` | The camera scanner |
| `scan/confirm` | `app/scan/confirm.tsx` | Review the extracted answers |
| `scan/key` | `app/scan/key.tsx` | Choose the answer sheet to evaluate against |
| `sheets/create` | `app/sheets/create.tsx` | Create an answer sheet by hand |
| `sheets/[id]` | `app/sheets/[id].tsx` | View or edit an answer sheet |
| `import/index` | `app/import/index.tsx` | Import an answer key with AI |
| `import/review` | `app/import/review.tsx` | Review the extracted answer key |
| `results/[id]` | `app/results/[id].tsx` | The evaluation result |
| `results/[id]/breakdown` | `app/results/[id]/breakdown.tsx` | Question-by-question results |
| `settings` | `app/settings.tsx` | Settings |

`app/settings.tsx` is registered in `app/_layout.tsx`; add it there if it is
missing.

## The API

| Method | Path | Notes |
| --- | --- | --- |
| GET | `/answer-sheets?query=&sourceType=&page=&pageSize=` | A paginated list |
| POST | `/answer-sheets` | Creates a sheet |
| GET | `/answer-sheets/:id` | One sheet with its entries |
| PATCH | `/answer-sheets/:id` | Updates a sheet |
| POST | `/answer-sheets/:id/duplicate` | Copies a sheet |
| DELETE | `/answer-sheets/:id` | Soft-deletes a sheet |
| POST | `/answer-sheets/validate` | Validates without saving |
| POST | `/documents` | Multipart upload → `{ document, jobId }` |
| GET | `/documents/:id` | The document |
| GET | `/jobs/:id` | The job status and result |
| POST | `/scans` | Multipart image upload → `{ scan }` |
| GET | `/scans/:id` | One scan with its responses |
| PATCH | `/scans/:id/responses` | Saves the answers the user corrected |
| GET | `/scans/:id/preflight?answerSheetId=` | The question-count mismatch check |
| POST | `/scans/:id/evaluate` | `{ answerSheetId, acknowledgeMismatch? }` → `{ evaluation }` |
| GET | `/evaluations/:id` | One evaluation |
| GET | `/evaluations/:id/export?format=json\|csv` | The export |
| GET | `/history?query=&page=&pageSize=` | The scan history |
| GET | `/settings` | The preferences |
| PATCH | `/settings` | Updates the preferences |
| GET | `/models` | The model roles and the current configuration |
| PUT | `/models/:role` | Updates a model configuration |
| POST | `/models/test` | `{ role }` — tests the connection |
| GET/POST/DELETE | `/secrets` | The user's own API keys |

### Question-count mismatch

`POST /scans/:id/evaluate` refuses with HTTP 409 and the code
`question_count_mismatch` when the number of detected questions differs from
the number of answers in the key. The client must show
`error.details.warning` and `error.details.detail` in a dialog, and only
retry with `acknowledgeMismatch: true` once the user has confirmed.

`GET /scans/:id/preflight?answerSheetId=` returns the same comparison before
the evaluation is attempted, so the warning can be shown while the user picks
a key.
