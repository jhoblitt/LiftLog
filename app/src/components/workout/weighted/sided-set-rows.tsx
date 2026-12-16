import { Side, Sides } from '@/models/blueprint-models';
import { RecordedWeightedExercise } from '@/models/session-models';
import { spacing } from '@/hooks/useAppTheme';
import { useTranslate } from '@tolgee/react';
import { ReactNode } from 'react';
import { View } from 'react-native';
import { AppText } from '@/components/foundation/app-text';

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
export function SidedSetRows({
  exercise,
  renderSet,
  gap = spacing[2],
  justifyContent = 'flex-start',
}: SidedSetRowsProps) {
  const { t } = useTranslate();
  const rowStyle = { flexDirection: 'row', flexWrap: 'wrap', gap, justifyContent } as const;
  if (!exercise.blueprint.unilateral) {
    return <View style={rowStyle}>{exercise.potentialSets.map((_, index) => renderSet(index))}</View>;
  }
  const label = (side: Side) => t(side === 'left' ? 'exercise.side.left.short' : 'exercise.side.right.short');
  return (
    <View style={{ gap }}>
      {Sides.map((side) => (
        <View key={side} testID={`set-row-${side}`} style={{ flexDirection: 'row', alignItems: 'center', gap }}>
          <AppText variant="labelLarge" color="onSurfaceVariant" style={{ minWidth: spacing[4] }}>
            {label(side)}
          </AppText>
          <View style={{ ...rowStyle, flex: 1 }}>{exercise.indicesOn(side).map((index) => renderSet(index))}</View>
        </View>
      ))}
    </View>
  );
}
