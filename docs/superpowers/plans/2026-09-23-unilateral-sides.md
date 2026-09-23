# Left / Right Sides Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A weighted exercise can be marked as performed one side at a time, so each planned set is logged twice (left, right) with its own reps, weight and power, and each side carries over, progresses, charts and exports on its own.

**Architecture:** A blueprint flag `unilateral` plus a slot layout owned by the blueprint (two interleaved slots per planned set, `L1, R1, L2, …`). The recorded exercise keeps one flat `potentialSets` list; each `PotentialSet` carries a `side` tag. Everything downstream keeps iterating the flat list, so volume, records and exports are right by construction; only progression, carry-over reconciliation, the summary, stats and the UI learn about sides.

**Tech Stack:** Expo / React Native, TypeScript, Vitest, ts-pattern, react-native-gifted-charts, Tolgee i18n, generated JSON schemas (`npm run json-schema`) that also feed the Android worker's Kotlin codegen.

**Spec:** `docs/superpowers/specs/2026-09-23-unilateral-sides-design.md`

## Global Constraints

- Work in the worktree `/home/jhoblitt/github/LiftLog/.claude/worktrees/unilateral-sides` on branch `worktree-unilateral-sides` (tracks `power-tracking-v3`). Run every command from there; never `cd` to the main clone.
- App commands run from `<worktree>/app`. There is no `node_modules` there yet; Task 0 installs it.
- `npx <tool>` fails in the sandbox (`EROFS ~/.npm/_cacache`); use `./node_modules/.bin/<tool>` or `npm run <script>`. `npx vitest run <file>` does work.
- Run `npm run typecheck` (tsgo), `./node_modules/.bin/oxlint <files>`, `./node_modules/.bin/eslint <files>` and `./node_modules/.bin/oxfmt --write <files>` on the files you touched before each commit. Do not run `oxfmt --check .` (it trips on sandbox overlay files).
- Pre-existing failures that are not yours to fix, and must stay the only ones: tsgo errors in `src/components/presentation/workout/exercise-notes-display.tsx` (`visibility`) and `src/components/presentation/workout/weighted/potential-set-display.tsx` (`userSelect`); oxlint `no-unsafe-assignment` at `src/store/settings/effects.ts:84,88`.
- Both new persisted fields are optional with a default. No storage version bump, no migration step, nothing under `storage/versions/initial/` or `migrations/` changes.
- Slot order on a split exercise is exactly `left, right` per planned set, interleaved. `Side` is `'left' | 'right'`.
- i18n keys added (all in `app/src/i18n/en.json`, values verbatim): `exercise.unilateral.label` = "Log each side separately"; `exercise.unilateral.body` = "Every set is logged twice, left and right, each with its own reps and weight."; `exercise.this_side.label` = "This side"; `exercise.side.left.label` = "Left"; `exercise.side.right.label` = "Right"; `exercise.side.left.short` = "L"; `exercise.side.right.short` = "R"; `plan.diff.sides.label` = "Left / right sides".
- Test IDs added: `repcount-side`, `set-row-left`, `set-row-right`, `repcount-apply-weight-to-this-side`, `exercise-unilateral`, `side-stats-legend`.
- Commit messages end with `Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>`. No process notes in commit messages. Commit with `git commit` from the worktree; git commands that act on state run with the sandbox disabled.
- Comments say what the code cannot; delete any that restate it.

## Review Focus

1. A split exercise whose previous performance has more slots than the plan now has (the plan was shortened between sessions with the same key never happening, but a legacy over-long list can): carry-over maps slot to slot and past-the-end targets fall back to the last planned set. Pinned in Task 6.
2. Tapping a right-side slot of a per-set rep scheme (12/10/8) must seed that planned set's target, not the target at the slot's own index. Pinned in Task 3.
3. A reps-only split exercise (`resistance: 'none'`): the summary shows no weights and a reps rule climbs each side on its own. Pinned in Tasks 5 and 9.
4. One movement whose history mixes bilateral and split sessions: flat series include every session, `bySide` only the split ones, and both sides get a point for every split session. Pinned in Task 8.
5. Editing the set count of a split exercise mid-session keeps both sides of the surviving sets and opens both sides of a new one. Pinned in Task 6.

---

### Task 0: Worktree toolchain

**Files:** none committed.

- [ ] **Step 1: Install dependencies in the worktree**

Run (from `<worktree>/app`):
```bash
npm_config_cache=$TMPDIR/npm-cache npm install --no-audit --no-fund
git checkout -- package-lock.json
git status --short
```
Expected: `node_modules` present, `git status` clean.

- [ ] **Step 2: Establish the baseline**

Run:
```bash
npm run typecheck 2>&1 | tail -5
npx vitest run 2>&1 | tail -5
```
Expected: exactly the two pre-existing tsgo errors from Global Constraints; all Vitest files pass.

---

### Task 1: The `unilateral` flag and `Side` type

**Files:**
- Modify: `app/src/models/blueprint-models/index.ts` (the `WeightedExerciseBlueprintInit` interface, the `WeightedExerciseBlueprint` class, `progressionKey`)
- Modify: `app/src/models/storage/versions/latest/blueprint.ts` (`WeightedExerciseBlueprintJSON`)
- Test: `app/src/models/blueprint-models/index.spec.ts`

**Interfaces:**
- Produces: `export const Sides = ['left', 'right'] as const; export type Side = (typeof Sides)[number];` and `WeightedExerciseBlueprint.unilateral: boolean` (constructor's tenth positional argument, default `false`), readable through `of`, `fromJSON`, `toJSON`, `equals`, `with`. `progressionKey()` contains `_sides` when the flag is set.

- [ ] **Step 1: Write the failing tests**

Append to `app/src/models/blueprint-models/index.spec.ts`:

```ts
describe('WeightedExerciseBlueprint.unilateral', () => {
  it('defaults to false', () => {
    expect(WeightedExerciseBlueprint.empty().unilateral).toBe(false);
  });

  it('reads absent JSON as false', () => {
    const json = WeightedExerciseBlueprint.empty().toJSON();
    delete (json as { unilateral?: boolean }).unilateral;
    expect(WeightedExerciseBlueprint.fromJSON(json).unilateral).toBe(false);
  });

  it('round-trips through JSON', () => {
    const blueprint = WeightedExerciseBlueprint.empty().with({ unilateral: true });
    expect(WeightedExerciseBlueprint.fromJSON(blueprint.toJSON()).unilateral).toBe(true);
  });

  it('is part of equality', () => {
    const both = WeightedExerciseBlueprint.empty();
    const split = both.with({ unilateral: true });
    expect(both.equals(split)).toBe(false);
    expect(split.equals(both.with({ unilateral: true }))).toBe(true);
  });

  it('survives with()', () => {
    const split = WeightedExerciseBlueprint.empty().with({ unilateral: true });
    expect(split.with({ sets: 5 }).unilateral).toBe(true);
    expect(split.with({ unilateral: false }).unilateral).toBe(false);
  });

  it('joins the progression key, so flipping it starts the lineage over', () => {
    const both = WeightedExerciseBlueprint.of({ name: 'Row', sets: 3 });
    const split = both.with({ unilateral: true });
    expect(split.progressionKey()).not.toBe(both.progressionKey());
    expect(split.progressionKey()).toContain('_sides');
    expect(split.movementKey()).toBe(both.movementKey());
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/models/blueprint-models/index.spec.ts`
Expected: FAIL, `unilateral` is not a known property.

- [ ] **Step 3: Add the type, the field and the key suffix**

In `app/src/models/blueprint-models/index.ts`, next to `LoadBases` / `Resistance`:

```ts
/** Which side of the body a slot of a split exercise is for. */
export const Sides = ['left', 'right'] as const;
export type Side = (typeof Sides)[number];
```

In `WeightedExerciseBlueprintInit`, after `trackPower?: boolean;`:

```ts
  unilateral?: boolean;
```

In the constructor, after `readonly trackPower: boolean = false,`:

```ts
    /** Performed one side at a time: every planned set is logged once per side. See {@link slots}. */
    readonly unilateral: boolean = false,
```

Update the `of` doc comment from "nine positional arguments" to "ten positional arguments". In `of`, after `init.trackPower ?? false,` add `init.unilateral ?? false,`. In `fromJSON`, after `json.trackPower ?? false,` add `json.unilateral ?? false,`. In `equals`, after `this.trackPower === other.trackPower` add `&& this.unilateral === other.unilateral`. In `toJSON`, after `trackPower: this.trackPower,` add `unilateral: this.unilateral,`. In `with`, after `other.trackPower ?? this.trackPower,` add `other.unilateral ?? this.unilateral,`.

Replace `progressionKey`:

```ts
  /** See {@link ProgressionKey} and {@link repsAreProgressed}. */
  progressionKey(): ProgressionKey {
    const base = `${this.name}_${this.type}_${this.plannedSets.length}`;
    // A split exercise records twice the slots, so it is a different shape to carry from.
    const shape = this.unilateral ? `${base}_sides` : base;
    return (this.repsAreProgressed ? shape : `${shape}_${plannedSetsKey(this.plannedSets)}`) as ProgressionKey;
  }
```

In `app/src/models/storage/versions/latest/blueprint.ts`, after the `trackPower?: boolean;` member of `WeightedExerciseBlueprintJSON`:

```ts
  /**
   * When true, the exercise is performed one side at a time: every planned set is
   * logged twice, left then right, each with its own reps and weight
   * (e.g. single-arm rows, split squats).
   */
  unilateral?: boolean;
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/models/blueprint-models/index.spec.ts`
Expected: PASS (all, including the existing exact-string progression key tests).

- [ ] **Step 5: Lint, format, commit**

```bash
./node_modules/.bin/oxfmt --write src/models/blueprint-models/index.ts src/models/blueprint-models/index.spec.ts src/models/storage/versions/latest/blueprint.ts
./node_modules/.bin/oxlint src/models/blueprint-models/index.ts src/models/storage/versions/latest/blueprint.ts
git add src/models/blueprint-models/index.ts src/models/blueprint-models/index.spec.ts src/models/storage/versions/latest/blueprint.ts
git commit -m "feat(model): Add a unilateral flag to weighted exercise blueprints" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 2: Slot layout on the blueprint

**Files:**
- Modify: `app/src/models/blueprint-models/index.ts` (`WeightedExerciseBlueprint`)
- Test: `app/src/models/blueprint-models/index.spec.ts`

**Interfaces:**
- Consumes: `Side`, `Sides`, `unilateral` from Task 1.
- Produces: `export interface SetSlot { plannedIndex: number; side: Side | undefined }`; on `WeightedExerciseBlueprint`: `slots(): SetSlot[]`, `get slotCount(): number`, `plannedIndexOf(slotIndex: number): number`, `sideOf(slotIndex: number): Side | undefined`; `repsTargetForSet(index)` now takes a slot index.

- [ ] **Step 1: Write the failing tests**

Append to `app/src/models/blueprint-models/index.spec.ts`:

```ts
describe('WeightedExerciseBlueprint slots', () => {
  it('lays a bilateral exercise out one slot per planned set', () => {
    const bp = WeightedExerciseBlueprint.of({ sets: 3 });
    expect(bp.slotCount).toBe(3);
    expect(bp.slots()).toEqual([
      { plannedIndex: 0, side: undefined },
      { plannedIndex: 1, side: undefined },
      { plannedIndex: 2, side: undefined },
    ]);
    expect(bp.plannedIndexOf(2)).toBe(2);
    expect(bp.sideOf(1)).toBeUndefined();
  });

  it('interleaves left and right for a split exercise', () => {
    const bp = WeightedExerciseBlueprint.of({ sets: 2, unilateral: true });
    expect(bp.slotCount).toBe(4);
    expect(bp.slots()).toEqual([
      { plannedIndex: 0, side: 'left' },
      { plannedIndex: 0, side: 'right' },
      { plannedIndex: 1, side: 'left' },
      { plannedIndex: 1, side: 'right' },
    ]);
    expect(bp.plannedIndexOf(3)).toBe(1);
    expect(bp.sideOf(2)).toBe('left');
    expect(bp.sideOf(3)).toBe('right');
  });

  it('reads a per-set target through the slot layout', () => {
    const bp = WeightedExerciseBlueprint.of({
      unilateral: true,
      repsConfig: {
        type: 'perSet',
        targets: [
          { min: 12, max: 12 },
          { min: 10, max: 10 },
          { min: 8, max: 8 },
        ],
      },
    });
    expect(bp.repsTargetForSet(2)).toEqual({ min: 10, max: 10 });
    expect(bp.repsTargetForSet(3)).toEqual({ min: 10, max: 10 });
    // Past the end, the last planned set, as before.
    expect(bp.repsTargetForSet(9)).toEqual({ min: 8, max: 8 });
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/models/blueprint-models/index.spec.ts`
Expected: FAIL, `slotCount` / `slots` undefined.

- [ ] **Step 3: Implement the slot layout**

In `app/src/models/blueprint-models/index.ts`, next to `PlannedSet`:

```ts
/** One logging slot of a performance: which planned set it performs, and for which side. */
export interface SetSlot {
  plannedIndex: number;
  side: Side | undefined;
}
```

In `WeightedExerciseBlueprint`, replace `repsTargetForSet` and add the layout methods beside it:

```ts
  /**
   * How a performance lays its sets out. A split exercise performs every planned set once per side,
   * left then right, so the focus ring, the notification and the rest timer walk the sets in the
   * order they are done.
   */
  slots(): SetSlot[] {
    return this.plannedSets.flatMap((_, plannedIndex) =>
      this.unilateral ? Sides.map((side) => ({ plannedIndex, side })) : [{ plannedIndex, side: undefined }],
    );
  }

  get slotCount(): number {
    return this.plannedSets.length * (this.unilateral ? 2 : 1);
  }

  /** The planned set a slot performs. */
  plannedIndexOf(slotIndex: number): number {
    return this.unilateral ? Math.floor(slotIndex / 2) : slotIndex;
  }

  sideOf(slotIndex: number): Side | undefined {
    if (!this.unilateral) {
      return undefined;
    }
    return slotIndex % 2 === 0 ? 'left' : 'right';
  }

  /**
   * Over slot indices, not planned ones: a split exercise's third slot is its second planned set's
   * left side. Past the end of the plan, the last planned set.
   */
  repsTargetForSet(index: number): RepsTarget {
    const plannedIndex = this.plannedIndexOf(index);
    const target = this.plannedSets[plannedIndex]?.reps ?? this.plannedSets.at(-1)?.reps ?? { min: 0, max: 0 };
    return { min: target.min, max: target.max };
  }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/models/blueprint-models/index.spec.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/models/blueprint-models/index.ts src/models/blueprint-models/index.spec.ts
git add src/models/blueprint-models/index.ts src/models/blueprint-models/index.spec.ts
git commit -m "feat(model): Give weighted blueprints a per-side slot layout" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 3: Side tag on potential sets and the empty exercise

**Files:**
- Modify: `app/src/models/storage/versions/latest/session.ts` (`PotentialSetJSON`)
- Modify: `app/src/models/session-models/recorded-weighted-exercise.ts` (`PotentialSet`, `RecordedWeightedExercise.empty`, new `sideOf` / `indicesOn`)
- Modify: `app/src/models/session-models/session.ts` (`getEmptySession`)
- Modify: `app/src/models/session-models/__test__/helpers.ts` (`filledPotentialSet`, `emptyPotentialSet`, `makeRecordedExercise`)
- Test: `app/src/models/session-models/recorded-weighted-exercise.spec.ts`, `app/src/models/session-models/session.spec.ts`

**Interfaces:**
- Consumes: `Side`, `slots()`, `sideOf`, `repsTargetForSet` from Tasks 1 and 2.
- Produces: `PotentialSetJSON.side?: SideJSON`; `PotentialSet.side?: Side` (fourth constructor argument; `of({ side })`, `with({ side })` clears when passed `undefined`); `RecordedWeightedExercise.sideOf(index: number): Side | undefined`; `RecordedWeightedExercise.indicesOn(side: Side): number[]`; test helpers `filledPotentialSet(reps, time, weight?, target?, power?, side?)`, `emptyPotentialSet(weight?, target?, side?)`, and `makeRecordedExercise` tags sides from the blueprint.

- [ ] **Step 1: Write the failing tests**

Append to `app/src/models/session-models/recorded-weighted-exercise.spec.ts`:

```ts
describe('PotentialSet.side', () => {
  it('defaults to undefined and is cleared by with({ side: undefined })', () => {
    const untagged = emptyPotentialSet();
    expect(untagged.side).toBeUndefined();
    const left = untagged.with({ side: 'left' });
    expect(left.side).toBe('left');
    expect(left.with({ weight: new Weight(5, 'kilograms') }).side).toBe('left');
    expect(left.with({ side: undefined }).side).toBeUndefined();
  });

  it('round-trips through JSON and stays absent when unset', () => {
    const right = emptyPotentialSet(100, { min: 10, max: 10 }, 'right');
    expect(PotentialSet.fromJSON(right.toJSON()).side).toBe('right');
    expect(emptyPotentialSet().toJSON().side).toBeUndefined();
  });

  it('is part of equality', () => {
    const a = emptyPotentialSet(100, { min: 10, max: 10 }, 'left');
    expect(a.equals(emptyPotentialSet(100, { min: 10, max: 10 }, 'left'))).toBe(true);
    expect(a.equals(emptyPotentialSet(100, { min: 10, max: 10 }, 'right'))).toBe(false);
    expect(a.equals(emptyPotentialSet(100, { min: 10, max: 10 }))).toBe(false);
  });
});

describe('RecordedWeightedExercise sides', () => {
  it('lays an empty split exercise out left, right, per planned set', () => {
    const ex = RecordedWeightedExercise.empty(makeWeightedBlueprint({ sets: 2, unilateral: true }), 'kilograms');
    expect(ex.potentialSets.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right']);
    expect(ex.potentialSets.every((s) => s.target.max === 10 && s.weight.value.isZero())).toBe(true);
  });

  it('leaves a bilateral exercise untagged', () => {
    const ex = RecordedWeightedExercise.empty(makeWeightedBlueprint({ sets: 2 }), 'kilograms');
    expect(ex.potentialSets.map((s) => s.side)).toEqual([undefined, undefined]);
    expect(ex.indicesOn('left')).toEqual([]);
  });

  it('lists the slots on one side', () => {
    const ex = RecordedWeightedExercise.empty(makeWeightedBlueprint({ sets: 3, unilateral: true }), 'kilograms');
    expect(ex.indicesOn('left')).toEqual([0, 2, 4]);
    expect(ex.indicesOn('right')).toEqual([1, 3, 5]);
    expect(ex.sideOf(3)).toBe('right');
  });

  it('cycles a right-side slot up to its own planned set, not the target at its index', () => {
    const bp = makeWeightedBlueprint({
      unilateral: true,
      repsConfig: {
        type: 'perSet',
        targets: [
          { min: 12, max: 12 },
          { min: 10, max: 10 },
          { min: 8, max: 8 },
        ],
      },
    });
    const ex = RecordedWeightedExercise.empty(bp, 'kilograms').withCycledRepCount(3, tick());
    expect(ex.getSet(3).set?.repsCompleted).toBe(10);
  });
});
```

Append to `app/src/models/session-models/session.spec.ts` (inside a new top-level `describe`):

```ts
describe('Session.getEmptySession', () => {
  it('tags the slots of a split exercise', () => {
    const bp = makeWeightedBlueprint({ sets: 2, unilateral: true });
    const session = Session.getEmptySession(new SessionBlueprint('Day', [bp], ''), 'kilograms');
    const ex = session.recordedExercises[0] as RecordedWeightedExercise;
    expect(ex.potentialSets.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right']);
  });
});
```

(`session.spec.ts` already imports `Session`, `SessionBlueprint`, `RecordedWeightedExercise` and `makeWeightedBlueprint`; add any that is missing.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/models/session-models/`
Expected: FAIL on `side`.

- [ ] **Step 3: Implement**

`app/src/models/storage/versions/latest/session.ts`, replace `PotentialSetJSON`:

```ts
/** Mirrors `Side` in the blueprint models. */
export type SideJSON = 'left' | 'right';

export interface PotentialSetJSON {
  /** The target this session is chasing for the set, seeded from the blueprint and then its own. */
  target: PlannedSetJSON;
  set?: RecordedSetJSON | undefined;
  weight: WeightJSON;
  /** Which side of a split exercise this slot is for; absent on a bilateral exercise. */
  side?: SideJSON | undefined;
}
```

`app/src/models/session-models/recorded-weighted-exercise.ts`:

Change the blueprint import to `import { MovementKey, ProgressionKey, RepsTarget, Side, WeightedExerciseBlueprint } from '@/models/blueprint-models';`.

Replace `PotentialSet` in full:

```ts
export class PotentialSet {
  readonly type = 'PotentialSet';
  constructor(
    readonly set: RecordedSet | undefined,
    readonly weight: Weight,
    /** The target this set is chasing, carried on the performance rather than re-read from the plan. */
    readonly target: RepsTarget = { min: 0, max: 0 },
    /**
     * Which side of a split exercise this slot is for. Stored rather than derived from the index so
     * an export or a feed item reads on its own.
     */
    readonly side?: Side,
  ) {}

  /** Build a set from named fields; preferred over the constructor, which leads with the absent one. */
  static of(init: { set?: RecordedSet | undefined; weight: Weight; target?: RepsTarget; side?: Side }): PotentialSet {
    return new PotentialSet(init.set, init.weight, init.target, init.side);
  }

  static fromJSON(json: PotentialSetJSON): PotentialSet {
    return new PotentialSet(
      json.set ? RecordedSet.fromJSON(json.set) : undefined,
      Weight.fromJSON(json.weight),
      { min: json.target.reps.min, max: json.target.reps.max },
      json.side,
    );
  }

  equals(other: PotentialSet | undefined): boolean {
    if (!other) {
      return false;
    }
    if (other === this) {
      return true;
    }
    return (
      (this.set?.equals(other.set) ?? other.set === undefined) &&
      this.weight.equals(other.weight) &&
      this.target.min === other.target.min &&
      this.target.max === other.target.max &&
      this.side === other.side
    );
  }

  with(other: Partial<PotentialSet>): PotentialSet {
    return new PotentialSet(
      'set' in other ? other.set : this.set,
      'weight' in other ? other.weight! : this.weight,
      other.target ?? this.target,
      'side' in other ? other.side : this.side,
    );
  }

  toJSON(): PotentialSetJSON {
    return {
      target: { reps: { min: this.target.min, max: this.target.max } },
      set: this.set?.toJSON(),
      weight: this.weight.toJSON(),
      side: this.side,
    };
  }
}
```

Replace `RecordedWeightedExercise.empty` and add the two side methods after `repsTargetForSet`:

```ts
  static empty(b: WeightedExerciseBlueprint, unit: WeightUnit): RecordedWeightedExercise {
    return new RecordedWeightedExercise(
      b,
      b.slots().map((slot, index) =>
        PotentialSet.of({ weight: new Weight(0, unit), target: b.repsTargetForSet(index), side: slot.side }),
      ),
      undefined,
    );
  }

  /** The slot's own tag, falling back to the blueprint's layout. */
  sideOf(index: number): Side | undefined {
    return this.potentialSets[index]?.side ?? this.blueprint.sideOf(index);
  }

  /** The slot indices on one side, in order. Empty on a bilateral exercise. */
  indicesOn(side: Side): number[] {
    return this.potentialSets.flatMap((_, index) => (this.sideOf(index) === side ? [index] : []));
  }
```

`app/src/models/session-models/session.ts`, in `getEmptySession`, replace the weighted arm of the `match` with:

```ts
        .with(P.instanceOf(WeightedExerciseBlueprint), (we) => RecordedWeightedExercise.empty(we, defaultWeightUnit))
```

(If `PotentialSet` and `Weight` become unused imports in `session.ts`, leave them; Task 6 uses both.)

`app/src/models/session-models/__test__/helpers.ts`: add `Side` to the blueprint-models import and replace the three helpers:

```ts
export function filledPotentialSet(
  reps: number,
  time: OffsetDateTime,
  weight = new Weight(100, 'kilograms'),
  target: RepsTarget = { min: 10, max: 10 },
  power?: number,
  side?: Side,
) {
  return PotentialSet.of({
    set: RecordedSet.of({ repsCompleted: reps, completionDateTime: time, power }),
    weight,
    target,
    side,
  });
}

/** A set loaded but not yet logged — the state every set starts a session in. */
export function emptyPotentialSet(
  weight: Weight | number = 100,
  target: RepsTarget = { min: 10, max: 10 },
  side?: Side,
) {
  return PotentialSet.of({
    weight: typeof weight === 'number' ? new Weight(weight, 'kilograms') : weight,
    target,
    side,
  });
}

/**
 * An exercise with the given reps logged against its blueprint's targets, the way the app seeds a
 * session. Pass `undefined` for a set that was never filled out. A split blueprint takes one entry
 * per slot: left, right, left, right.
 */
export function makeRecordedExercise(
  blueprint: WeightedExerciseBlueprint,
  reps: (number | undefined)[],
  weight = new Weight(100, 'kilograms'),
  at: (index: number) => OffsetDateTime = () => tick(),
) {
  return new RecordedWeightedExercise(
    blueprint,
    reps.map((r, index) => {
      const target = blueprint.repsTargetForSet(index);
      const side = blueprint.sideOf(index);
      return r === undefined
        ? emptyPotentialSet(weight, target, side)
        : filledPotentialSet(r, at(index), weight, target, undefined, side);
    }),
    undefined,
  );
}
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/models/session-models/ src/store src/components`
Expected: PASS.

- [ ] **Step 5: Typecheck, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/models/session-models/recorded-weighted-exercise.ts src/models/session-models/recorded-weighted-exercise.spec.ts src/models/session-models/session.ts src/models/session-models/session.spec.ts src/models/session-models/__test__/helpers.ts src/models/storage/versions/latest/session.ts
git add src/models/session-models src/models/storage/versions/latest/session.ts
git commit -m "feat(model): Tag potential sets with their side" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 4: "This side" weight scope and per-partition success

**Files:**
- Modify: `app/src/models/session-models/recorded-weighted-exercise.ts`
- Test: `app/src/models/session-models/recorded-weighted-exercise.spec.ts`

**Interfaces:**
- Consumes: `sideOf`, `indicesOn`, `Sides`.
- Produces: `WeightAppliesTo = 'thisSet' | 'thisSide' | 'uncompletedSets' | 'allSets'`; `RecordedWeightedExercise.partitions: number[][]`; `RecordedWeightedExercise.isSuccessWithin(indices: number[]): boolean`. `isSuccessForProgressiveOverload` is unchanged.

- [ ] **Step 1: Write the failing tests**

Append to `app/src/models/session-models/recorded-weighted-exercise.spec.ts`:

```ts
describe('RecordedWeightedExercise per-side operations', () => {
  const split = () => makeRecordedExercise(makeWeightedBlueprint({ sets: 2, unilateral: true }), [10, 10, 10, 9]);

  it('applies a weight to every slot on the tapped side', () => {
    const ex = split().withWeight(1, new Weight(30, 'kilograms'), 'thisSide');
    expect(ex.potentialSets.map((s) => s.weight.value.toNumber())).toEqual([100, 30, 100, 30]);
  });

  it('treats "this side" as every set on a bilateral exercise', () => {
    const ex = makeRecordedExercise(makeWeightedBlueprint({ sets: 2 }), [10, 10]).withWeight(
      0,
      new Weight(30, 'kilograms'),
      'thisSide',
    );
    expect(ex.potentialSets.map((s) => s.weight.value.toNumber())).toEqual([30, 30]);
  });

  it('partitions a bilateral exercise as one lineage and a split one per side', () => {
    expect(makeRecordedExercise(makeWeightedBlueprint({ sets: 3 }), [10, 10, 10]).partitions).toEqual([[0, 1, 2]]);
    expect(split().partitions).toEqual([
      [0, 2],
      [1, 3],
    ]);
  });

  it('judges success within a partition', () => {
    const ex = split();
    expect(ex.isSuccessWithin([0, 2])).toBe(true);
    expect(ex.isSuccessWithin([1, 3])).toBe(false);
    expect(ex.isSuccessForProgressiveOverload).toBe(false);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/models/session-models/recorded-weighted-exercise.spec.ts`
Expected: FAIL (`thisSide` not assignable; `partitions` undefined).

- [ ] **Step 3: Implement**

In `app/src/models/session-models/recorded-weighted-exercise.ts`, add `Sides` to the blueprint-models import, change the type and `withWeight`, and add the two members after `isComplete`:

```ts
export type WeightAppliesTo = 'thisSet' | 'thisSide' | 'uncompletedSets' | 'allSets';
```

```ts
  withWeight(setIndex: number, weight: Weight, applyTo: WeightAppliesTo) {
    return match(applyTo)
      .with('thisSet', () => this.withSet(setIndex, (s) => s.with({ weight })))
      // Every slot on the tapped set's side, logged or not: the side's answer to "all sets".
      .with('thisSide', () => {
        const side = this.sideOf(setIndex);
        return this.with({
          potentialSets: this.potentialSets.map((s, index) => (this.sideOf(index) === side ? s.with({ weight }) : s)),
        });
      })
      .with('uncompletedSets', () => this.withAllSets((s) => s.with({ weight: s.set ? s.weight : weight })))
      .with('allSets', () => this.withAllSets((s) => s.with({ weight })))
      .exhaustive();
  }
```

```ts
  /**
   * The groups of slots that progress as one lineage: every slot for a bilateral exercise, each side
   * on its own for a split one.
   */
  get partitions(): number[][] {
    return this.blueprint.unilateral
      ? Sides.map((side) => this.indicesOn(side))
      : [this.potentialSets.map((_, index) => index)];
  }

  /** Whether every one of the given slots was logged at or above its target. */
  isSuccessWithin(indices: number[]): boolean {
    return indices.every((index) => {
      const set = this.potentialSets[index]?.set;
      return !!set && set.repsCompleted >= this.repsTargetForSet(index).max;
    });
  }
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/models/session-models/recorded-weighted-exercise.spec.ts`
Expected: PASS.

- [ ] **Step 5: Typecheck, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/models/session-models/recorded-weighted-exercise.ts src/models/session-models/recorded-weighted-exercise.spec.ts
git add src/models/session-models/recorded-weighted-exercise.ts src/models/session-models/recorded-weighted-exercise.spec.ts
git commit -m "feat(model): Scope weight edits and success to one side" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 5: Progression within a partition

**Files:**
- Modify: `app/src/models/blueprint-models/index.ts` (`ProgressionRule.applyTo`, `resetOn`, `indicesToMove`, `lowestByWeight`, `lowestByNumber`, `pickFrom`, `applyProgression`)
- Test: `app/src/models/blueprint-models/index.spec.ts`

**Interfaces:**
- Consumes: `RecordedWeightedExercise.indicesOn`, `getSet`, `repsTargetForSet`; test helper `makeRecordedExercise`.
- Produces: `ProgressionRule.applyTo(exercise, within?: number[])`, `ProgressionRule.resetOn(exercise, within?: number[])`, `applyProgression(progression, exercise, within?: number[])`. `within` defaults to every slot, so every existing caller is unchanged.

- [ ] **Step 1: Write the failing tests**

Add to the imports of `app/src/models/blueprint-models/index.spec.ts`: `applyProgression` from `@/models/blueprint-models`, `Weight` from `@/models/weight`, and `makeRecordedExercise` from `@/models/session-models/__test__/helpers`. Append:

```ts
describe('progression within a side', () => {
  const kg = (n: number) => new Weight(n, 'kilograms');
  const weights = (ex: RecordedWeightedExercise) => ex.potentialSets.map((s) => s.weight.value.toNumber());

  it('moves only the slots handed in', () => {
    const bp = WeightedExerciseBlueprint.of({ sets: 2, unilateral: true, progression: [ProgressionRule.load(bn(2.5))] });
    const ex = makeRecordedExercise(bp, [10, 10, 10, 10], kg(20));
    expect(weights(applyProgression(bp.progression, ex, ex.indicesOn('right')))).toEqual([20, 22.5, 20, 22.5]);
  });

  it('ranks "lowest" and picks "middle" inside the side', () => {
    const rule = ProgressionRule.load(bn(2.5), { type: 'lowestSets', pick: 'middle' });
    const bp = WeightedExerciseBlueprint.of({ sets: 3, unilateral: true, progression: [rule] });
    const ex = makeRecordedExercise(bp, [10, 10, 10, 10, 10, 10], kg(20))
      .withSet(1, (s) => s.with({ weight: kg(15) }))
      .withSet(3, (s) => s.with({ weight: kg(15) }));
    // Right side is [15, 15, 20]: the lowest two are its first and second slots; "middle" of three
    // is the second. The left side's own middle (index 2) is untouched.
    expect(weights(applyProgression(bp.progression, ex, ex.indicesOn('right')))).toEqual([20, 15, 20, 17.5, 20, 20]);
  });

  it('climbs reps per side and resets only that side on handover', () => {
    const ladder = ProgressionRule.of({ axis: 'reps', step: bn(1), ceiling: bn(11), onCeiling: 'reset' });
    const bp = WeightedExerciseBlueprint.of({
      sets: 1,
      unilateral: true,
      progression: [ladder, ProgressionRule.load(bn(2.5))],
    });
    const first = applyProgression(bp.progression, makeRecordedExercise(bp, [10, 10], kg(20)), [0]);
    expect(first.potentialSets.map((s) => s.target.max)).toEqual([11, 10]);
    expect(weights(first)).toEqual([20, 20]);
    // The ladder has topped out on the left: the load rule moves that side and the ladder resets its reps.
    const second = applyProgression(bp.progression, first, [0]);
    expect(second.potentialSets.map((s) => s.target.max)).toEqual([10, 10]);
    expect(weights(second)).toEqual([22.5, 20]);
  });

  it('still moves every set when no partition is given', () => {
    const bp = WeightedExerciseBlueprint.of({ sets: 2, progression: [ProgressionRule.load(bn(2.5))] });
    expect(weights(applyProgression(bp.progression, makeRecordedExercise(bp, [10, 10], kg(20))))).toEqual([22.5, 22.5]);
  });
});
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/models/blueprint-models/index.spec.ts`
Expected: FAIL: the first test moves every slot; the third resets both.

- [ ] **Step 3: Implement**

In `app/src/models/blueprint-models/index.ts`, replace `applyTo`, `resetOn` and `indicesToMove` on `ProgressionRule`:

```ts
  /**
   * The exercise with this rule's move made within `within` (every slot by default), or `undefined`
   * when the rule has nothing left to move there. A split exercise progresses each side on its own,
   * so ranking, picking and moving all stay inside the slots handed in.
   */
  applyTo(exercise: RecordedWeightedExercise, within: number[] = allSlots(exercise)): RecordedWeightedExercise | undefined {
    // A load rule kept from before the load was turned off would climb a weight nothing displays.
    if (this.axis === 'load' && !exercise.tracksResistance) {
      return undefined;
    }
    const indices = this.indicesToMove(exercise, within);
    if (!indices.length) {
      return undefined;
    }
    return this.axis === 'load' ? this.moveLoad(exercise, indices) : this.moveReps(exercise, indices);
  }

  /** Undoes this rule's climb within `within`, putting the axis back to what the plan asks for. */
  resetOn(exercise: RecordedWeightedExercise, within: number[] = allSlots(exercise)): RecordedWeightedExercise {
    // Only reps have a planned value to return to; the plan never prescribes a load.
    if (this.axis !== 'reps') {
      return exercise;
    }
    return within.reduce(
      (ex, index) => ex.withSet(index, (s) => s.with({ target: exercise.blueprint.repsTargetForSet(index) })),
      exercise,
    );
  }
```

```ts
  private indicesToMove(exercise: RecordedWeightedExercise, within: number[]): number[] {
    if (this.scope.type === 'allSets') {
      return within;
    }
    // Ranked by the rule's own axis: a reps rule that sorted by load would pick a set at random.
    const matching =
      this.axis === 'load'
        ? lowestByWeight(exercise, within)
        : lowestByNumber(within, (index) => exercise.repsTargetForSet(index).max);
    return pickFrom(matching, this.scope.pick, within);
  }
```

Replace the module-level helpers `lowestByWeight`, `lowestByNumber` and `pickFrom`, and add `allSlots`:

```ts
function allSlots(exercise: RecordedWeightedExercise): number[] {
  return exercise.potentialSets.map((_, index) => index);
}

function lowestByWeight(exercise: RecordedWeightedExercise, within: number[]): number[] {
  const candidates = within.map((index) => ({ index, weight: exercise.getSet(index).weight }));
  const lowest = candidates.reduce<Weight | undefined>(
    (min, candidate) => (min === undefined || min.isGreaterThan(candidate.weight) ? candidate.weight : min),
    undefined,
  );
  if (!lowest) {
    return [];
  }
  return candidates.flatMap((candidate) => (candidate.weight.equals(lowest) ? [candidate.index] : []));
}

function lowestByNumber(within: number[], valueOf: (index: number) => number): number[] {
  const values = within.map(valueOf);
  const lowest = Math.min(...values);
  return within.filter((_, position) => values[position] === lowest);
}

/** `middle` measures from the centre of *all* the slots in play, not the centre of the matching ones. */
function pickFrom(matching: number[], pick: IncreaseStrategy, within: number[]): number[] {
  if (!matching.length) {
    return [];
  }
  return match(pick)
    .returnType<number[]>()
    .with('all', () => matching)
    .with('first', () => matching.slice(0, 1))
    .with('last', () => matching.slice(-1))
    .with('middle', () => {
      const centre = (within.length - 1) / 2;
      const distance = (index: number) => Math.abs(within.indexOf(index) - centre);
      // A tie keeps the earlier candidate.
      return [matching.reduce((closest, index) => (distance(index) < distance(closest) ? index : closest))];
    })
    .exhaustive();
}
```

Replace `applyProgression`:

```ts
export function applyProgression(
  progression: ProgressionRule[],
  exercise: RecordedWeightedExercise,
  within: number[] = allSlots(exercise),
): RecordedWeightedExercise {
  for (const [index, rule] of progression.entries()) {
    const moved = rule.applyTo(exercise, within);
    if (moved) {
      return progression
        .slice(0, index)
        .filter((exhausted) => exhausted.onCeiling === 'reset')
        .reduce((ex, exhausted) => exhausted.resetOn(ex, within), moved);
    }
  }
  return exercise;
}
```

`Weight` is not imported in this file today; add `import type { Weight } from '@/models/weight';` to the import block (type-only, so no runtime cycle).

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/models/blueprint-models/ src/services/session-service.spec.ts src/components/presentation/workout-editor`
Expected: PASS, including every existing progression test.

- [ ] **Step 5: Typecheck, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/models/blueprint-models/index.ts src/models/blueprint-models/index.spec.ts
git add src/models/blueprint-models/index.ts src/models/blueprint-models/index.spec.ts
git commit -m "feat(model): Run progression rules within one side of a split exercise" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 6: Carry-over, per-side progression at session start, and mid-session reconciliation

**Files:**
- Modify: `app/src/services/session-service.ts` (`createNewSession`)
- Modify: `app/src/models/session-models/session.ts` (`withEditedExercise`, new `reconcileSlots`)
- Test: `app/src/services/session-service.spec.ts`, `app/src/models/session-models/session.spec.ts`

**Interfaces:**
- Consumes: `RecordedWeightedExercise.empty`, `partitions`, `isSuccessWithin`, `sideOf`; `applyProgression(…, within)`; `WeightedExerciseBlueprint.slots()`, `plannedIndexOf`, `sideOf`, `repsTargetForSet`; `SetSlot`; `PotentialSet.of / with`.
- Produces: nothing new for later tasks.

- [ ] **Step 1: Write the failing tests**

Append to `app/src/services/session-service.spec.ts`, inside `describe('SessionService progressive overload', …)`:

```ts
  it('carries each side forward at its own weight', async () => {
    const blueprint = makeWeightedBlueprint({ sets: 2, unilateral: true, progression: [] });
    const lastWeek = makeRecordedExercise(blueprint, [10, 10, 10, 10])
      .withWeight(0, new Weight(30, 'kilograms'), 'thisSide')
      .withWeight(1, new Weight(27.5, 'kilograms'), 'thisSide');

    expect(await upcomingWeights(blueprint, lastWeek)).toEqual([30, 27.5, 30, 27.5]);
  });

  it('progresses a side that hit every target while the other holds', async () => {
    const blueprint = makeWeightedBlueprint({ sets: 2, unilateral: true });
    const lastWeek = makeRecordedExercise(blueprint, [10, 10, 10, 9], new Weight(60, 'kilograms'));

    expect(await upcomingWeights(blueprint, lastWeek)).toEqual([62.5, 60, 62.5, 60]);
  });

  it('keeps the side tags on the new session', async () => {
    const blueprint = makeWeightedBlueprint({ sets: 2, unilateral: true });
    const service = makeService(makeState());
    const [session] = await collect(
      service.getUpcomingSessions([new SessionBlueprint('Day', [blueprint], '')], {}),
      1,
    );
    const exercise = session!.recordedExercises[0] as RecordedWeightedExercise;
    expect(exercise.potentialSets.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right']);
  });

  it('maps slot to slot when the previous performance ran longer than the plan', async () => {
    const blueprint = makeWeightedBlueprint({ sets: 1, unilateral: true, progression: [] });
    // Four slots against a one-set plan: the extras still carry, and read the last planned target.
    const lastWeek = makeRecordedExercise(blueprint, [10, 10, 10, 10], new Weight(40, 'kilograms'));

    expect(await upcomingWeights(blueprint, lastWeek)).toEqual([40, 40, 40, 40]);
  });
```

Append to `app/src/models/session-models/session.spec.ts`, inside `describe('Session.withEditedExercise', …)` → `describe('same type: weighted → weighted', …)`:

```ts
    function splitSession(bp: WeightedExerciseBlueprint, exercise: RecordedWeightedExercise) {
      return new Session(
        uuid(),
        new SessionBlueprint('Test', [bp], ''),
        [exercise],
        LocalDate.of(2025, 4, 5),
        undefined,
        undefined,
      );
    }

    it('turning the split on keeps logged sets on the left and opens the right at the same weight', () => {
      const bp = makeWeightedBlueprint({ sets: 2 });
      const t = tick();
      const exercise = new RecordedWeightedExercise(
        bp,
        [filledPotentialSet(10, t, new Weight(60, 'kilograms')), emptyPotentialSet(50)],
        undefined,
      );
      const updated = splitSession(bp, exercise).withEditedExercise(0, bp.with({ unilateral: true }), false);
      const sets = (updated.recordedExercises[0] as RecordedWeightedExercise).potentialSets;

      expect(sets.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right']);
      expect(sets.map((s) => s.set?.repsCompleted)).toEqual([10, undefined, undefined, undefined]);
      expect(sets.map((s) => s.weight.value.toNumber())).toEqual([60, 60, 50, 50]);
    });

    it('turning the split off keeps the left side and drops the right', () => {
      const bp = makeWeightedBlueprint({ sets: 2, unilateral: true });
      const exercise = makeRecordedExercise(bp, [10, 8, undefined, undefined]);
      const updated = splitSession(bp, exercise).withEditedExercise(0, bp.with({ unilateral: false }), false);
      const sets = (updated.recordedExercises[0] as RecordedWeightedExercise).potentialSets;

      expect(sets).toHaveLength(2);
      expect(sets.map((s) => s.side)).toEqual([undefined, undefined]);
      expect(sets.map((s) => s.set?.repsCompleted)).toEqual([10, undefined]);
    });

    it('changing the set count of a split exercise keeps both sides of the surviving sets', () => {
      const bp = makeWeightedBlueprint({ sets: 2, unilateral: true });
      const exercise = makeRecordedExercise(bp, [10, 9, undefined, undefined], new Weight(40, 'kilograms'));
      const updated = splitSession(bp, exercise).withEditedExercise(0, bp.with({ sets: 3 }), false);
      const sets = (updated.recordedExercises[0] as RecordedWeightedExercise).potentialSets;

      expect(sets.map((s) => s.side)).toEqual(['left', 'right', 'left', 'right', 'left', 'right']);
      expect(sets.map((s) => s.set?.repsCompleted)).toEqual([10, 9, undefined, undefined, undefined, undefined]);
      expect(sets.every((s) => s.weight.value.toNumber() === 40)).toBe(true);
    });
```

(`session.spec.ts` already imports `filledPotentialSet`, `emptyPotentialSet`, `makeRecordedExercise`, `tick`, `Weight`, `uuid` and `LocalDate`; add `WeightedExerciseBlueprint` to its existing `@/models/blueprint-models` import.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/services/session-service.spec.ts src/models/session-models/session.spec.ts`
Expected: FAIL: the split progression test moves both sides; the edit tests produce the wrong shape.

- [ ] **Step 3: Implement the session-start change**

In `app/src/services/session-service.ts`, inside `createNewSession` → `getNextExercise`, replace everything from `const weightedLastExercise` to the end of the function with:

```ts
      const weightedLastExercise = lastExercise instanceof RecordedWeightedExercise ? lastExercise : undefined;
      const potentialSets: PotentialSet[] = match(weightedLastExercise)
        .returnType<PotentialSet[]>()
        .with(undefined, () => RecordedWeightedExercise.empty(e, $this.getDefaultWeightUnit()).potentialSets)
        // Where reps are what advances, the target carries forward alongside the weight so the
        // lineage keeps what a rule won for it. Where they are a fixed prescription it is re-seeded
        // from the plan, because the only thing that could have changed it is an edit to the plan -
        // and that edit already had its own say in the save-changes dialog.
        .otherwise((x) =>
          x.potentialSets.map((ps, index) =>
            PotentialSet.of({
              weight: ps.weight,
              target: e.repsAreProgressed ? ps.target : e.repsTargetForSet(index),
              side: ps.side ?? e.sideOf(index),
            }),
          ),
        );
      const newExercise = new RecordedWeightedExercise(e, potentialSets, undefined);
      if (!weightedLastExercise) {
        return newExercise;
      }
      // Each lineage earns its own move: on a split exercise a side that hit every target climbs
      // while the other holds.
      return weightedLastExercise.partitions.reduce(
        (ex, partition) =>
          weightedLastExercise.isSuccessWithin(partition) ? applyProgression(e.progression, ex, partition) : ex,
        newExercise,
      );
```

The replaced line was this file's only use of `Weight`, so change its import to `import { WeightUnit } from '@/models/weight';`.

- [ ] **Step 4: Implement the reconciliation**

In `app/src/models/session-models/session.ts`, add `SetSlot` to the blueprint-models import, replace the `potentialSets:` property in the weighted branch of `withEditedExercise` with:

```ts
            potentialSets: reconcileSlots(weightedExistingExercise, newBlueprint as WeightedExerciseBlueprint),
```

(delete the `.map(...)` block and the comment above it), and add this module-level function at the end of the file:

```ts
/**
 * The set list for an edited blueprint, keeping what was already logged. A slot claims the existing
 * set that performs the same planned set on the same side. Switching the split on, the left slot
 * claims the untagged set and the right slot starts empty at its weight; switching it off, the
 * untagged slot claims the left set and the right side's sets go, the same loss as cutting the set
 * count. A set you already logged was chasing the target it was chasing, so only unlogged slots take
 * the edited blueprint's targets, and only where the edit actually moved them.
 */
function reconcileSlots(existing: RecordedWeightedExercise, blueprint: WeightedExerciseBlueprint): PotentialSet[] {
  const existingSlots = existing.potentialSets.map((set, index) => ({
    set,
    index,
    plannedIndex: existing.blueprint.plannedIndexOf(index),
    side: set.side ?? existing.blueprint.sideOf(index),
  }));
  return blueprint.slots().map((slot: SetSlot, slotIndex) => {
    const sameSet = existingSlots.filter((e) => e.plannedIndex === slot.plannedIndex);
    const claimed =
      sameSet.find((e) => e.side === slot.side) ??
      sameSet.find((e) => e.side === undefined && slot.side === 'left') ??
      sameSet.find((e) => e.side === 'left' && slot.side === undefined);
    const planned = blueprint.repsTargetForSet(slotIndex);
    if (!claimed) {
      // The new side of a set that was just split starts at its partner's weight; an added set at
      // the heaviest weight in play.
      const weight = sameSet[0]?.set.weight ?? existing.maxWeight;
      return PotentialSet.of({ weight, target: planned, side: slot.side });
    }
    const plannedBefore = existing.blueprint.repsTargetForSet(claimed.index);
    const kept = claimed.set.set || repsTargetsEqual(planned, plannedBefore) ? claimed.set : claimed.set.with({ target: planned });
    return kept.with({ side: slot.side });
  });
}
```

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/services src/models/session-models`
Expected: PASS, including the existing `withEditedExercise` and carry-over tests.

- [ ] **Step 6: Typecheck, lint, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/services/session-service.ts src/services/session-service.spec.ts src/models/session-models/session.ts src/models/session-models/session.spec.ts
./node_modules/.bin/oxlint src/services/session-service.ts src/models/session-models/session.ts
git add src/services/session-service.ts src/services/session-service.spec.ts src/models/session-models/session.ts src/models/session-models/session.spec.ts
git commit -m "feat(model): Carry over, progress and reconcile a split exercise per side" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 7: Plan diff, AI fill, plan file, i18n, schemas and plan docs

**Files:**
- Modify: `app/src/models/blueprint-diff.ts`
- Modify: `app/src/models/ai-models.ts` (`fillWeightedExercise`)
- Modify: `app/src/models/plan-file.spec.ts` (fixture)
- Modify: `app/src/i18n/en.json`
- Modify: `plugins/liftlog-plan-builder/skills/create-liftlog-plan/reference/format.md`, `docs/PlanFileFormat.md`
- Regenerate: `docs/schemas/**`, `app/src/models/generated/program-blueprint.schema.json`, `plugins/liftlog-plan-builder/skills/create-liftlog-plan/reference/ProgramBlueprint.json`, `plugins/liftlog-plan-builder/skills/create-liftlog-plan/scripts/validate-plan.mjs`
- Test: `app/src/models/blueprint-diff.spec.ts`, `app/src/models/ai-models.spec.ts`

**Interfaces:**
- Produces: change kind `'exerciseUnilateral'` with label key `plan.diff.sides.label`; all i18n keys from Global Constraints.

- [ ] **Step 1: Write the failing tests**

In `app/src/models/blueprint-diff.spec.ts`, after the `trackPower-only change` test:

```ts
  it('detects, labels, and applies a unilateral-only change', () => {
    const oldExercise = createWeightedExercise('Lat pulldown');
    const newExercise = oldExercise.with({ unilateral: true });
    const original = new SessionBlueprint('Pull Day', [oldExercise], '');
    const modified = new SessionBlueprint('Pull Day', [newExercise], '');

    const diff = diffSessionBlueprints(original, modified);

    expect(diff.hasChanges).toBe(true);
    const changes = diff.modifiedExercises[0]!.changes;
    expect(changes).toHaveLength(1);
    expect(changes[0]).toEqual(
      expect.objectContaining({ kind: 'exerciseUnilateral', oldValue: false, newValue: true }),
    );
    expect(getChangeLabelKey(changes[0]!)).toEqual({ key: 'plan.diff.sides.label' });

    const result = applySessionBlueprintDiff(original, diff);
    expect((result.exercises[0] as WeightedExerciseBlueprint).unilateral).toBe(true);
  });
```

In `app/src/models/ai-models.spec.ts`, after the `preserves trackPower` test:

```ts
    it('preserves unilateral when streamed in, and defaults to false when absent', () => {
      const split = firstExercise({
        version: 3,
        name: 'PPL',
        blueprint: {
          sessions: [
            {
              exercises: [
                {
                  type: 'WeightedExerciseBlueprint',
                  name: 'Single-arm row',
                  unilateral: true,
                } as DeepPartial<WeightedExerciseBlueprintJSON>,
              ],
            },
          ],
        },
      }) as WeightedExerciseBlueprint;
      expect(split.unilateral).toBe(true);

      const both = firstExercise({
        version: 3,
        name: 'PPL',
        blueprint: { sessions: [{ exercises: [{ name: 'Bench' }] }] },
      }) as WeightedExerciseBlueprint;
      expect(both.unilateral).toBe(false);
    });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/models/blueprint-diff.spec.ts src/models/ai-models.spec.ts`
Expected: FAIL (no change detected; `fillWeightedExercise` drops the field).

- [ ] **Step 3: Implement**

`app/src/models/blueprint-diff.ts`, four edits mirroring `exerciseTrackPower`:

After the `ExerciseTrackPowerChange` interface:
```ts
interface ExerciseUnilateralChange extends BaseChange {
  kind: 'exerciseUnilateral';
  type: 'modified';
  exerciseName: string;
  exerciseIndex: number;
  oldValue: boolean;
  newValue: boolean;
}
```
In the `ExerciseFieldChange` union, after `| ExerciseTrackPowerChange`: `| ExerciseUnilateralChange`.

In the detection function, after the `trackPower` block:
```ts
  if (oldEx.unilateral !== newEx.unilateral) {
    changes.push({
      id: generateChangeId(),
      kind: 'exerciseUnilateral',
      type: 'modified',
      exerciseName,
      exerciseIndex,
      oldValue: oldEx.unilateral,
      newValue: newEx.unilateral,
    });
  }
```
In the apply `match`, after the `exerciseTrackPower` arm:
```ts
        .with({ kind: 'exerciseUnilateral' }, (c) =>
          exercise instanceof WeightedExerciseBlueprint ? exercise.with({ unilateral: c.newValue }) : exercise,
        )
```
In the description `match`, after the `exerciseTrackPower` arm:
```ts
    .with({ kind: 'exerciseUnilateral' }, (c) =>
      t(c.newValue ? 'plan.diff.generic_enabled.body' : 'plan.diff.generic_disabled.body'),
    )
```
In the label `match`, after the `exerciseTrackPower` arm:
```ts
    .with({ kind: 'exerciseUnilateral' }, () => ({
      key: 'plan.diff.sides.label',
    }))
```

`app/src/models/ai-models.ts`, in `fillWeightedExercise`, after the `trackPower` line:
```ts
    unilateral: partial.unilateral ?? emptyWeightedExercise.unilateral,
```

`app/src/models/plan-file.spec.ts`: after `trackPower: false,` in the fixture add `unilateral: false,`.

`app/src/i18n/en.json`, insert (keeping the file valid JSON):
- after `"exercise.all_sets.label": "All sets",`: nothing.
- after `"exercise.short_bodyweight.label": "BW",`:
  ```json
  "exercise.side.left.label": "Left",
  "exercise.side.left.short": "L",
  "exercise.side.right.label": "Right",
  "exercise.side.right.short": "R",
  ```
- after `"exercise.this_set.label": "This set",`: `"exercise.this_side.label": "This side",`
- after `"exercise.track_power.label": "Track Power",`:
  ```json
  "exercise.unilateral.body": "Every set is logged twice, left and right, each with its own reps and weight.",
  "exercise.unilateral.label": "Log each side separately",
  ```
- after `"plan.diff.track_power.label": "Power",`: `"plan.diff.sides.label": "Left / right sides",`

`plugins/liftlog-plan-builder/skills/create-liftlog-plan/reference/format.md`: add a row to the weighted-exercise field table after `resistance`:
```
| `unilateral`       | boolean | Optional, default `false`. Performed one side at a time: each planned set is logged twice, left and right. See below. |
```
and a section after "### Resistance":
```markdown
### Sides

`unilateral: true` marks an exercise that is performed one side at a time - single-arm rows, split
squats, single-leg press. `plannedSets` still describes one side: three entries means three sets per
arm. The app logs each set twice, left then right, each with its own reps and weight, and progresses
each side on its own. Leave it out (or `false`) for anything done with both sides at once.
```

`docs/PlanFileFormat.md`, in the "Weighted exercises" paragraph, add after the `resistance` sentence:
```markdown
`unilateral` (optional, default `false`) marks an exercise performed one side at a time; `plannedSets` then describes one side, and the app logs every set once per side.
```

- [ ] **Step 4: Regenerate the schemas and validator**

Run (from `app/`):
```bash
npm run json-schema
./node_modules/.bin/oxfmt --write src/models/generated
git status --short
```
Expected: changes in `docs/schemas/ai-plan/AiPlan.json`, `docs/schemas/program-blueprint/ProgramBlueprint.json`, `docs/schemas/workout-worker/PotentialSet.json`, `docs/schemas/workout-worker/WeightedExerciseBlueprint.json`, `app/src/models/generated/program-blueprint.schema.json`, and the plugin's `ProgramBlueprint.json` and `validate-plan.mjs`. Confirm with `git diff -- docs/schemas | grep '^[+-]' | grep -v '^[+-][+-]'` that the only added content is the `unilateral` and `side` properties.

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/models`
Expected: PASS.

- [ ] **Step 6: Validate the example plans and commit**

```bash
for f in ../plugins/liftlog-plan-builder/skills/create-liftlog-plan/examples/*.liftlogplan; do node ../plugins/liftlog-plan-builder/skills/create-liftlog-plan/scripts/validate-plan.mjs "$f"; done
./node_modules/.bin/oxfmt --write src/models/blueprint-diff.ts src/models/blueprint-diff.spec.ts src/models/ai-models.ts src/models/ai-models.spec.ts src/models/plan-file.spec.ts src/i18n/en.json
git add -A src/models src/i18n/en.json ../docs/schemas ../docs/PlanFileFormat.md ../plugins/liftlog-plan-builder
git commit -m "feat(plan): Carry the unilateral flag through plan diffs, AI plans and schemas" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 8: Per-side stats series

**Files:**
- Modify: `app/src/store/stats/index.ts`
- Modify: `app/src/store/stats/calculate-stats.ts`
- Test: `app/src/store/stats/calculate-stats.spec.ts`

**Interfaces:**
- Consumes: `PotentialSet.side`, `Sides`.
- Produces (in `@/store/stats`): `export interface OptionalTimeTrackedStatistic<T>`; `export interface SidedStatisticOverTime<T> { left: OptionalStatisticOverTime<T>; right: OptionalStatisticOverTime<T> }`; `export interface BySideStatistics { load: SidedStatisticOverTime<Weight>; reps: SidedStatisticOverTime<number>; max1RM: SidedStatisticOverTime<Weight> }`; `WeightedExerciseStatistics.bySide: BySideStatistics | undefined`. Each `OptionalStatisticOverTime.title` is `'left'` or `'right'`.

- [ ] **Step 1: Write the failing tests**

Append to `app/src/store/stats/calculate-stats.spec.ts` (inside the top-level `describe`, after the power tests). Add `Side` to the blueprint-models import and `PotentialSet` is not needed:

```ts
  describe('per-side statistics', () => {
    const range: LocalDateRange = { from: LocalDate.of(2025, 4, 1), to: LocalDate.of(2025, 4, 30) };

    /** One split exercise, `left`/`right` as kg per planned set; `undefined` leaves that slot unlogged. */
    function makeSplitSession(date: LocalDate, left: (number | undefined)[], right: (number | undefined)[]): Session {
      const blueprint = makeBlueprint('Single-arm row', left.length, 10).with({ unilateral: true });
      const baseTime = makeOffset(date);
      const potentialSets = blueprint.slots().map((slot, index) => {
        const kg = (slot.side === 'left' ? left : right)[slot.plannedIndex];
        const target = blueprint.repsTargetForSet(index);
        return kg === undefined
          ? emptyPotentialSet(0, target, slot.side)
          : filledPotentialSet(10, baseTime.plusSeconds(index * 60), new Weight(kg, 'kilograms'), target, undefined, slot.side);
      });
      const exercise = new RecordedWeightedExercise(blueprint, potentialSets, undefined);
      return new Session('split', makeSessionBlueprint('Pull', [blueprint]), [exercise], date, undefined, undefined);
    }

    const makeSessionStats = (sessions: Session[]) => calculateStats(sessions, 'kilograms', range).weightedExerciseStats;
    const bySideOf = (sessions: Session[]) => makeSessionStats(sessions).find((x) => x.exerciseName === 'Single-arm row')!;

    it('draws one line per side, sharing x-axis points', () => {
      const stats = bySideOf([
        makeSplitSession(LocalDate.of(2025, 4, 7), [30, 30], [27.5, 27.5]),
        makeSplitSession(LocalDate.of(2025, 4, 14), [32.5, 32.5], [27.5, 30]),
      ]);
      const { load, max1RM } = stats.bySide!;
      expect(load.left.title).toBe('left');
      expect(load.left.statistics.map((x) => x.value?.value.toNumber())).toEqual([30, 32.5]);
      expect(load.right.statistics.map((x) => x.value?.value.toNumber())).toEqual([27.5, 30]);
      expect(load.right.maxValue.value.toNumber()).toBe(30);
      expect(max1RM.left.statistics.map((x) => x.dateTime)).toEqual(load.left.statistics.map((x) => x.dateTime));
      // The flat series still reports the best of both sides.
      expect(stats.maxLiftedPerSessionStatistics.statistics.map((x) => x.value.value.toNumber())).toEqual([30, 32.5]);
    });

    it('leaves a point undefined for a side that logged nothing that session', () => {
      const stats = bySideOf([makeSplitSession(LocalDate.of(2025, 4, 7), [30], [undefined])]);
      expect(stats.bySide!.load.left.statistics.map((x) => x.value?.value.toNumber())).toEqual([30]);
      expect(stats.bySide!.load.right.statistics.map((x) => x.value)).toEqual([undefined]);
    });

    it('has no per-side block for a bilateral history, and skips bilateral sessions in a mixed one', () => {
      expect(makeSessionStats([makeSession(LocalDate.of(2025, 4, 7), 'Squat', 100)]).find((x) => x.exerciseName === 'Squat')!.bySide).toBeUndefined();

      const mixed = calculateStats(
        [
          makeSession(LocalDate.of(2025, 4, 7), 'Single-arm row', 50),
          makeSplitSession(LocalDate.of(2025, 4, 14), [30], [27.5]),
        ],
        'kilograms',
        range,
      ).weightedExerciseStats.find((x) => x.exerciseName === 'Single-arm row')!;
      expect(mixed.maxLiftedPerSessionStatistics.statistics).toHaveLength(2);
      expect(mixed.bySide!.load.left.statistics).toHaveLength(1);
    });
  });
```

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/store/stats/calculate-stats.spec.ts`
Expected: FAIL, `bySide` undefined.

- [ ] **Step 3: Implement the store types**

In `app/src/store/stats/index.ts`, export `OptionalTimeTrackedStatistic` (add `export` to the interface) and add after `OptionalStatisticOverTime`:

```ts
/** One line per side over the same sessions; a session where a side logged nothing leaves its point undefined. */
export interface SidedStatisticOverTime<T> {
  left: OptionalStatisticOverTime<T>;
  right: OptionalStatisticOverTime<T>;
}

/** The best set per session on each axis, per side; the chart picks the axis matching `primary`. */
export interface BySideStatistics {
  load: SidedStatisticOverTime<Weight>;
  reps: SidedStatisticOverTime<number>;
  max1RM: SidedStatisticOverTime<Weight>;
}
```

and to `WeightedExerciseStatistics`, after `maxPowerPerSessionStatistics`:

```ts
  /** Per-side series; present once any session in range logged a side, absent for a bilateral history. */
  bySide: BySideStatistics | undefined;
```

- [ ] **Step 4: Implement the calculation**

In `app/src/store/stats/calculate-stats.ts`:

Add to the imports: `Side, Sides` from `@/models/blueprint-models` (extend the existing import), and `BySideStatistics, OptionalTimeTrackedStatistic, SidedStatisticOverTime` from `@/store/stats`.

In `ExerciseStatAcc` add:
```ts
    sideStatistics: Record<Side, SideAcc>;
```
with, above the interface:
```ts
  interface SideAcc {
    load: OptionalTimeTrackedStatistic<Weight>[];
    reps: OptionalTimeTrackedStatistic<number>[];
    max1RM: OptionalTimeTrackedStatistic<Weight>[];
  }
  const emptySideAcc = (): SideAcc => ({ load: [], reps: [], max1RM: [] });
```
In the `exerciseStatsMap.set(key, { … })` literal add `sideStatistics: { left: emptySideAcc(), right: emptySideAcc() },`.

After the `maxPower` push at the end of the per-session loop body, add:
```ts
      // A split session gives both sides a point, so the two lines share their x axis; a bilateral
      // session of the same movement stays out of the per-side series altogether.
      const logged = ex.potentialSets.filter((ps) => ps.set);
      if (logged.some((ps) => ps.side)) {
        for (const side of Sides) {
          const sets = logged.filter((ps) => ps.side === side);
          const at = lastSet.set!.completionDateTime;
          const best = <T>(values: T[], pick: (a: T, b: T) => boolean) =>
            values.reduce<T | undefined>((a, b) => (a === undefined || pick(b, a) ? b : a), undefined);
          const acc = exerciseStats.sideStatistics[side];
          acc.load.push({ dateTime: at, value: best(sets.map((ps) => ex.effectiveWeight(ps, session.bodyweight)), (a, b) => a.isGreaterThan(b)) });
          acc.reps.push({ dateTime: at, value: best(sets.map((ps) => ps.set!.repsCompleted), (a, b) => a > b) });
          acc.max1RM.push({
            dateTime: at,
            value: best(
              sets.filter((ps) => ps.set!.repsCompleted).map((ps) => calculateOneRepMax(ps, ex.effectiveWeight(ps, session.bodyweight))),
              (a, b) => a.isGreaterThan(b),
            ),
          });
        }
      }
```

In the output `.map((ex) => { … })`, add after `maxPowerPerSessionStatistics: …,`:
```ts
        bySide: ex.sideStatistics.left.load.length ? toBySide(ex.sideStatistics) : undefined,
```

Add module-level helpers next to `toStatisticOverTime`:
```ts
function toBySide(sides: Record<Side, { load: OptionalTimeTrackedStatistic<Weight>[]; reps: OptionalTimeTrackedStatistic<number>[]; max1RM: OptionalTimeTrackedStatistic<Weight>[] }>): BySideStatistics {
  const sided = <T>(pick: (side: Side) => OptionalTimeTrackedStatistic<T>[], ops: QuantityOps<T>): SidedStatisticOverTime<T> => ({
    left: toOptionalStatisticOverTime('left', pick('left'), ops),
    right: toOptionalStatisticOverTime('right', pick('right'), ops),
  });
  return {
    load: sided((side) => sides[side].load, loadOps),
    reps: sided((side) => sides[side].reps, repsOps),
    max1RM: sided((side) => sides[side].max1RM, loadOps),
  };
}

/** As {@link toStatisticOverTime}, for a series with holes: the extremes come from the points that exist. */
function toOptionalStatisticOverTime<T>(
  title: string,
  unsortedStats: OptionalTimeTrackedStatistic<T>[],
  ops: QuantityOps<T>,
): OptionalStatisticOverTime<T> {
  const statistics = Enumerable.from(unsortedStats)
    .orderBy((x) => x.dateTime.toString())
    .toArray();
  let max = ops.zero;
  let min = ops.zero;
  for (const stat of statistics) {
    if (stat.value === undefined) continue;
    if (ops.isGreaterThan(stat.value, max) || ops.equals(max, ops.zero)) max = stat.value;
    if (ops.isGreaterThan(min, stat.value) || ops.equals(min, ops.zero)) min = stat.value;
  }
  return { title, statistics, maxValue: max, minValue: min };
}
```
(The empty-sessions early return in `calculateStats` builds no exercise stats, so it needs no change.)

- [ ] **Step 5: Run the tests to verify they pass**

Run: `npx vitest run src/store/stats`
Expected: PASS.

- [ ] **Step 6: Typecheck, lint, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/store/stats/index.ts src/store/stats/calculate-stats.ts src/store/stats/calculate-stats.spec.ts
./node_modules/.bin/oxlint src/store/stats/index.ts src/store/stats/calculate-stats.ts
git add src/store/stats
git commit -m "feat(stats): Add per-side series for split exercises" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 9: Per-side summary text

**Files:**
- Modify: `app/src/components/presentation/summary/format-exercise-summary.ts`
- Modify: `app/src/components/presentation/summary/exercise-summary-line.tsx`
- Test: `app/src/components/presentation/summary/format-exercise-summary.spec.ts`

**Interfaces:**
- Consumes: `PotentialSet.side`, `RecordedWeightedExercise.sideOf`, `Sides`, `Side`.
- Produces: `formatExerciseSummary(exercise, { isFilled, showWeight, bodyweightLabel, sideLabels: { left: string; right: string } })`.

- [ ] **Step 1: Write the failing tests**

In `app/src/components/presentation/summary/format-exercise-summary.spec.ts`, change the `filled` constant and the `exerciseOf` helper:

```ts
const sideLabels = { left: 'L', right: 'R' };
const filled = { isFilled: true, showWeight: true, bodyweightLabel: 'BW', sideLabels };
const planned = { isFilled: false, showWeight: true, bodyweightLabel: 'BW', sideLabels };
```

In `exerciseOf`, add `side: blueprint.sideOf(index),` to the `PotentialSet.of({ … })` call. Update every other `{ isFilled: …, showWeight: …, bodyweightLabel: … }` literal in the file to include `sideLabels` (search for `bodyweightLabel:`).

Append inside `describe('formatExerciseSummary', …)`:

```ts
  it('groups a split exercise per side', () => {
    const exercise = exerciseOf(
      [
        { reps: 12, weight: 30 },
        { reps: 12, weight: 27.5 },
        { reps: 12, weight: 30 },
        { reps: 12, weight: 27.5 },
        { reps: 12, weight: 30 },
        { reps: 12, weight: 27.5 },
      ],
      makeWeightedBlueprint({ sets: 3, unilateral: true, repsConfig: { type: 'fixed', reps: 12 } }),
    );

    expect(formatExerciseSummary(exercise, filled)).toBe('L 3 × 12 @ 30kg · R 3 × 12 @ 27.5kg');
  });

  it('leaves out a side that logged nothing', () => {
    const exercise = exerciseOf(
      [
        { reps: 12, weight: 30 },
        { reps: undefined, weight: 27.5 },
        { reps: 12, weight: 30 },
        { reps: undefined, weight: 27.5 },
      ],
      makeWeightedBlueprint({ sets: 2, unilateral: true, repsConfig: { type: 'fixed', reps: 12 } }),
    );

    expect(formatExerciseSummary(exercise, filled)).toBe('L 2 × 12 @ 30kg');
  });

  it('marks a planned split exercise once and spans both sides’ weights', () => {
    const exercise = exerciseOf(
      [
        { reps: undefined, weight: 30 },
        { reps: undefined, weight: 27.5 },
        { reps: undefined, weight: 30 },
        { reps: undefined, weight: 27.5 },
        { reps: undefined, weight: 30 },
        { reps: undefined, weight: 27.5 },
      ],
      makeWeightedBlueprint({ sets: 3, unilateral: true, repsConfig: { type: 'fixed', reps: 12 } }),
    );

    expect(formatExerciseSummary(exercise, planned)).toBe('L/R 3 × 12 @ 27.5kg–30kg');
  });

  it('says nothing about weight on a reps-only split exercise', () => {
    const exercise = exerciseOf(
      [
        { reps: 15, weight: 0 },
        { reps: 14, weight: 0 },
      ],
      makeWeightedBlueprint({ sets: 1, unilateral: true, resistance: 'none', repsConfig: { type: 'fixed', reps: 15 } }),
    );

    expect(formatExerciseSummary(exercise, filled)).toBe('L 15 · R 14');
  });
```

(The existing planned-range test in this file expects `@ 15kg–20kg`, so the unit appears on both ends.)

- [ ] **Step 2: Run the tests to verify they fail**

Run: `npx vitest run src/components/presentation/summary`
Expected: FAIL: `6 × 12 @ …` and a typecheck complaint about `sideLabels`.

- [ ] **Step 3: Implement**

In `format-exercise-summary.ts`, extend the blueprint-models import with `Side, Sides`, and replace the weighted branch of `formatExerciseSummary`:

```ts
export function formatExerciseSummary(
  exercise: RecordedExercise,
  options: { isFilled: boolean; showWeight: boolean; bodyweightLabel: string; sideLabels: Record<Side, string> },
): string {
  if (exercise instanceof RecordedWeightedExercise) {
    const usesBodyweight = exercise.blueprint.resistance === 'bodyweight';
    // An exercise with no load has nothing to say about one.
    const showWeight = options.showWeight && exercise.tracksResistance;
    const label = options.bodyweightLabel;
    const split = exercise.potentialSets.some((set) => set.side !== undefined);
    const summary = options.isFilled
      ? split
        ? Sides.map((side) => ({ side, runs: filledRuns(exercise, showWeight, usesBodyweight, label, side) }))
            .filter(({ runs }) => runs.length)
            .map(({ side, runs }) => `${options.sideLabels[side]} ${formatRuns(runs)}`)
            .join(' · ')
        : formatRuns(filledRuns(exercise, showWeight, usesBodyweight, label))
      : formatPlanned(
          exercise,
          showWeight,
          usesBodyweight,
          label,
          split ? `${options.sideLabels.left}/${options.sideLabels.right}` : undefined,
        );
    // Watts are a per-set peak, so one line carries the best of them rather than one per run.
    const maxPower = options.isFilled ? exercise.maxPower : undefined;
    return maxPower === undefined ? summary : `${summary} · ${maxPower} W`;
  }
```

`filledRuns` gains a trailing `side?: Side` parameter and filters `.filter((potentialSet) => potentialSet.set && (side === undefined || potentialSet.side === side))`.

`formatPlanned` gains a trailing `sideMarker?: string` parameter. Replace its first four statements (`sets`, `targets`, `uniform`, `shape`); the weight-range code below them keeps using `sets`, so it spans both sides:

```ts
  const sets = exercise.potentialSets;
  // One entry per planned set: a split exercise's shape is one side's, its weights span both.
  const shapeIndices = sets.flatMap((_, index) => (sideMarker && exercise.sideOf(index) === 'right' ? [] : [index]));
  const targets = shapeIndices.map((index) => exercise.repsTargetForSet(index));
  const uniform = uniformTarget(targets.map((reps) => ({ reps })));
  const shape = `${sideMarker ? `${sideMarker} ` : ''}${
    uniform === undefined ? targets.map(formatRepsTarget).join('/') : `${shapeIndices.length} × ${formatRepsTarget(uniform)}`
  }`;
```

Update the doc comment above `formatPlanned` with one sentence: "A split exercise is marked once, `L/R`, and its shape counts one side."

In `exercise-summary-line.tsx`, add to the options object:

```ts
          sideLabels: { left: t('exercise.side.left.short'), right: t('exercise.side.right.short') },
```

- [ ] **Step 4: Run the tests to verify they pass**

Run: `npx vitest run src/components/presentation/summary`
Expected: PASS.

- [ ] **Step 5: Typecheck, lint, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/components/presentation/summary/format-exercise-summary.ts src/components/presentation/summary/format-exercise-summary.spec.ts src/components/presentation/summary/exercise-summary-line.tsx
./node_modules/.bin/oxlint src/components/presentation/summary
./node_modules/.bin/eslint src/components/presentation/summary
git add src/components/presentation/summary
git commit -m "feat(summary): Read a split exercise per side" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 10: CSV `Side` column and the progression doc

**Files:**
- Modify: `app/src/store/settings/export-plaintext-effects.ts`
- Modify: `app/src/store/settings/__snapshots__/export-plaintext-effects.spec.ts.snap` (regenerated)
- Modify: `docs/Progression.md`
- Test: `app/src/store/settings/export-plaintext-effects.spec.ts`

- [ ] **Step 1: Write the failing test**

In `export-plaintext-effects.spec.ts`, inside the CSV `describe`, add:

```ts
    it('labels each side of a split exercise and leaves the column empty otherwise', async () => {
      const bp = makeWeightedBlueprint({ name: 'Single-arm row', sets: 1, unilateral: true });
      const split = makeRecordedExercise(bp, [10, 9], new Weight(30, 'kilograms'), (i) => t.plusSeconds(i * 60));
      const rows = await exportCsvRows([makeSession([makeWeightedExercise('Bench Press', 1), split])]);

      expect(rows[0]).toContain('SessionId,Timestamp,Exercise,Weight,WeightUnit,Reps,TargetReps,Side,Notes');
      expect(rows.find((r) => r.includes('Bench Press'))).toMatch(/,10,10,,$/);
      expect(rows.find((r) => r.includes(',30,kg,10,'))).toMatch(/,left,$/);
      expect(rows.find((r) => r.includes(',30,kg,9,'))).toMatch(/,right,$/);
    });
```

with this helper added next to `makeFileExportService`:

```ts
async function exportCsvRows(sessions: Session[]): Promise<string[]> {
  const fileExportService = makeFileExportService();
  const testBed = createAddEffectTestBed({
    services: { progressRepository: makeProgressRepository(sessions), fileExportService },
  });
  addExportPlaintextEffects(testBed.addEffect);
  await testBed.dispatchHandled(exportPlainText({ format: 'CSV' }));
  const [, bytes] = fileExportService.exportBytes.mock.calls[0]!;
  return new TextDecoder().decode(bytes).trim().split('\n');
}
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npx vitest run src/store/settings/export-plaintext-effects.spec.ts`
Expected: FAIL on the header.

- [ ] **Step 3: Implement**

In `export-plaintext-effects.ts`, in `ExportedSetCsvRow`'s constructor add `public Side: string,` between `TargetReps` and `Notes`, and in `fromModel` pass `set.side ?? '',` between the target reps and the notes.

- [ ] **Step 4: Update the snapshot and run the tests**

Run: `npx vitest run src/store/settings/export-plaintext-effects.spec.ts -u` then `git diff src/store/settings/__snapshots__`
Expected: PASS; the snapshot's header gains `Side` and every existing row gains one empty field before `Notes`. Nothing else changes.

- [ ] **Step 5: Document sides in the progression doc**

Append to `docs/Progression.md`, before the final `---` pointer block:

```markdown
## Left and right sides

An exercise set to **Log each side separately** records every set twice, left then right, each with
its own weight and reps. Each side is its own lineage: its weight carries over on its own, and the
progressive overload rules judge and move each side by itself, so a side that hit every target climbs
while the other holds. "First", "middle" and "last" pick within a side. Turning the setting on or off
changes the shape of the exercise and starts over from the plan, the same as changing the number of
sets.
```

- [ ] **Step 6: Lint, format, commit**

```bash
./node_modules/.bin/oxfmt --write src/store/settings/export-plaintext-effects.ts src/store/settings/export-plaintext-effects.spec.ts
./node_modules/.bin/oxlint src/store/settings/export-plaintext-effects.ts
git add src/store/settings ../docs/Progression.md
git commit -m "feat(export): Write each set's side to the CSV export" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 11: Rows and badges in the workout, history and progression example

**Files:**
- Create: `app/src/components/presentation/workout/weighted/sided-set-rows.tsx`
- Modify: `app/src/components/presentation/workout/weighted/potential-set-display.tsx`
- Modify: `app/src/components/presentation/workout/weighted/weighted-exercise.tsx`
- Modify: `app/src/components/presentation/workout/exercise-history-list.tsx` (`WeightedSets`)
- Modify: `app/src/components/presentation/workout-editor/progressive-overload.tsx` (the example dialog)

**Interfaces:**
- Consumes: `RecordedWeightedExercise.indicesOn`, `getSet`, `sideOf`, `blueprint.unilateral`; `PotentialSet.side`.
- Produces: `SidedSetRows({ exercise, renderSet: (index: number) => ReactNode, gap?, justifyContent? })`.

No unit tests: the repository has no component specs; this task is verified on the emulator in Task 16.

- [ ] **Step 1: Create `SidedSetRows`**

```tsx
import { Side, Sides } from '@/models/blueprint-models';
import { RecordedWeightedExercise } from '@/models/session-models';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useTranslate } from '@tolgee/react';
import { ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';

interface SidedSetRowsProps {
  exercise: RecordedWeightedExercise;
  /** Renders the tile for one slot; the rows decide where it goes. Give it a `key`. */
  renderSet: (index: number) => ReactNode;
  gap?: number;
  justifyContent?: 'flex-start' | 'center';
}

/**
 * The tile grid for an exercise: one wrapping row, or one labelled row per side for a split exercise
 * so the left arm reads as the left arm rather than as every other tile.
 */
export function SidedSetRows({ exercise, renderSet, gap = spacing[2], justifyContent = 'flex-start' }: SidedSetRowsProps) {
  const { t } = useTranslate();
  const { colors } = useAppTheme();
  const rowStyle = { flexDirection: 'row', flexWrap: 'wrap', gap, justifyContent } as const;
  if (!exercise.blueprint.unilateral) {
    return <View style={rowStyle}>{exercise.potentialSets.map((_, index) => renderSet(index))}</View>;
  }
  const label = (side: Side) => t(side === 'left' ? 'exercise.side.left.short' : 'exercise.side.right.short');
  return (
    <View style={{ gap }}>
      {Sides.map((side) => (
        <View key={side} testID={`set-row-${side}`} style={{ flexDirection: 'row', alignItems: 'center', gap }}>
          <Text variant="labelLarge" style={{ color: colors.onSurfaceVariant, width: spacing[4] }}>
            {label(side)}
          </Text>
          <View style={{ ...rowStyle, flex: 1 }}>{exercise.indicesOn(side).map((index) => renderSet(index))}</View>
        </View>
      ))}
    </View>
  );
}
```

- [ ] **Step 2: Badge the tile**

In `potential-set-display.tsx`, add `import { useTranslate } from '@tolgee/react';`, call `const { t } = useTranslate();` at the top of `PotentialSetDisplay`, and inside the reps `Pressable`, before the centred `<View style={{ alignItems: 'center' }}>`, add:

```tsx
          {props.set.side && (
            <Text
              testID="repcount-side"
              style={{
                position: 'absolute',
                top: spacing[0.5],
                left: spacing[1],
                fontWeight: 'bold',
                color: (isFilled ? colors.onPrimary : colors.onSecondaryContainer) + '99',
                ...font['text-xs'],
              }}
            >
              {t(props.set.side === 'left' ? 'exercise.side.left.short' : 'exercise.side.right.short')}
            </Text>
          )}
```

- [ ] **Step 3: Group the live rows**

In `weighted-exercise.tsx`, import `SidedSetRows` and replace the `<View style={{ flexDirection: 'row', … }}>{recordedExercise.potentialSets.map((set, index) => ( <PotentialSetCounter … /> ))}</View>` block with:

```tsx
      <SidedSetRows
        exercise={recordedExercise}
        renderSet={(index) => {
          const set = recordedExercise.getSet(index);
          return (
            <PotentialSetCounter
              isReadonly={props.isReadonly}
              key={index}
              repsTarget={recordedExercise.repsTargetForSet(index)}
              trackPower={trackPower}
              side={recordedExercise.sideOf(index)}
              onTap={() => {
                const previousSet = set.set;
                const newSet = recordedExercise.withCycledRepCount(index, timeProvider()).getSet(index).set;
                updateExercise((ex) => ex.withCycledRepCount(index, timeProvider()));
                // We only want to reset the timer when switching between unfilled and filled
                // Otherwise, keep the same time
                if (!previousSet || !newSet) {
                  resetSetTimer();
                }
                if (trackPower && !previousSet && newSet) {
                  setPowerDialogIndex(index);
                }
              }}
              previousRepCount={
                props.previousRecordedExercises
                  .filter((x) => x.progressionKey() === props.recordedExercise.progressionKey())
                  .at(0)?.potentialSets[index]?.set?.repsCompleted
              }
              onUpdateReps={(reps, power) => {
                updateExercise((ex) => {
                  let next = ex.withRepCount(index, reps, timeProvider());
                  if (trackPower) {
                    next = next.withPower(index, reps === undefined ? undefined : power);
                  }
                  return next;
                });
                resetSetTimer();
              }}
              onUpdateWeight={(w, applyTo) => updateExercise((ex) => ex.withWeight(index, w, applyTo))}
              set={set}
              toStartNext={props.toStartNext && setToStartNext === index && !props.isReadonly}
              resistance={recordedExercise.blueprint.resistance}
              weightIncrement={recordedExercise.blueprint.weightIncrement}
            />
          );
        }}
      />
```

The `side` prop on `PotentialSetCounter` is added in Task 12; until then the typecheck flags it, so do Tasks 11 and 12 back to back and commit them together.

- [ ] **Step 4: Group the history tiles and the example**

In `exercise-history-list.tsx`, import `SidedSetRows` and replace `WeightedSets`'s body:

```tsx
function WeightedSets(props: { exercise: RecordedWeightedExercise }) {
  const { exercise } = props;
  return (
    <SidedSetRows
      exercise={exercise}
      gap={spacing[1]}
      renderSet={(index) => (
        <PotentialSetDisplay
          key={index}
          size="compact"
          set={exercise.getSet(index)}
          repsTarget={exercise.repsTargetForSet(index)}
          resistance={exercise.blueprint.resistance}
        />
      )}
    />
  );
}
```

In `progressive-overload.tsx`, import `SidedSetRows` and replace the `<View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: spacing[2] }}>{rung.potentialSets.map(…)}</View>` block with:

```tsx
                  <SidedSetRows
                    exercise={rung}
                    justifyContent="center"
                    renderSet={(setIndex) => (
                      <DummySet
                        key={setIndex}
                        set={rung.getSet(setIndex)}
                        resistance={resistance}
                        repsTarget={rung.repsTargetForSet(setIndex)}
                      />
                    )}
                  />
```

and give `DummySet`'s `PotentialSetCounter` `side={props.set.side}`.

- [ ] **Step 5: Continue with Task 12 before committing.**

---

### Task 12: The "This side" chip

**Files:**
- Modify: `app/src/components/presentation/workout/weighted/potential-set-counter.tsx`

**Interfaces:**
- Consumes: `WeightAppliesTo` with `'thisSide'` (Task 4), `Side`.
- Produces: `PotentialSetCounter` prop `side: Side | undefined`.

- [ ] **Step 1: Add the prop and the chip**

In `potential-set-counter.tsx`, extend the blueprint-models import with `Side`, add to `PotentialSetCounterProps` after `trackPower: boolean;`:

```ts
  /** Set on a split exercise; unlocks the "this side" weight scope. */
  side: Side | undefined;
```

and after the `thisSet` `Chip`:

```tsx
              {props.side && (
                <Chip
                  selected={applyTo === 'thisSide'}
                  testID="repcount-apply-weight-to-this-side"
                  onPress={() => setApplyTo('thisSide')}
                >
                  <T keyName="exercise.this_side.label" />
                </Chip>
              )}
```

- [ ] **Step 2: Typecheck, lint, format, run the suite, commit Tasks 11 and 12**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/components/presentation/workout/weighted/sided-set-rows.tsx src/components/presentation/workout/weighted/potential-set-display.tsx src/components/presentation/workout/weighted/weighted-exercise.tsx src/components/presentation/workout/weighted/potential-set-counter.tsx src/components/presentation/workout/exercise-history-list.tsx src/components/presentation/workout-editor/progressive-overload.tsx
./node_modules/.bin/oxlint src/components/presentation/workout src/components/presentation/workout-editor
./node_modules/.bin/eslint src/components/presentation/workout src/components/presentation/workout-editor
npx vitest run 2>&1 | tail -3
git add src/components/presentation/workout src/components/presentation/workout-editor/progressive-overload.tsx
git commit -m "feat(workout): Log a split exercise in labelled left and right rows" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

Expected: only the two pre-existing tsgo errors; Vitest green.

---

### Task 13: The editor switch

**Files:**
- Modify: `app/src/components/presentation/workout-editor/weighted-exercise-editor.tsx`
- Modify: `app/src/components/presentation/foundation/ms-icon-source.tsx` (register `swapHoriz`)

- [ ] **Step 1: Register the icon**

In `ms-icon-source.tsx`, add `import { msSwapHoriz } from '@material-symbols-react-native/outlined-400/msSwapHoriz';` with the other imports and `swapHoriz: msSwapHoriz,` inside the `MaterialSymbols` object (keep the object's existing ordering style).

- [ ] **Step 2: Add the switch**

In `weighted-exercise-editor.tsx`, after the `trackPower` `SegmentedListSwitch` entry in the `items` array:

```tsx
            <SegmentedListSwitch
              key="unilateral"
              label={t('exercise.unilateral.label')}
              supportingText={t('exercise.unilateral.body')}
              icon={'swapHoriz'}
              value={exercise.unilateral}
              testID="exercise-unilateral"
              onValueChange={(unilateral) => updateExercise({ unilateral })}
            />,
```

- [ ] **Step 3: Typecheck, lint, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/components/presentation/workout-editor/weighted-exercise-editor.tsx src/components/presentation/foundation/ms-icon-source.tsx
./node_modules/.bin/oxlint src/components/presentation/workout-editor/weighted-exercise-editor.tsx src/components/presentation/foundation/ms-icon-source.tsx
git add src/components/presentation/workout-editor/weighted-exercise-editor.tsx src/components/presentation/foundation/ms-icon-source.tsx
git commit -m "feat(editor): Add a switch to log each side of an exercise separately" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 14: Two-line charts on the stats page

**Files:**
- Create: `app/src/components/presentation/stats/sided-statistic-line-chart.tsx`
- Modify: `app/src/app/(tabs)/stats/expanded-weighted-exercise.tsx`

**Interfaces:**
- Consumes: `SidedStatisticOverTime<T>`, `BySideStatistics` (Task 8), `QuantityAxis<T>`, `lineGraphProps`.
- Produces: `SidedStatisticLineChart<T>({ series: SidedStatisticOverTime<T>; axis: QuantityAxis<T> })`.

- [ ] **Step 1: Create the chart**

```tsx
import { SidedStatisticOverTime } from '@/store/stats';
import { QuantityAxis } from '@/components/presentation/stats/quantity-axis';
import { lineGraphProps } from '@/components/presentation/stats/line-graph-props';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useTranslate } from '@tolgee/react';
import { useState } from 'react';
import { View } from 'react-native';
import { LineChart, lineDataItem } from 'react-native-gifted-charts';
import { Text } from 'react-native-paper';

/** Left and right on one chart. A session where a side logged nothing leaves a gap in its line. */
export function SidedStatisticLineChart<T>({ series, axis }: { series: SidedStatisticOverTime<T>; axis: QuantityAxis<T> }) {
  const formatDate = useFormatDate();
  const { t } = useTranslate();
  const { colors } = useAppTheme();
  const [width, setWidth] = useState(0);
  const lines = [
    { key: 'left', label: t('exercise.side.left.label'), color: colors.primary, stats: series.left },
    { key: 'right', label: t('exercise.side.right.label'), color: colors.tertiary, stats: series.right },
  ];
  const points: lineDataItem[][] = lines.map((line) =>
    line.stats.statistics.map((stat): lineDataItem => {
      const value = stat.value === undefined ? undefined : axis.toNumber(stat.value);
      return {
        value: value!,
        dataPointText: value === undefined ? '' : axis.formatNumber(value),
        textShiftY: -10,
        label: formatDate(stat.dateTime.toLocalDate(), { day: 'numeric', month: 'short' }),
      };
    }),
  );
  const max = Math.max(axis.toNumber(series.left.maxValue), axis.toNumber(series.right.maxValue));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: spacing[2] }}>
      <LineChart
        {...lineGraphProps(colors, width, Math.max(...points.map((p) => p.length)))}
        showFractionalValues={false}
        showReferenceLine1
        referenceLine1Position={max}
        noOfSections={4}
        height={100}
        dataSet={lines.map((line, i) => ({
          data: points[i]!,
          color: line.color,
          dataPointsColor: line.color,
          dataPointsRadius: 4,
        }))}
      />
      <View testID="side-stats-legend" style={{ flexDirection: 'row', justifyContent: 'center', gap: spacing[4] }}>
        {lines.map((line) => (
          <View key={line.key} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing[1] }}>
            <View style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: line.color }} />
            <Text style={{ color: colors.onSurface }}>{line.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}
```

- [ ] **Step 2: Use it on the exercise page**

In `expanded-weighted-exercise.tsx`, import `SidedStatisticLineChart` and change the three chart usages in `LoadedStatsFilled`:

```tsx
      {stats.primary === 'reps' ? (
        <StatCardWithTitle title={t('stats.exercise.max_reps.title')}>
          {stats.bySide ? (
            <SidedStatisticLineChart series={stats.bySide.reps} axis={repsAxis} />
          ) : (
            <StatisticLineChart statistics={stats.series.reps} axis={repsAxis} />
          )}
        </StatCardWithTitle>
      ) : (
        <StatCardWithTitle title={t('stats.exercise.max_weight.title')}>
          {stats.bySide ? (
            <SidedStatisticLineChart series={stats.bySide.load} axis={loadAxis} />
          ) : (
            <StatisticLineChart statistics={stats.series.load} axis={loadAxis} />
          )}
        </StatCardWithTitle>
      )}
```

and for the 1RM card:

```tsx
          <StatCardWithTitle title={t('stats.exercise.1rm_progress.title')}>
            {stats.bySide ? (
              <SidedStatisticLineChart series={stats.bySide.max1RM} axis={loadAxis} />
            ) : (
              <StatisticLineChart statistics={stats.max1RMPerSessionStatistics} axis={loadAxis} />
            )}
          </StatCardWithTitle>
```

- [ ] **Step 3: Typecheck, lint, format, commit**

```bash
npm run typecheck 2>&1 | tail -3
./node_modules/.bin/oxfmt --write src/components/presentation/stats/sided-statistic-line-chart.tsx 'src/app/(tabs)/stats/expanded-weighted-exercise.tsx'
./node_modules/.bin/oxlint src/components/presentation/stats/sided-statistic-line-chart.tsx 'src/app/(tabs)/stats/expanded-weighted-exercise.tsx'
./node_modules/.bin/eslint src/components/presentation/stats/sided-statistic-line-chart.tsx 'src/app/(tabs)/stats/expanded-weighted-exercise.tsx'
git add src/components/presentation/stats/sided-statistic-line-chart.tsx 'src/app/(tabs)/stats/expanded-weighted-exercise.tsx'
git commit -m "feat(stats): Chart each side of a split exercise" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 15: The Android notification reads the slot's own target

**Files:**
- Modify: `app/modules/workout-worker/android/src/main/java/expo/modules/workoutworker/handlers/WorkoutUpdatedHandler.kt` (`targetFor`)

The Kotlin models are generated at build time from `docs/schemas/workout-worker` (a symlink under `src/main/resources/schema`), which Task 7 regenerated, so `PotentialSet` already has `target` and `side`. This compiles in Task 16's build; there is no unit test.

- [ ] **Step 1: Change the lookup**

Replace `targetFor`:

```kotlin
    // Mirrors RecordedWeightedExercise.repsTargetForSet on the JS side: the slot's own carried target
    // first, then the plan, falling back to the last planned set when the index runs past the list.
    // A split exercise has two slots per planned set, so the plan alone would read the wrong set.
    private fun targetFor(exercise: RecordedWeightedExercise, setIndex: Int): String {
        val plannedSets = exercise.blueprint.plannedSets
        val target = exercise.potentialSets.getOrNull(setIndex)?.target?.reps
            ?: (plannedSets.getOrNull(setIndex) ?: plannedSets.lastOrNull())?.reps
            ?: return ""
        return formatRepsTarget(target.min, target.max)
    }
```

If the generated `PlannedSet` class names the field differently from `reps`, open `app/modules/workout-worker/android/build/generated-sources/kotlin/**/PotentialSet.kt` after the first Gradle run in Task 16 and match it.

- [ ] **Step 2: Commit**

```bash
git add modules/workout-worker/android/src/main/java/expo/modules/workoutworker/handlers/WorkoutUpdatedHandler.kt
git commit -m "fix(android): Read the next set's target from the slot in the workout notification" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
```

---

### Task 16: Emulator verification

**Files:** none committed. Screenshots and the throwaway flow live in the session scratchpad.

Everything in this task that starts the emulator, runs Gradle, Metro or Maestro, or talks to the device runs **with the sandbox disabled**: they write to `~/.gradle`, `~/.android`, need `/dev/kvm` and bind ports. Long-running processes run in the background.

- [ ] **Step 1: Environment**

Every shell in this task starts with:
```bash
export ANDROID_HOME=$HOME/Android/Sdk
export JAVA_HOME=$HOME/.gradle/jdks/eclipse_adoptium-17-amd64-linux.2
export PATH=$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH
export EXPO_PUBLIC_REVENUECAT_GOOGLE_API_KEY=goog_placeholder
export EXPO_PUBLIC_REVENUECAT_APPLE_API_KEY=appl_placeholder
```
The RevenueCat placeholders are required: without a key the app hangs on "Loading current". If Gradle rejects JDK 17, download a Temurin 21 tarball from adoptium into `~/opt` and point `JAVA_HOME` at it.

- [ ] **Step 2: Start the emulator (background, unsandboxed)**

```bash
emulator -avd Pixel_9_API_36 -gpu swiftshader_indirect -no-snapshot-load -no-boot-anim > $TMPDIR/emulator.log 2>&1 &
adb wait-for-device
until [ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ]; do sleep 5; done
adb devices
```
Expected: one `emulator-5554 device`.

- [ ] **Step 3: Build and install the dev client (unsandboxed, from `<worktree>/app`)**

```bash
npx expo run:android --variant debugOptimized --no-bundler 2>&1 | tail -20
```
This runs `expo prebuild` (the worktree has no `android/` yet), compiles the Kotlin from Task 15 against the regenerated schemas, installs the APK and launches it. Expected: `BUILD SUCCESSFUL` and the app on the emulator. If the Kotlin build fails in `WorkoutUpdatedHandler.kt`, read the generated `PotentialSet.kt` and adjust Task 15.

- [ ] **Step 4: Start Metro (background, unsandboxed)**

```bash
npx expo start --dev-client --port 8081 > $TMPDIR/metro.log 2>&1 &
adb reverse tcp:8081 tcp:8081
adb shell am start -n com.limajuice.liftlog/.MainActivity
```
Expected: the app loads the bundle (up to a minute) and shows the welcome wizard on a fresh install: tap **Next**, **Next**, **Get started**.

- [ ] **Step 5: Install Maestro if it is not present (unsandboxed)**

```bash
[ -x ~/.maestro/bin/maestro ] || curl -Ls https://get.maestro.mobile.dev | bash
export PATH=$HOME/.maestro/bin:$PATH
maestro --version
```
If the install cannot reach the network, skip Maestro and drive each step with `adb shell input tap`, reading coordinates from `adb shell uiautomator dump /sdcard/ui.xml && adb pull /sdcard/ui.xml $TMPDIR/ui.xml`.

- [ ] **Step 6: Write the throwaway flow to the scratchpad**

`$SCRATCHPAD/unilateral.yaml` (not committed):

```yaml
appId: com.limajuice.liftlog
---
- launchApp
- extendedWaitUntil:
    visible: 'Workout'
    timeout: 60000
- tapOn: 'Workout'
- tapOn: '(?-i)Freeform workout'
- runFlow:
    when:
      visible: 'Replace current workout?'
    commands:
      - tapOn: 'Replace'
# Step 1: a split exercise with a weight rule
- tapOn: 'Add exercise'
- scrollUntilVisible:
    element:
      text: 'Log each side separately'
    direction: DOWN
- tapOn: 'Log each side separately'
- scrollUntilVisible:
    element:
      id: 'progression-add-rule'
    direction: DOWN
- tapOn:
    id: 'progression-add-rule'
- back
- takeScreenshot: step1-editor-closed
# Step 2: two rows, badges, focus on L1
- assertVisible:
    id: 'set-row-left'
- assertVisible:
    id: 'set-row-right'
- assertVisible:
    id: 'repcount-side'
    text: 'L'
- takeScreenshot: step2-rows
# Step 3: log L1, weight 7.5 on this side, log R1, rest timer
- tapOn:
    id: 'repcount'
    index: 0
- assertVisible:
    id: 'rest-timer'
- tapOn:
    id: 'repcount-weight'
    index: 0
- tapOn:
    id: 'increment-weight'
- tapOn:
    id: 'increment-weight'
- tapOn:
    id: 'increment-weight'
- tapOn:
    id: 'repcount-apply-weight-to-this-side'
- tapOn:
    id: 'save'
- takeScreenshot: step3-left-weight
# Log the rest: every left slot at target; right slots at target except the last one, tapped twice (10 -> 9)
- tapOn:
    id: 'repcount'
    index: 1
- tapOn:
    id: 'repcount'
    index: 2
- tapOn:
    id: 'repcount'
    index: 3
- tapOn:
    id: 'repcount'
    index: 4
- tapOn:
    id: 'repcount'
    index: 5
- tapOn:
    id: 'repcount'
    index: 5
- takeScreenshot: step3-all-logged
# Step 4: finish, save to plan, check history
- tapOn:
    id: 'finish-session-button'
- tapOn:
    id: 'action-ok'
- runFlow:
    when:
      visible: 'Would you like to save this workout to your plan?'
    commands:
      - tapOn: 'Save'
- tapOn: 'History'
- assertVisible:
    id: 'session-summary-title'
- scrollUntilVisible:
    element:
      text: 'L 3 × 10 @ 7\.5kg · R 2 × 10, 9'
    direction: DOWN
- takeScreenshot: step4-history
```

Tile indices in the flow are render order: with two rows, `repcount` 0..2 are the left row and 3..5 the right row. Confirm against `step2-rows` before trusting them. If the save-to-plan prompt's button is labelled differently, take a screenshot, read it, and adjust.

- [ ] **Step 7: Run the flow and read every screenshot**

```bash
cd $SCRATCHPAD && maestro test unilateral.yaml
```
Screenshots land in the working directory. Open each with the Read tool and check, in order: (1) the editor closed with the exercise present; (2) two rows labelled L and R, every tile badged, the focus ring on the first left tile; (3) the left row at 7.5kg and the right row still at 0; (4) the history line reads per side. Also check the notification: `adb shell dumpsys notification --noredact | grep -A3 -i liftlog` after step 3 should name the next slot's target (`10`).

- [ ] **Step 8: Carry-over and per-side progression (step 5 of the spec)**

Back on the Workout tab, the saved plan's workout is the upcoming session card; its line must read `L/R 3 × 10 @ 7.5kg` (weight range if the sides differ). Tap it to start. Expected: the left row at `10kg` (7.5 + 2.5, every left set hit target) and the right row at `0kg` (it missed one set). Screenshot `step5-carry-over.png` and read it. If the upcoming card does not show the saved workout, open **Settings → Manage plans** and confirm the plan was saved; report what you see rather than forcing it.

- [ ] **Step 9: Stats (step 6 of the spec)**

Tap **Stats**, tap the exercise (`New Exercise`), screenshot `step6-stats.png`. Expected: the Max Weight and 1RM cards each show two lines and the legend `Left` / `Right` (`side-stats-legend`), and Volume shows one bar.

- [ ] **Step 10: CSV export (step 7 of the spec)**

Open **Settings → Export, Backup, and Restore → Plaintext Export → CSV**. If the system dialog offers **Save**, save to Downloads, then:
```bash
adb shell ls /sdcard/Download | grep liftlog-export
adb pull "/sdcard/Download/$(adb shell ls /sdcard/Download | grep liftlog-export | tr -d '\r' | tail -1)" $TMPDIR/export.csv
head -5 $TMPDIR/export.csv
```
Expected: the header contains `Side` and the split rows carry `left` / `right`. If the share sheet offers no way to save, say so in the report and cite the Task 10 snapshot as the evidence for the column.

- [ ] **Step 11: Report**

In chat, list each of the seven checks with pass/fail and the screenshot path, and anything the flow needed adjusting. Leave the emulator, Metro and the installed app running unless the user asks otherwise. Nothing from this task is committed; `git status` in the worktree must show only `app/android/` (ignored) and no tracked changes.

---

### Task 17: Final verification and the logical series

**Files:** none new.

- [ ] **Step 1: Full checks (from `app/`)**

```bash
npm run typecheck 2>&1 | grep -c "error TS"
./node_modules/.bin/oxlint 2>&1 | tail -3
./node_modules/.bin/eslint . 2>&1 | tail -3
npx vitest run 2>&1 | tail -4
npm run json-schema > /dev/null && ./node_modules/.bin/oxfmt --write src/models/generated && git diff --exit-code -- ../docs/schemas src/models/generated ../plugins/liftlog-plan-builder && echo schemas-fresh
git diff --name-only power-tracking-v3 -- . | xargs ./node_modules/.bin/oxfmt --check
```
Expected: 2 tsgo errors (the pre-existing ones), oxlint's 2 pre-existing findings only, eslint clean, Vitest green, `schemas-fresh`, format clean.

- [ ] **Step 2: Regroup into the spec's three commits plus the docs commit**

Record the current tip, then rebuild the series from the branch base; the tree must not change. The mixed reset leaves every change in the working tree and nothing staged, so each `git add` below picks its commit's files. Never `git add -A`: the sandbox leaves untracked overlay files (`.bashrc`, `.claude/…`) in the tree.

```bash
cd <worktree>
BEFORE=$(git rev-parse HEAD)
git reset --mixed power-tracking-v3
git add docs/superpowers
git commit -q -m "docs: Add design spec and plan for left/right sides on weighted exercises" -m "Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"
git add app/src/models app/src/services app/src/i18n/en.json docs/schemas docs/PlanFileFormat.md plugins/liftlog-plan-builder
git commit -q -F - <<'MSG'
feat: Log a weighted exercise per side (model, progression, plan tooling)

A weighted exercise can be marked unilateral. Its recorded sets then hold two
interleaved slots per planned set, each tagged with its side, so weight and
reps carry over per side and progression rules judge and move each side on
its own. The flag rides through plan diffs, AI plan fill, the plan file
schemas and the plan-builder reference.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>
MSG
git add app/src/store docs/Progression.md app/src/components/presentation/summary
git commit -q -F - <<'MSG'
feat: Summarise, chart and export a split exercise per side

Summaries read one run group per side, the stats store gains per-side
best-set and 1RM series, and the CSV export names each set's side.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>
MSG
git add app/src app/modules
git commit -q -F - <<'MSG'
feat: Add the left/right UI for split exercises

Two labelled rows of badged tiles in the workout and history, a "this side"
weight scope, an editor switch, two-line max-weight and 1RM charts, and a
workout notification that reads the next slot's own target.

Co-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>
MSG
git diff --stat $BEFORE HEAD && echo tree-unchanged
git status --short
git log --oneline power-tracking-v3..HEAD
```
Expected: `git diff --stat` prints nothing before `tree-unchanged`; `git status` shows no tracked changes (only the sandbox's untracked overlay files, if any); four commits on top of `power-tracking-v3`. If any file lands in the wrong commit, redo the regroup from `git reset --soft power-tracking-v3` with corrected `git add` paths rather than editing history piecemeal.

- [ ] **Step 3: Report**

State the final `git log --oneline power-tracking-v3..HEAD`, the check results from Step 1, and the emulator results from Task 16. Do not push; the user decides when and where the branch goes.
