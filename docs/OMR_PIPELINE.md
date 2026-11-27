# The OMR pipeline

How a photograph of an answer sheet becomes a set of answers, and why each
step works the way it does.

## The two halves

There are two analyses, and they run in different places.

**On the device** (`mobile/src/cv/detection.ts`) runs on every camera frame
inside a worklet. It answers the questions the user needs answered while
they are holding the phone: is the sheet in view, is the lighting good, is
the camera steady, is the image sharp enough. It never leaves the device.

**On the server** (`backend/src/cv/`) runs once, on the captured still image.
It does the actual reading: finding the sheet, straightening it, finding the
bubbles and measuring how dark each one is.

The split exists because the live frame arrives at 30 frames a second in a
compressed preview format, while the reading needs the full-resolution
still. Doing the live analysis on the device also means the guidance works
with no network at all.

## Stage 1 — finding the sheet

`detectDocument` works on a downscaled copy of the frame.

The paper is found with a **local brightness test** rather than a global
threshold. A global threshold splits a page in half when the light falls
across it; comparing each pixel with the local average identifies the paper
wherever the light falls. A uniform dark background would also pass a
purely local test, so the local brightness must additionally be a sensible
fraction of the brightest paper in the frame.

The largest connected region is taken, its contour is traced with a
bounded Moore-neighbour walk, and the convex hull of that contour gives the
outline. The hull is then reduced to the four corners.

**Ordering the corners** is done by sorting them by their angle around the
centroid and rotating the cycle so it starts at the top-left. Sorting by
coordinate comparisons instead gets this wrong for a rotated or strongly
skewed sheet — an early version of this code produced landscape
corrections for portrait sheets.

## Stage 2 — straightening the sheet

`correctPerspective` computes a homography from the four detected corners
to the corners of a rectangle, then warps the image through it.

The warp uses **inverse mapping with bilinear sampling**. Forward
scattering — pushing each source pixel into the destination — leaves holes
where the destination grid has no source pixel. Inverse mapping guarantees
every destination pixel is filled.

The output size is the average of the two edge lengths, so a sheet
photographed at an angle comes out the shape the paper actually is.

## Stage 3 — deciding which way up it is

`chooseOrientation` scores all four rotations by how plausible the bubble
grid looks in each. A sheet held upright has many short rows — one per
question, each a handful of options. A sheet turned on its side has a few
very long rows.

That resolves the axis. The remaining 180° is resolved by comparing the ink
above and below the grid, because an OMR sheet carries its header above the
questions. When the signal is weak the result is flagged as ambiguous and
the user is asked to check.

> A note on a bug this caught: the ink comparison originally indexed the
> pixel array with fractional coordinates. Every read returned `undefined`,
> the comparison silently returned zero, and the orientation was always
> "ambiguous". The fixture test for a 180°-rotated sheet now guards against
> exactly that.

## Stage 4 — finding the bubbles

This is the part that decides whether the reading is right.

**Candidate detection.** Every connected ink region is examined. A region
qualifies as a bubble when it is roughly square in proportion, the right
size, and — the decisive test — **roughly circular**.

The circularity test is a radial containment check: what fraction of the
region's ink falls inside the circle inscribed in its bounding box? A
circle scores 1. A square-ish blob scores well below 1 because its corners
lie outside.

This matters more than it sounds. Printed text is the same size as a bubble
and is often roughly square in its bounding box, so an aspect-ratio test
alone cannot tell the two apart. With the containment test, the letters in
the header and the question numbers are rejected and only the real bubbles
survive.

**Concentric merging.** A printed ring and a mark inside it are two separate
ink regions but describe one bubble, so candidates that share a centre are
merged, keeping the outer one.

**Radius consistency.** Bubbles whose radius differs markedly from the
dominant radius on the sheet are discarded. This is what removes the
remaining stray marks.

**Column mapping.** The rows are grouped vertically and the option columns
are derived from the rows that hold the most common number of bubbles. Each
bubble is then assigned to the column it is closest to, rather than by its
position within the row.

That last detail matters: a question where one bubble is missing must still
be read correctly, and positional indexing would shift every option after
the gap.

## Stage 5 — measuring the marks

`measureFillRatio` measures how dark the inside of a bubble is, relative to
the paper and the printed ring around it.

The paper level and the ink level are taken from the ring's immediate
surroundings, and the interior is compared against that range. An untouched
bubble scores 0; a solidly filled one approaches 1.

Three states follow:

| Fill ratio | State |
| --- | --- |
| at or above `markThreshold` (0.45) | marked |
| at or above `ambiguousThreshold` (0.2) | faint — flagged for review |
| below that | empty |

A question with one strong mark and one faint mark is reported as
`multiple`, not as a definite answer. A single faint mark is reported as
`ambiguous`. Neither is ever silently graded.

## Stage 6 — assessing quality

`assessQuality` measures brightness, contrast, sharpness and edge strength,
and reports the problems it finds.

**The sharpness measure is the interesting one.** The variance of the
Laplacian is the textbook focus measure, and it is kept — but it does not
discriminate well on its own. Blurring a page spreads each printed edge
over several pixels and so lowers the variance, but it lowers the overall
image variance too, and the two cancel: the ratio barely moves.

What *does* discriminate is the **mean gradient across the strongest 1% of
the image**. A sharp page has hard edges with a large gradient; a blurred
page spreads the same edge over many pixels, so the strongest gradients
weaken even though the overall contrast is almost unchanged. Taking only
the strongest 1% also keeps the measure independent of how much text the
page carries.

Measured on the fixtures:

| Blur | Edge strength |
| --- | --- |
| none | 220 |
| 4 px | 134 |
| 8 px | 100 |
| 12 px | 79 |

The threshold is 110.

## The fixtures

`backend/scripts/generate-fixtures.ts` synthesises the fixtures rather than
photographing them, so every case has exact ground truth: how many
questions there are, which option was marked, and how it was marked.

| Fixture | What it covers |
| --- | --- |
| `filled` | Every bubble filled |
| `faint` | Lightly filled bubbles — must be flagged, not guessed |
| `half-filled` | Half-filled bubbles |
| `crossed-out` | A cross drawn through the bubble |
| `multiple-marks` | Two bubbles marked on the same question |
| `empty-questions` | Questions left blank |
| `mixed` | Blank, faint, multiple and clean answers together |
| `blank` | No marks at all |
| `rotated-90`, `rotated-180`, `rotated-270` | Orientation |
| `perspective` | The sheet photographed at an angle |
| `low-light` | A strong lighting gradient across the page |
| `blurred` | Out of focus |

The current results: the clean sheet reads 20 of 20 questions correctly, the
faint sheet is flagged on all 20, the perspective and low-light sheets read
20 of 20 correctly, and the blurred sheet is refused with a blur warning
rather than a wrong answer.

## Performance

On the server, the full pipeline over a 900 × 1250 image takes roughly
300 ms, most of it in the adaptive threshold and the bubble pass. The
adaptive threshold uses an integral image, so every window sum is O(1).

On the device, the frame analysis samples the image onto a coarse grid —
about 25 000 cells on a 1080p frame — which keeps the per-frame cost in the
low milliseconds and leaves the camera pipeline free.
