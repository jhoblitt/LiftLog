import { SidedStatisticOverTime } from '@/store/stats';
import { QuantityAxis } from '@/components/stats/quantity-axis';
import { lineGraphProps } from '@/components/stats/line-graph-props';
import { FocusedDatapointLabelComponent } from '@/components/stats/statistic-line-chart';
import { spacing, useAppTheme } from '@/hooks/useAppTheme';
import { useFormatDate } from '@/hooks/useFormatDate';
import { useTranslate } from '@tolgee/react';
import { useState } from 'react';
import { View } from 'react-native';
import { LineChart, lineDataItem } from 'react-native-gifted-charts';
import { AppText } from '@/components/foundation/app-text';

/** Left and right on one chart. A session where a side logged nothing leaves a gap in its line. */
export function SidedStatisticLineChart<T>({
  series,
  axis,
}: {
  series: SidedStatisticOverTime<T>;
  axis: QuantityAxis<T>;
}) {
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
      const label = formatDate(stat.dateTime.toLocalDate(), { day: 'numeric', month: 'short' });
      return {
        value: value!,
        label,
        focusedDataPointLabelComponent:
          value === undefined
            ? undefined
            : () => <FocusedDatapointLabelComponent value={axis.formatNumber(value)} label={label} />,
      };
    }),
  );
  const max = Math.max(axis.toNumber(series.left.maxValue), axis.toNumber(series.right.maxValue));
  const min = Math.min(axis.toNumber(series.left.minValue), axis.toNumber(series.right.minValue));
  return (
    <View onLayout={(e) => setWidth(e.nativeEvent.layout.width)} style={{ gap: spacing[2] }}>
      <LineChart
        {...lineGraphProps(colors, width, Math.max(...points.map((p) => p.length)))}
        negativeStepValue={min < 0 ? -0.2 * min : undefined!}
        showFractionalValues={false}
        dataPointLabelWidth={70}
        showReferenceLine1
        delayBeforeUnFocus={10_000}
        referenceLine1Position={max}
        showDataPointLabelOnFocus
        noOfSections={4}
        height={100}
        mostNegativeValue={min < 0 ? min : undefined!}
        yAxisOffset={min < 0 ? Math.floor(min) - 10 : Math.max(0, Math.floor(min) - 10)}
        noOfSectionsBelowXAxis={min < 0 ? 5 : 0}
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
            <AppText variant="bodyMedium">{line.label}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}
