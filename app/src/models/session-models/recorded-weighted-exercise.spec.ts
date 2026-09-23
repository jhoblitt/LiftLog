import { describe, it, expect, beforeEach } from 'vitest';
import { Weight } from '@/models/weight';
import {
  PotentialSet,
  RecordedSet,
  RecordedWeightedExercise,
} from '@/models/session-models/recorded-weighted-exercise';
import {
  emptyPotentialSet,
  filledPotentialSet,
  makeRecordedExercise,
  makeWeightedBlueprint,
  tick,
} from '@/models/session-models/__test__/helpers';
import { IndexOutOfBoundsError } from '@/utils/index-out-of-bounds';

describe('RecordedWeightedExercise.withWeight', () => {
  let exercise: RecordedWeightedExercise;
  const light = new Weight(60, 'kilograms');
  const heavy = new Weight(120, 'kilograms');

  beforeEach(() => {
    const t = tick();
    exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [
        filledPotentialSet(10, t), // set 0 – completed
        emptyPotentialSet(light), // set 1 – uncompleted
        emptyPotentialSet(light), // set 2 – uncompleted
      ],
      undefined,
    );
  });

  it('thisSet only changes the targeted set', () => {
    const result = exercise.withWeight(1, heavy, 'thisSet');
    expect(result.potentialSets[0]!.weight).toEqual(exercise.potentialSets[0]!.weight);
    expect(result.potentialSets[1]!.weight).toEqual(heavy);
    expect(result.potentialSets[2]!.weight).toEqual(light);
  });

  it('uncompletedSets leaves completed sets alone', () => {
    const originalCompletedWeight = exercise.potentialSets[0]!.weight;
    const result = exercise.withWeight(1, heavy, 'uncompletedSets');
    expect(result.potentialSets[0]!.weight).toEqual(originalCompletedWeight);
    expect(result.potentialSets[1]!.weight).toEqual(heavy);
    expect(result.potentialSets[2]!.weight).toEqual(heavy);
  });

  it('allSets updates every set including completed ones', () => {
    const result = exercise.withWeight(0, heavy, 'allSets');
    expect(result.potentialSets.every((s) => s.weight.equals(heavy))).toBe(true);
  });

  it('withWeightOver puts back sets that fall out of what it applies to', () => {
    const widened = exercise.withWeight(1, heavy, 'allSets');
    const narrowed = widened.withWeightOver(exercise, 1, heavy, 'thisSet');
    expect(narrowed.potentialSets[0]!.weight).toEqual(exercise.potentialSets[0]!.weight);
    expect(narrowed.potentialSets[1]!.weight).toEqual(heavy);
    expect(narrowed.potentialSets[2]!.weight).toEqual(light);
  });

  it('withWeightOver keeps reps recorded since the original', () => {
    const current = exercise.withSet(1, (s) => s.with({ set: exercise.potentialSets[0]!.set }));
    const result = current.withWeightOver(exercise, 1, heavy, 'uncompletedSets');
    expect(result.potentialSets[1]!.set).toEqual(exercise.potentialSets[0]!.set);
    expect(result.potentialSets[2]!.weight).toEqual(heavy);
  });
});

// ─── withNothingCompleted ─────────────────────────────────────────────────────

describe('RecordedWeightedExercise.withNothingCompleted', () => {
  it('clears all recorded sets and notes', () => {
    const bp = makeWeightedBlueprint();
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      bp,
      [filledPotentialSet(10, t), filledPotentialSet(10, t.plusSeconds(30))],
      'some note',
    );

    const result = exercise.withNothingCompleted();

    expect(result.potentialSets.every((s) => s.set === undefined)).toBe(true);
    expect(result.notes).toBeUndefined();
  });

  it('preserves weights after clearing', () => {
    const bp = makeWeightedBlueprint();
    const t = tick();
    const weight = new Weight(80, 'kilograms');
    const exercise = new RecordedWeightedExercise(bp, [filledPotentialSet(10, t, weight)], undefined);

    const result = exercise.withNothingCompleted();
    expect(result.potentialSets[0]!.weight).toEqual(weight);
  });
});

// ─── getSet ───────────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise.getSet', () => {
  it('returns the set at the index', () => {
    const set = emptyPotentialSet(60);
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [set], undefined);
    expect(exercise.getSet(0)).toBe(set);
  });

  it('throws when the index is out of bounds', () => {
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [], undefined);
    expect(() => exercise.getSet(0)).toThrow(IndexOutOfBoundsError);
  });
});

// ─── withRepCount ─────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise.withRepCount', () => {
  it.each([0, 8, 10])('preserves completion time when correcting a logged set to %i reps', (reps) => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, t)], undefined);

    const result = exercise.withRepCount(0, reps, t.plusMinutes(5));

    expect(result.getSet(0).set).toEqual(RecordedSet.of({ repsCompleted: reps, completionDateTime: t }));
  });

  it('records a set with the given reps', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [emptyPotentialSet(60)], undefined);

    const result = exercise.withRepCount(0, 8, t);

    expect(result.potentialSets[0]!.set).toEqual(RecordedSet.of({ repsCompleted: 8, completionDateTime: t }));
  });

  it('clears the set when reps is undefined', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, t)], undefined);

    const result = exercise.withRepCount(0, undefined, t);

    expect(result.potentialSets[0]!.set).toBeUndefined();
  });
});

// ─── equals ───────────────────────────────────────────────────────────────────

describe('RecordedWeightedExercise.equals', () => {
  const t = tick();
  const base = () => new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, t)], 'note');

  it('is false against undefined', () => {
    expect(base().equals(undefined)).toBe(false);
  });

  it('is true against itself', () => {
    const e = base();
    expect(e.equals(e)).toBe(true);
  });

  it('is true for a structurally equal exercise', () => {
    expect(base().equals(base())).toBe(true);
  });

  it('is false when notes differ', () => {
    expect(base().equals(base().with({ notes: 'other' }))).toBe(false);
  });

  it('is false when the number of sets differs', () => {
    expect(base().equals(base().with({ potentialSets: [] }))).toBe(false);
  });
});

// ─── derived properties ───────────────────────────────────────────────────────

describe('RecordedWeightedExercise derived values', () => {
  it('currentSetIndex points at the first uncompleted set', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, t), emptyPotentialSet(60)],
      undefined,
    );
    expect(exercise.currentSetIndex).toBe(1);
  });

  it('totalWeightLifted sums weight times reps completed', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [
        filledPotentialSet(5, t, new Weight(100, 'kilograms')),
        filledPotentialSet(3, t, new Weight(50, 'kilograms')),
        emptyPotentialSet(50),
      ],
      undefined,
    );
    expect(exercise.totalWeightLifted).toEqual(new Weight(650, 'kilograms'));
  });

  it('duration spans the earliest to latest completion time', () => {
    const first = tick();
    const last = first.plusSeconds(90);
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, last), filledPotentialSet(10, first)],
      undefined,
    );
    expect(exercise.earliestTime).toEqual(first);
    expect(exercise.latestTime).toEqual(last);
    expect(exercise.duration!.seconds()).toBe(90);
  });

  it('duration is undefined when nothing is recorded', () => {
    const exercise = RecordedWeightedExercise.empty(makeWeightedBlueprint(), 'kilograms');
    expect(exercise.duration).toBeUndefined();
  });

  it('isSuccessForProgressiveOverload requires every set to hit the target reps', () => {
    const t = tick();
    const success = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, t), filledPotentialSet(11, t)],
      undefined,
    );
    const failure = success.withRepCount(1, 9, t);
    expect(success.isSuccessForProgressiveOverload).toBe(true);
    expect(failure.isSuccessForProgressiveOverload).toBe(false);
  });
});

// ─── bodyweight fold-in ────────────────────────────────────────────────────────

describe('RecordedWeightedExercise bodyweight fold-in', () => {
  const bodyweight = new Weight(80, 'kilograms');

  function bodyweightExercise(addedKg: number, reps = 5) {
    return new RecordedWeightedExercise(
      makeWeightedBlueprint({ name: 'Pull Up', resistance: 'bodyweight' }),
      [filledPotentialSet(reps, tick(), new Weight(addedKg, 'kilograms'))],
      undefined,
    );
  }

  it('effectiveWeight adds the bodyweight to the stored added load', () => {
    const ex = bodyweightExercise(10);
    expect(ex.effectiveWeight(ex.potentialSets[0]!, bodyweight)).toEqual(new Weight(90, 'kilograms'));
  });

  it('effectiveWeight subtracts assistance from the bodyweight', () => {
    const ex = bodyweightExercise(-20);
    expect(ex.effectiveWeight(ex.potentialSets[0]!, bodyweight)).toEqual(new Weight(60, 'kilograms'));
  });

  it('effectiveWeight falls back to only the added weight when bodyweight is unknown', () => {
    const ex = bodyweightExercise(10);
    expect(ex.effectiveWeight(ex.potentialSets[0]!, undefined)).toEqual(new Weight(10, 'kilograms'));
  });

  it('effectiveWeight ignores the bodyweight for a plain weighted exercise', () => {
    const ex = new RecordedWeightedExercise(
      makeWeightedBlueprint({ name: 'Row' }),
      [filledPotentialSet(5, tick(), new Weight(10, 'kilograms'))],
      undefined,
    );
    expect(ex.effectiveWeight(ex.potentialSets[0]!, bodyweight)).toEqual(new Weight(10, 'kilograms'));
  });

  it('totalWeightLiftedWith folds the bodyweight into every set', () => {
    const ex = bodyweightExercise(10, 5); // (80 + 10) × 5
    expect(ex.totalWeightLiftedWith(bodyweight)).toEqual(new Weight(450, 'kilograms'));
  });

  it('maxWeightWith reports the heaviest effective load', () => {
    const ex = bodyweightExercise(10);
    expect(ex.maxWeightWith(bodyweight)).toEqual(new Weight(90, 'kilograms'));
  });

  it('the zero-arg totalWeightLifted counts only the added weight', () => {
    const ex = bodyweightExercise(10, 5); // 10 × 5, no bodyweight folded in
    expect(ex.totalWeightLifted).toEqual(new Weight(50, 'kilograms'));
  });
});

// ─── rep schemes: ranges & pyramids ───────────────────────────────────────────

describe('RecordedWeightedExercise.withCycledRepCount', () => {
  it('fills an empty set to the top of a rep range', () => {
    const bp = makeWeightedBlueprint().with({ repsConfig: { type: 'range', min: 10, max: 12 } });
    const result = RecordedWeightedExercise.empty(bp, 'kilograms').withCycledRepCount(0, tick());
    expect(result.getSet(0).set?.repsCompleted).toBe(12);
  });

  it('fills each set to its own target for a pyramid', () => {
    const bp = makeWeightedBlueprint().with({
      sets: 3,
      repsConfig: {
        type: 'perSet',
        targets: [
          { min: 12, max: 12 },
          { min: 10, max: 10 },
          { min: 8, max: 8 },
        ],
      },
    });
    const exercise = RecordedWeightedExercise.empty(bp, 'kilograms');
    expect(exercise.withCycledRepCount(0, tick()).getSet(0).set?.repsCompleted).toBe(12);
    expect(exercise.withCycledRepCount(2, tick()).getSet(2).set?.repsCompleted).toBe(8);
  });

  it('decrements from the top on repeated taps', () => {
    const bp = makeWeightedBlueprint().with({ repsConfig: { type: 'range', min: 10, max: 12 } });
    const once = RecordedWeightedExercise.empty(bp, 'kilograms').withCycledRepCount(0, tick());
    expect(once.withCycledRepCount(0, tick()).getSet(0).set?.repsCompleted).toBe(11);
  });
});

describe('RecordedWeightedExercise.isSuccessForProgressiveOverload with rep schemes', () => {
  it('requires the top of the range on every set', () => {
    const bp = makeWeightedBlueprint().with({ sets: 2, repsConfig: { type: 'range', min: 10, max: 12 } });
    const topOnAll = makeRecordedExercise(bp, [12, 12]);
    const oneShort = makeRecordedExercise(bp, [12, 11]);
    expect(topOnAll.isSuccessForProgressiveOverload).toBe(true);
    expect(oneShort.isSuccessForProgressiveOverload).toBe(false);
  });

  it("uses each set's own target for a pyramid", () => {
    const bp = makeWeightedBlueprint().with({
      sets: 3,
      repsConfig: {
        type: 'perSet',
        targets: [
          { min: 12, max: 12 },
          { min: 10, max: 10 },
          { min: 8, max: 8 },
        ],
      },
    });
    const t = tick();
    const hit = makeRecordedExercise(bp, [12, 10, 8]);
    const miss = hit.withRepCount(2, 7, t);
    expect(hit.isSuccessForProgressiveOverload).toBe(true);
    expect(miss.isSuccessForProgressiveOverload).toBe(false);
  });
});

// ─── JSON round-trips ─────────────────────────────────────────────────────────

describe('RecordedWeightedExercise JSON', () => {
  it('round-trips through toJSON/fromJSON', () => {
    const t = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [filledPotentialSet(10, t), emptyPotentialSet(60)],
      'a note',
    );

    const restored = RecordedWeightedExercise.fromJSON(exercise.toJSON());

    expect(restored.equals(exercise)).toBe(true);
  });

  it('RecordedSet round-trips and compares by value', () => {
    const t = tick();
    const set = RecordedSet.of({ repsCompleted: 7, completionDateTime: t });
    const restored = RecordedSet.fromJSON(set.toJSON());
    expect(restored.equals(set)).toBe(true);
    expect(set.equals(undefined)).toBe(false);
    expect(set.equals(set)).toBe(true);
    expect(set.equals(RecordedSet.of({ repsCompleted: 8, completionDateTime: t }))).toBe(false);
  });

  it('PotentialSet round-trips and compares by value', () => {
    const t = tick();
    const filled = filledPotentialSet(10, t);
    const empty = emptyPotentialSet(60);
    expect(PotentialSet.fromJSON(filled.toJSON()).equals(filled)).toBe(true);
    expect(PotentialSet.fromJSON(empty.toJSON()).equals(empty)).toBe(true);
    expect(filled.equals(undefined)).toBe(false);
    expect(filled.equals(filled)).toBe(true);
    expect(filled.equals(empty)).toBe(false);
  });
});

describe('RecordedSet.power', () => {
  it('defaults power to undefined', () => {
    expect(new RecordedSet(10, tick()).power).toBeUndefined();
  });

  it('stores power and handles it in with()', () => {
    const set = new RecordedSet(10, tick(), 312);
    expect(set.power).toBe(312);
    expect(set.with({ repsCompleted: 9 }).power).toBe(312);
    expect(set.with({ power: 400 }).power).toBe(400);
    expect(set.with({ power: undefined }).power).toBeUndefined();
  });

  it('round-trips power through JSON and defaults to undefined when absent', () => {
    const time = tick();
    const withPower = new RecordedSet(8, time, 250);
    const roundTripped = RecordedSet.fromJSON(withPower.toJSON());
    expect(roundTripped.equals(withPower)).toBe(true);
    expect(roundTripped.power).toBe(250);

    const withoutPower = new RecordedSet(8, time);
    expect(withoutPower.toJSON().power).toBeUndefined();
    expect(RecordedSet.fromJSON(withoutPower.toJSON()).power).toBeUndefined();
  });

  it('includes power in equality', () => {
    const time = tick();
    const a = new RecordedSet(10, time, 312);
    expect(a.equals(new RecordedSet(10, time, 312))).toBe(true);
    expect(a.equals(new RecordedSet(10, time, 300))).toBe(false);
    expect(a.equals(new RecordedSet(10, time))).toBe(false);
  });
});

/** A logged set of ten at the default weight, carrying the given power reading. */
function poweredSet(power: number | undefined, time = tick()) {
  return filledPotentialSet(10, time, undefined, undefined, power);
}

describe('RecordedWeightedExercise power operations', () => {
  function makeExercise() {
    return new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [poweredSet(250), poweredSet(312), new PotentialSet(undefined, new Weight(100, 'kilograms'))],
      undefined,
    );
  }

  it('withPower sets power on a completed set', () => {
    const result = makeExercise().withPower(0, 400);
    expect(result.getSet(0).set?.power).toBe(400);
    expect(result.getSet(1).set?.power).toBe(312);
  });

  it('withPower(undefined) clears power but keeps the completed set', () => {
    const result = makeExercise().withPower(1, undefined);
    expect(result.getSet(1).set?.power).toBeUndefined();
    expect(result.getSet(1).set?.repsCompleted).toBe(10);
  });

  it('withPower is a no-op on an uncompleted set', () => {
    const exercise = makeExercise();
    const result = exercise.withPower(2, 400);
    expect(result.getSet(2).set).toBeUndefined();
    expect(result.equals(exercise)).toBe(true);
  });

  it('withRepCount preserves existing power when editing reps', () => {
    const result = makeExercise().withRepCount(1, 8, tick());
    expect(result.getSet(1).set?.repsCompleted).toBe(8);
    expect(result.getSet(1).set?.power).toBe(312);
  });

  it('withRepCount(undefined) clears the whole set including power', () => {
    expect(makeExercise().withRepCount(1, undefined, tick()).getSet(1).set).toBeUndefined();
  });

  it('withCycledRepCount decrement preserves power', () => {
    const result = makeExercise().withCycledRepCount(1, tick());
    expect(result.getSet(1).set?.repsCompleted).toBe(9);
    expect(result.getSet(1).set?.power).toBe(312);
  });

  it('withNothingCompleted drops power with the set', () => {
    const result = makeExercise().withNothingCompleted();
    expect(result.potentialSets.every((x) => x.set === undefined)).toBe(true);
  });

  it('maxPower returns the max across sets, or undefined when none recorded', () => {
    expect(makeExercise().maxPower).toBe(312);
    const noPower = new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, tick())], undefined);
    expect(noPower.maxPower).toBeUndefined();
  });

  it('latestRecordedPower returns the power of the most recently completed set that has one', () => {
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [poweredSet(250), poweredSet(312), filledPotentialSet(10, tick())],
      undefined,
    );
    expect(exercise.latestRecordedPower).toBe(312);
    expect(makeExercise().withPower(1, undefined).latestRecordedPower).toBe(250);
    const noPower = new RecordedWeightedExercise(makeWeightedBlueprint(), [filledPotentialSet(10, tick())], undefined);
    expect(noPower.latestRecordedPower).toBeUndefined();
  });

  it('latestRecordedPower uses completion time, not array order', () => {
    const t1 = tick();
    const t2 = tick();
    const t3 = tick();
    const exercise = new RecordedWeightedExercise(
      makeWeightedBlueprint(),
      [poweredSet(300, t3), poweredSet(400, t1), poweredSet(312, t2)],
      undefined,
    );
    expect(exercise.latestRecordedPower).toBe(300);
  });
});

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

describe('RecordedWeightedExercise.completedSetCount', () => {
  const curl = makeWeightedBlueprint({ sets: 3, unilateral: true });

  it('counts a split set once, as soon as either side is logged', () => {
    expect(makeRecordedExercise(curl, [10, 9, 10, undefined, undefined, undefined]).completedSetCount).toBe(2);
  });

  it('counts each set of a bilateral exercise', () => {
    expect(makeRecordedExercise(makeWeightedBlueprint({ sets: 3 }), [10, 9, undefined]).completedSetCount).toBe(2);
  });
});
