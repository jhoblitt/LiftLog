import { PotentialSet, RecordedCardioExercise, RecordedWeightedExercise, Session } from '@/models/session-models';
import { ExerciseBlueprint, MovementKey, Side, Sides } from '@/models/blueprint-models';
import { LocalDateRange } from '@/models/time-models';
import { Weight, WeightUnit } from '@/models/weight';
import {
  BySideStatistics,
  GranularStatisticView,
  HeaviestLift,
  OptionalStatisticOverTime,
  OptionalTimeTrackedStatistic,
  RepsBreakdownStatistics,
  SidedStatisticOverTime,
  StatisticOverTime,
  TimeTrackedStatistic,
  WeightedExerciseStatistics,
  WeightedStatisticOverTime,
} from '@/store/stats';
import { loadOps, powerOps, QuantityOps, repsOps, StatAxis } from '@/store/stats/quantity';
import { Duration, OffsetDateTime, ZoneId } from '@js-joda/core';
import BigNumber from 'bignumber.js';
import Enumerable from 'linq';

/** Epley: 1RM = weight * (1 + reps/30). `weight` is the effective load, folding in bodyweight. */
export function calculateOneRepMax(ps: PotentialSet, weight: Weight): Weight {
  const reps = ps.set!.repsCompleted;
  return weight.multipliedBy(new BigNumber(1).plus(new BigNumber(reps).div(30)));
}

export function calculateStats(
  sessions: Session[],
  preferredUnit: WeightUnit,
  timeRange: LocalDateRange,
): GranularStatisticView {
  if (!sessions.length)
    return {
      workoutsPerWeek: 0,
      setsPerWeek: 0,
      averageSessionLength: Duration.ZERO,
      maxWeightLiftedInAWorkout: undefined,
      bodyweightStats: {
        statistics: [],
        currentValue: Weight.NIL,
        totalValue: Weight.NIL,
        minValue: Weight.NIL,
        maxValue: Weight.NIL,
      },
      weightedExerciseStats: [],
      heaviestLift: undefined,
      sessionStats: [],
    };

  // Only sessions with at least one exercise
  const sessionsWithExercises = sessions.filter((s) => s.recordedExercises.length > 0);
  const daysBetween = Enumerable.from(sessionsWithExercises)
    .select((c) => c.date)
    .distinct((x) => x.toString())
    .toArray();
  const workoutCount = sessionsWithExercises.length;
  const totalSets = sessionsWithExercises.reduce(
    (sessionTotal, session) =>
      sessionTotal +
      session.recordedExercises.reduce((exerciseTotal, exercise) => {
        if (exercise instanceof RecordedWeightedExercise) {
          return exerciseTotal + exercise.completedSetCount;
        }
        return exerciseTotal + exercise.sets.filter((set) => set.completionDateTime !== undefined).length;
      }, 0),
    0,
  );
  const totalDays = timeRange.to.toEpochDay() - timeRange.from.toEpochDay() + 1;
  const totalWeeks = Math.max(totalDays / 7, 1);
  const workoutsPerWeek = workoutCount / totalWeeks;
  const setsPerWeek = totalSets / totalWeeks;

  const bodyWeightStatistics = Enumerable.from(sessions)
    .where((s) => !!s.bodyweight)
    .select((session) => ({
      dateTime: session.date.atTime(12, 0).atZone(ZoneId.systemDefault()).toOffsetDateTime(), // Use noon for LocalDate
      value: session.bodyweight!,
    }))
    .toArray();
  // --- Bodyweight stats over time ---
  const bodyweightStats: WeightedStatisticOverTime = toStatisticOverTime(bodyWeightStatistics, loadOps);

  // --- Session stats grouped by blueprint name, most recently performed first ---
  const sessionStatGroups: { latestTime: OffsetDateTime; stat: OptionalStatisticOverTime<Weight> }[] = [];
  const sessionsByBlueprint = new Map<string, Session[]>();
  for (const session of sessionsWithExercises) {
    const key = session.blueprint.name;
    if (!sessionsByBlueprint.has(key)) sessionsByBlueprint.set(key, []);
    sessionsByBlueprint.get(key)!.push(session);
  }
  for (const [name, group] of sessionsByBlueprint.entries()) {
    const statistics = Enumerable.from(daysBetween)
      .select((date) => {
        const session = group.find((s) => s.date.equals(date));
        return {
          dateTime: date.atTime(12, 0).atZone(ZoneId.systemDefault()).toOffsetDateTime(),
          value: session ? session.totalWeightLifted : undefined,
        } satisfies TimeTrackedStatistic<Weight | undefined>;
      })
      .orderBy((x) => x.dateTime.toString())
      .toArray();
    const statsWithValue = statistics.filter((x) => x.value !== undefined);
    const min = statsWithValue.length ? Weight.min(...statsWithValue.map((x) => x.value!)) : Weight.NIL;
    const max = statsWithValue.length ? Weight.max(...statsWithValue.map((x) => x.value!)) : Weight.NIL;
    const latestTime = group.reduce(
      (latest, s) => (s.lastExercise?.latestTime?.isAfter(latest) ? s.lastExercise.latestTime : latest),
      OffsetDateTime.MIN,
    );
    sessionStatGroups.push({ latestTime, stat: { title: name, statistics, minValue: min, maxValue: max } });
  }
  const sessionStats: OptionalStatisticOverTime<Weight>[] = sessionStatGroups
    .sort((a, b) =>
      a.latestTime.isEqual(b.latestTime)
        ? a.stat.title.localeCompare(b.stat.title)
        : a.latestTime.isAfter(b.latestTime)
          ? -1
          : 1,
    )
    .map((g) => g.stat);

  // --- Exercise stats grouped by normalized exercise name ---
  interface SideAcc {
    load: OptionalTimeTrackedStatistic<Weight>[];
    reps: OptionalTimeTrackedStatistic<number>[];
    max1RM: OptionalTimeTrackedStatistic<Weight>[];
  }
  const emptySideAcc = (): SideAcc => ({ load: [], reps: [], max1RM: [] });

  interface ExerciseStatAcc {
    exerciseName: string;
    primary: StatAxis;
    maxWeightStatistics: TimeTrackedStatistic<Weight>[];
    maxRepsStatistics: TimeTrackedStatistic<number>[];
    max1RMStatistics: TimeTrackedStatistic<Weight>[];
    totalVolumeStatistics: TimeTrackedStatistic<Weight>[];
    maxPowerStatistics: TimeTrackedStatistic<number>[];
    repsStatistics: RepsBreakdownStatistics;
    latestTime: OffsetDateTime;
    sideStatistics: Record<Side, SideAcc>;
  }
  const exerciseStatsMap = new Map<MovementKey, ExerciseStatAcc>();

  for (const session of sessionsWithExercises) {
    for (const ex of session.recordedExercises) {
      const blueprint = ex.blueprint;
      const key = blueprint.movementKey();
      if (!ex.isStarted) continue;
      if (!exerciseStatsMap.has(key)) {
        exerciseStatsMap.set(key, {
          exerciseName: blueprint.name,
          primary: primaryAxisFor(blueprint),
          maxWeightStatistics: [],
          maxRepsStatistics: [],
          max1RMStatistics: [],
          repsStatistics: { breakdown: {} },
          totalVolumeStatistics: [],
          maxPowerStatistics: [],
          latestTime: OffsetDateTime.MIN,
          sideStatistics: { left: emptySideAcc(), right: emptySideAcc() },
        });
      }
      if (!(ex instanceof RecordedWeightedExercise)) {
        continue;
      }
      const exerciseStats = exerciseStatsMap.get(key)!;
      // Max weight lifted for this exercise in this session
      const maxWeight = ex.potentialSets
        .filter((ps) => ps.set)
        .map((ps) => ex.effectiveWeight(ps, session.bodyweight))
        .reduce((a, b) => (a === null ? b : a.isGreaterThan(b) ? a : b), null as null | Weight);
      if (!maxWeight) {
        continue;
      }

      // Max 1RM for this exercise in this session
      const max1RM = ex.potentialSets
        .filter((ps) => ps.set)
        .filter((ps) => ps.set!.repsCompleted)
        .map((ps) => calculateOneRepMax(ps, ex.effectiveWeight(ps, session.bodyweight)))
        .reduce((a, b) => (a === null ? b : a.isGreaterThan(b) ? a : b), null as null | Weight);
      if (!max1RM) {
        continue;
      }

      for (const set of ex.potentialSets) {
        if (!set.set) {
          continue;
        }
        exerciseStats.repsStatistics.breakdown[set.set.repsCompleted] ??= {
          numberOfSets: 0,
        };
        exerciseStats.repsStatistics.breakdown[set.set.repsCompleted]!.numberOfSets += 1;
      }

      // We'll use the last set for this
      const lastSet = ex.lastRecordedSet!;
      if (exerciseStats.latestTime.isBefore(lastSet.set!.completionDateTime)) {
        exerciseStats.latestTime = lastSet.set!.completionDateTime;
        // The name and axis as the exercise is programmed now, not how it was first logged.
        exerciseStats.exerciseName = blueprint.name;
        exerciseStats.primary = primaryAxisFor(blueprint);
      }
      exerciseStats.maxWeightStatistics.push({
        dateTime: lastSet.set!.completionDateTime,
        value: maxWeight,
      });
      exerciseStats.maxRepsStatistics.push({
        dateTime: lastSet.set!.completionDateTime,
        value: ex.potentialSets.reduce((most, ps) => Math.max(most, ps.set?.repsCompleted ?? 0), 0),
      });
      exerciseStats.max1RMStatistics.push({
        dateTime: lastSet.set!.completionDateTime,
        value: max1RM,
      });
      exerciseStats.totalVolumeStatistics.push({
        dateTime: lastSet.set!.completionDateTime,
        value: ex.potentialSets
          .filter((x) => x.set)
          .reduce(
            (accum, set) =>
              ex.effectiveWeight(set, session.bodyweight).multipliedBy(set.set!.repsCompleted).plus(accum),
            Weight.NIL,
          ),
      });
      const maxPower = ex.maxPower;
      if (maxPower !== undefined) {
        exerciseStats.maxPowerStatistics.push({
          dateTime: lastSet.set!.completionDateTime,
          value: maxPower,
        });
      }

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
          acc.load.push({
            dateTime: at,
            value: best(
              sets.map((ps) => ex.effectiveWeight(ps, session.bodyweight)),
              (a, b) => a.isGreaterThan(b),
            ),
          });
          acc.reps.push({
            dateTime: at,
            value: best(
              sets.map((ps) => ps.set!.repsCompleted),
              (a, b) => a > b,
            ),
          });
          acc.max1RM.push({
            dateTime: at,
            value: best(
              sets
                .filter((ps) => ps.set!.repsCompleted)
                .map((ps) => calculateOneRepMax(ps, ex.effectiveWeight(ps, session.bodyweight))),
              (a, b) => a.isGreaterThan(b),
            ),
          });
        }
      }
    }
  }

  // Most recently performed first, so what the user is training now heads the list.
  const exerciseStats: WeightedExerciseStatistics[] = Array.from(exerciseStatsMap.values())
    .sort((a, b) =>
      a.latestTime.isEqual(b.latestTime)
        ? a.exerciseName.localeCompare(b.exerciseName)
        : a.latestTime.isAfter(b.latestTime)
          ? -1
          : 1,
    )
    .map((ex) => {
      const maxLiftedPerSessionStatistics = toStatisticOverTime(ex.maxWeightStatistics, loadOps);
      const max1RMPerSessionStatistics = toStatisticOverTime(ex.max1RMStatistics, loadOps);
      return {
        exerciseName: ex.exerciseName,
        setsPerWeek:
          Object.values(ex.repsStatistics.breakdown).reduce((accum, entry) => accum + entry.numberOfSets, 0) /
          totalWeeks,
        primary: ex.primary,
        series: {
          load: maxLiftedPerSessionStatistics,
          reps: toStatisticOverTime(ex.maxRepsStatistics, repsOps),
        },
        maxLiftedPerSessionStatistics,
        max1RMPerSessionStatistics,
        totalVolumeStatistics: toStatisticOverTime(ex.totalVolumeStatistics, loadOps),
        maxPowerPerSessionStatistics: ex.maxPowerStatistics.length
          ? toStatisticOverTime(ex.maxPowerStatistics, powerOps)
          : undefined,
        repsStatistics: ex.repsStatistics,
        bySide: ex.sideStatistics.left.load.length ? toBySide(ex.sideStatistics) : undefined,
      } satisfies WeightedExerciseStatistics;
    });

  // --- Average session length ---
  const sessionDurations: Duration[] = [];
  for (const session of sessionsWithExercises) {
    if (session.duration) {
      sessionDurations.push(session.duration);
    }
  }
  let averageSessionLength = Duration.ZERO;
  if (sessionDurations.length > 0) {
    averageSessionLength = sessionDurations
      .reduce((a, b) => a.plus(b), Duration.ZERO)
      .dividedBy(sessionDurations.length);
  }

  // --- Heaviest lift ---
  let heaviestLift: HeaviestLift | undefined = undefined;
  for (const session of sessionsWithExercises) {
    for (const ex of session.recordedExercises) {
      if (ex instanceof RecordedCardioExercise) {
        continue;
      }
      const maxWeight = ex.potentialSets
        .filter((ps) => ps.set)
        .map((ps) => ex.effectiveWeight(ps, session.bodyweight))
        .reduce((a, b) => (a.isGreaterThan(b) ? a : b), Weight.NIL);
      if (!heaviestLift || maxWeight.isGreaterThan(heaviestLift.weight)) {
        heaviestLift = {
          exerciseName: ex.blueprint.name,
          weight: maxWeight,
        };
      }
    }
  }

  return {
    workoutsPerWeek,
    setsPerWeek,
    maxWeightLiftedInAWorkout: Weight.max(
      ...Enumerable.from(sessionStats)
        .defaultIfEmpty({
          maxValue: Weight.NIL,
          minValue: Weight.NIL,
          title: '',
          statistics: [],
        })
        .select((x) => x.maxValue)
        .toArray(),
    ).convertTo(preferredUnit),
    averageSessionLength,
    heaviestLift,
    weightedExerciseStats: exerciseStats,
    sessionStats,
    bodyweightStats,
  };
}

/**
 * The running min/max of `values` under `ops`. Zero is the "unset" sentinel for both extremes, so a
 * genuine zero is replaced by the next value: the min of [0, 5] is 5.
 */
function foldExtremes<T>(values: T[], ops: QuantityOps<T>): { min: T; max: T } {
  let max = ops.zero;
  let min = ops.zero;
  for (const value of values) {
    if (ops.isGreaterThan(value, max) || ops.equals(max, ops.zero)) max = value;
    if (ops.isGreaterThan(min, value) || ops.equals(min, ops.zero)) min = value;
  }
  return { min, max };
}

/**
 * Sort a series by time and roll up its extremes and total. Parametric over the axis's arithmetic,
 * so a rep count aggregates by the same code as a load without ever being treated as a mass.
 */
function toStatisticOverTime<T>(unsortedStats: TimeTrackedStatistic<T>[], ops: QuantityOps<T>): StatisticOverTime<T> {
  const statistics = Enumerable.from(unsortedStats)
    .orderBy((x) => x.dateTime.toString())
    .toArray();
  const { min, max } = foldExtremes(
    statistics.map((s) => s.value),
    ops,
  );
  const total = statistics.reduce((accum, stat) => ops.plus(accum, stat.value), ops.zero);
  return {
    statistics,
    currentValue: statistics.at(-1)?.value ?? ops.zero,
    totalValue: total,
    maxValue: max,
    minValue: min,
  };
}

function toBySide(
  sides: Record<
    Side,
    {
      load: OptionalTimeTrackedStatistic<Weight>[];
      reps: OptionalTimeTrackedStatistic<number>[];
      max1RM: OptionalTimeTrackedStatistic<Weight>[];
    }
  >,
): BySideStatistics {
  const sided = <T>(
    pick: (side: Side) => OptionalTimeTrackedStatistic<T>[],
    ops: QuantityOps<T>,
  ): SidedStatisticOverTime<T> => ({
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
  const { min, max } = foldExtremes(
    statistics.flatMap((s) => (s.value === undefined ? [] : [s.value])),
    ops,
  );
  return { title, statistics, maxValue: max, minValue: min };
}

/**
 * Which axis an exercise's progress is read on. Externally loaded, weight style exercises (squats)
 * return 'load'
 */
function primaryAxisFor(blueprint: ExerciseBlueprint): StatAxis {
  return blueprint.type === 'WeightedExerciseBlueprint' && blueprint.resistance === 'none' ? 'reps' : 'load';
}
