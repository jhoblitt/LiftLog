# Left / right sides for weighted exercises

Date: 2026-09-23. Branch: `worktree-unilateral-sides`, based on `power-tracking-v3`.

## Goal

A weighted exercise can be marked as performed one side at a time. In a workout, each planned
set is then logged twice, once for the left side and once for the right, each with its own reps,
weight and (when tracked) power. Weight and reps carry forward, progress, chart and export per
side. The user does not create two exercises to get this.

Success looks like: a lifter programs "Lat pulldown, 3 sets, sides" once, opens a workout and sees
a left row and a right row of three tiles, logs each arm at its own weight, and next session each
arm comes back at its own weight and moves independently under the exercise's progression rules.

## Decisions taken with the user

- Progression runs per side. Each side is judged and moved as its own lineage.
- The weight dialog keeps "this set / uncompleted sets / all sets" meaning the whole exercise and
  gains a fourth choice, "this side", on split exercises.
- The exercise stats page shows left and right as two lines on the max-weight (or max-reps) and
  1RM charts in this version, not as a follow-up.
- The live workout lays a split exercise out as two labelled rows, left above right, with a small
  L or R badge on every tile so compact history tiles stay readable.

## Out of scope

- Per-side rest timers, alternating prompts, or any change to how the rest timer starts: it
  restarts after each logged tile, as it restarts after each set today.
- A What's New entry. The project rule excludes per-exercise options.
- The legacy (V1) C# AI planner models. The current V2 planner takes the generated schema.
- The plan-builder skill's missing `trackPower` documentation. That belongs on
  `power-tracking-v3`.
- Storage version bumps or migration steps. Both new fields are optional with a default, the
  precedent set by `trackPower` and `power`, so no chain stops compiling and older app versions
  still read newer data.

## Data model

### Blueprint

`WeightedExerciseBlueprint` gains `unilateral: boolean`, default `false`, carried through the
constructor, `of`, `fromJSON`, `toJSON`, `equals` and `with` exactly as `trackPower` is. The JSON
field is `unilateral?: boolean` on `WeightedExerciseBlueprintJSON` in `latest/blueprint.ts`, with a
doc comment for the generated schema and the plan-builder reference.

`unilateral` joins `progressionKey()`. Flipping it changes the recorded shape, so the lineage
starts over from the plan, the same rule that applies to changing the set count. `movementKey()`
is unchanged: stats and history for a name stay one row whether or not the exercise is split.

### Slots

A recorded exercise keeps one flat `potentialSets` list. A split exercise has two slots per
planned set, interleaved `L1, R1, L2, R2, …`. Interleaving is deliberate: the next-set focus, the
notification's "next set" text and the rest timer all walk left, right, next pair, which is the
order the work is done in.

The blueprint owns the slot layout so there is exactly one mapping between slot indices and
planned sets:

- `slotCount`: planned sets, doubled when split.
- `slots()`: the ordered list of `{ plannedIndex, side }`, `side` undefined for a bilateral
  exercise.
- `plannedIndexOf(slotIndex)` and `sideOf(slotIndex)`.
- `repsTargetForSet(index)` is defined over slot indices and maps through `plannedIndexOf`.
  Every existing caller already passes a slot index except the mid-session edit reconciliation
  and the editor's fixed-reps seed (index 0), both of which are rewritten to use planned indices
  explicitly.

`Side` is `'left' | 'right'`, exported from the blueprint models; the JSON mirror `SideJSON` lives
in `latest/session.ts`.

### Potential set

`PotentialSet` gains `side?: Side`, carried through `of`, `fromJSON`, `toJSON`, `equals` and
`with`. The JSON field is `side?: SideJSON` on `PotentialSetJSON`. The side lives on the slot, not
on the completion record, because it exists before the set is logged. It is redundant with
index parity on a well-formed exercise and is stored anyway: it makes exports and feed items
self-describing and survives any future reordering.

`RecordedWeightedExercise` gains `sideOf(index)` (the slot's own tag, falling back to the
blueprint's layout) and `indicesOn(side)`. Every existing method that takes a set index keeps
taking a slot index unchanged.

### Building and rebuilding the set list

Three places build `potentialSets` from a blueprint and one reconciles them; all four go through
`slots()`:

- A fresh exercise (`RecordedWeightedExercise.empty`, `Session.getEmptySession`) creates one
  empty slot per entry, tagged with its side.
- Carry-over at session start maps slot i of the last performance to slot i of the new one, so
  each side inherits its own weight, and its own target when reps are progressed. A previous
  performance of a different shape never reaches this code, because the progression key differs.
- The mid-session edit reconciles by `(plannedIndex, side)`. A new slot claims the existing set
  with the same planned index and side. When the split is turned on, the existing untagged set is
  claimed by the left slot and the right slot starts empty at that set's weight. When the split is
  turned off, the untagged slot claims the left set and the right sets are dropped, the same class
  of loss as reducing the set count.

## Progression

`isSuccessForProgressiveOverload` becomes per partition: for a bilateral exercise the single
partition is every set; for a split exercise there is a left and a right partition. A rule's
`applyTo` and `resetOn`, and `applyProgression`, take the partition's slot indices and rank, pick
and move only within it. "First / middle / last" and "lowest" are evaluated inside the partition, so
"middle" of three per side is the middle set of that side. Session start applies progression to
each partition whose previous performance succeeded, independently.

The progression example dialog in the editor renders its worked example with the same grouped
layout as the live workout, so a split exercise's example reads as two rows.

## Live workout UI

- `WeightedExercise` groups tiles by side into two rows for a split exercise, each row led by a
  short side label. Tile indices, tap, long-press, weight and power handlers are unchanged; the
  grouping is presentation only.
- `PotentialSetDisplay` shows a small side badge (`L` / `R`, `testID="repcount-side"`) in the top
  left of the reps block whenever the slot carries a side. The badge appears in the compact
  history tiles too.
- The weight dialog gets a fourth chip, "This side", shown only on split exercises
  (`testID="repcount-apply-weight-to-this-side"`). `WeightAppliesTo` gains `'thisSide'`, meaning
  every set on the tapped set's side, completed or not, the direct analogue of "all sets". Editing
  only the remaining sets of one side is done set by set; that trade-off is accepted to keep the
  chip row at four.
- The previous-reps hint keeps reading the same slot index of the last same-key performance,
  which is the same side by construction.
- The exercise editor gets a `SegmentedListSwitch` for the flag after the power switch, labelled
  by a new i18n key.

## Summaries and text

- Filled summary (feed, history, cards): runs are grouped per side, one side per line, e.g.
  `L 3 × 12 @ 30kg` over `R 3 × 12 @ 27.5kg`, because the summary column is narrow and a
  wrapped one-liner would break mid-run. The power suffix stays a single exercise-wide peak.
- Planned summary: the existing shape gets a leading `L/R` marker, with the weight range spanning
  both sides, e.g. `L/R 3 × 12 @ 27.5–30kg`.
- The side labels come from i18n (`L`, `R`) so translators can shorten them for their script.

## Stats

`WeightedExerciseStatistics` gains an optional `bySide` block, present when any set in range
carries a side: per side, the best-set series on the primary axis (load or reps) and the 1RM
series, as aligned optional series so the two lines share x-axis points, the way the session card
already does. Untagged sets from earlier bilateral sessions stay in the flat series and out of
`bySide`.

On the expanded exercise page, when `bySide` is present, the max-weight (or max-reps) card and the
1RM card keep their single line, and a second card for each draws the two sides with a left/right
legend, so splitting an exercise never hides its earlier history. Volume, power and the reps
breakdown stay flat: volume is total work across both sides, power is a peak, and the histogram
counts attempts.

Personal records and the overall grid are unchanged; a heavier single-side set is a legitimate
record for the movement.

## Export and integrations

- CSV export gains a `Side` column, `left` / `right` / empty. JSON export carries the field
  through `toJSON` unchanged.
- Health export is unchanged: it already sums reps over every logged set, which for a split
  exercise is both sides' work.
- The Android workout notification reads the next slot's target from the slot itself instead of
  indexing planned sets by slot index, mirroring what the JS side already prefers. Nothing else in
  the native handlers depends on the set count.
- Feed payloads are opaque to the backend; nothing changes there.

## Plan tooling

- Plan diff: an `exerciseUnilateral` change with detection, application and a label, alongside the
  `exerciseTrackPower` one.
- AI plan fill: `unilateral` defaults like `trackPower` does.
- Schemas: regenerate the four schema copies and the plan validator with `npm run json-schema`.
- Plan-builder reference (`format.md`) and `docs/PlanFileFormat.md`: document the field.
- `docs/Progression.md`: a short section on how sides carry over and progress.

## Testing

Unit specs, mirroring the power-tracking precedents:

- Blueprint: slot layout, `repsTargetForSet` over slots, the progression key change, JSON round
  trip, `equals` and `with`.
- Potential set and recorded exercise: side tag round trip, `indicesOn`, `withWeight` with
  `thisSide`, per-partition success.
- Progression: per-partition `applyTo`, `resetOn` and `applyProgression`, including "middle" and
  "lowest" inside a side.
- Session: mid-session edit toggling the split on and off, empty session construction.
- Session service: carry-over per side and independent progression at session start.
- Stats: `bySide` presence, alignment and exclusion of untagged sets.
- Summary formatter: filled and planned split summaries.
- Export: the CSV column (snapshot update).
- Plan diff, AI fill and plan-file fixtures for the new field.

### Emulator verification

The feature is exercised end to end on the local Android emulator (`Pixel_9_API_36`, Android 16,
x86_64) before the branch is called done. A dev-client build is installed once and JavaScript
changes reload through Metro, so each UI commit is checked without a rebuild. The pass covers, in
order:

1. Create a plan exercise with the split on; the editor shows the switch and the plan card reads
   `L/R 3 × 12`.
2. Start the workout: two labelled rows, badges on every tile, the focus ring on L1.
3. Log left and right sets at different weights, including one edit through "this side"; the rest
   timer starts after each tile and the notification names the next slot's target.
4. Finish the workout; the history summary reads per side.
5. Start the next session: each side comes back at its own weight, and a side that hit every
   target moves under the exercise's rule while a side that missed does not.
6. Open the exercise's stats page: two-line max-weight and 1RM cards with a legend below the flat ones.
7. Export CSV and confirm the `Side` column.

Each step is checked by a screenshot and, where the text matters, a UI hierarchy dump. Maestro
flows are not extended in this change; the existing flow covers a bilateral exercise and stays
green.

## Commit structure

Three logical commits:

1. Model and storage: blueprint flag and slots, side tag, carry-over, mid-session reconciliation,
   per-partition progression, plan diff, AI fill, schemas and plan docs.
2. Stats, summaries and export: `bySide`, the formatter, the CSV column, the progression doc.
3. UI: rows and badge, weight chip, editor switch, stats charts, notification target lookup.
