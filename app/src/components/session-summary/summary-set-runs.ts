import { RepsStripSet } from '@/components/workout/reps-strip';
import { formatRepsTarget, Side, Sides } from '@/models/blueprint-models';
import { RecordedWeightedExercise } from '@/models/session-models';
import { Weight } from '@/models/weight';
import { consecutiveRuns } from '@/utils/consecutive-runs';

export type SummarySetRun = { weight: Weight; sets: RepsStripSet[]; side?: Side };

/** A split exercise groups each side on its own, left then right, so alternating sides never break a run. */
export function summarySetRuns(
  exercise: RecordedWeightedExercise,
  options: { isFilled: boolean; groupByWeight: boolean },
): SummarySetRun[] {
  const split = exercise.potentialSets.some((set) => set.side !== undefined);
  if (!split) {
    return runsOf(
      exercise,
      exercise.potentialSets.map((_, index) => index),
      options,
      undefined,
    );
  }
  return Sides.flatMap((side) => runsOf(exercise, exercise.indicesOn(side), options, side));
}

function runsOf(
  exercise: RecordedWeightedExercise,
  indices: number[],
  options: { isFilled: boolean; groupByWeight: boolean },
  side: Side | undefined,
): SummarySetRun[] {
  const sets = indices.flatMap((index) => {
    const potentialSet = exercise.potentialSets[index]!;
    if (potentialSet.set) {
      return [{ weight: potentialSet.weight, label: potentialSet.set.repsCompleted.toString(), isDone: true }];
    }
    if (options.isFilled) {
      return [];
    }
    return [{ weight: potentialSet.weight, label: formatRepsTarget(exercise.repsTargetForSet(index)), isDone: false }];
  });

  return consecutiveRuns(sets, (previous, next) => !options.groupByWeight || previous.weight.equals(next.weight)).map(
    (run) => ({
      weight: run[0]!.weight,
      sets: run.map(({ label, isDone }) => ({ label, isDone })),
      ...(side ? { side } : {}),
    }),
  );
}
