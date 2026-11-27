import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Line, Rect } from 'react-native-svg';
import { useTheme } from '../../theme/ThemeProvider';
import { HINT_MESSAGES, type CaptureHint } from '../../cv/detection';

/**
 * The guide drawn over the camera preview.
 *
 * When the sheet's corners have been found they are drawn as a highlighted
 * quadrilateral; until then a static frame guides the user.
 */
export function GuidanceOverlay({
  corners,
  frameWidth,
  frameHeight,
  viewWidth,
  viewHeight,
  tone,
}: {
  /** The detected corners, in frame pixel coordinates. */
  corners: Array<{ x: number; y: number }> | null;
  /** The size of the frame the corners were measured in. */
  frameWidth: number;
  frameHeight: number;
  viewWidth: number;
  viewHeight: number;
  /** The colour of the guide, which follows the current guidance. */
  tone?: string;
}): React.JSX.Element {
  const { colors } = useTheme();
  const accent = tone ?? colors.primaryLight;

  const scaleX = frameWidth > 0 && viewWidth > 0 ? viewWidth / frameWidth : 0;
  const scaleY = frameHeight > 0 && viewHeight > 0 ? viewHeight / frameHeight : 0;

  // The corners come from the luminance plane, whose origin is the top
  // left of the sensor. The preview may be cropped differently, so the
  // vertical position is nudged to match what the user sees.
  const points = corners
    ? corners.map((corner) => ({
        x: corner.x * scaleX,
        y: corner.y * scaleY,
      }))
    : null;

  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg width={viewWidth} height={viewHeight}>
        <Rect
          x={0}
          y={0}
          width={viewWidth}
          height={viewHeight}
          fill="rgba(5, 4, 10, 0.18)"
        />

        {points ? (
          <>
            <Line
              x1={points[0]?.x}
              y1={points[0]?.y}
              x2={points[1]?.x}
              y2={points[1]?.y}
              stroke={accent}
              strokeWidth={2}
              strokeOpacity={0.85}
            />
            <Line
              x1={points[1]?.x}
              y1={points[1]?.y}
              x2={points[2]?.x}
              y2={points[2]?.y}
              stroke={accent}
              strokeWidth={2}
              strokeOpacity={0.85}
            />
            <Line
              x1={points[2]?.x}
              y1={points[2]?.y}
              x2={points[3]?.x}
              y2={points[3]?.y}
              stroke={accent}
              strokeWidth={2}
              strokeOpacity={0.85}
            />
            <Line
              x1={points[3]?.x}
              y1={points[3]?.y}
              x2={points[0]?.x}
              y2={points[0]?.y}
              stroke={accent}
              strokeWidth={2}
              strokeOpacity={0.85}
            />
            {points.map((point, index) => (
              <Circle
                key={`corner-${index}`}
                cx={point.x}
                cy={point.y}
                r={7}
                fill={accent}
              />
            ))}
          </>
        ) : (
          <StaticGuide width={viewWidth} height={viewHeight} />
        )}
      </Svg>
    </View>
  );
}

/**
 * The static framing guide shown before the sheet has been located.
 */
function StaticGuide({
  width,
  height,
}: {
  width: number;
  height: number;
}): React.JSX.Element {
  const { colors } = useTheme();

  const boxWidth = Math.min(width * 0.82, 320);
  const boxHeight = Math.min(height * 0.62, 440);
  const left = (width - boxWidth) / 2;
  const top = (height - boxHeight) / 2;
  const arm = 28;

  return (
    <>
      <Rect
        x={left}
        y={top}
        width={boxWidth}
        height={boxHeight}
        rx={20}
        stroke={colors.borderStrong}
        strokeWidth={1.5}
        strokeDasharray="8 8"
        fill="none"
      />

      <Line x1={left} y1={top + arm} x2={left} y2={top} stroke={colors.primaryLight} strokeWidth={3} />
      <Line x1={left} y1={top} x2={left + arm} y2={top} stroke={colors.primaryLight} strokeWidth={3} />

      <Line
        x1={left + boxWidth - arm}
        y1={top}
        x2={left + boxWidth}
        y2={top}
        stroke={colors.primaryLight}
        strokeWidth={3}
      />
      <Line
        x1={left + boxWidth}
        y1={top}
        x2={left + boxWidth}
        y2={top + arm}
        stroke={colors.primaryLight}
        strokeWidth={3}
      />

      <Line
        x1={left}
        y1={top + boxHeight - arm}
        x2={left}
        y2={top + boxHeight}
        stroke={colors.primaryLight}
        strokeWidth={3}
      />
      <Line
        x1={left}
        y1={top + boxHeight}
        x2={left + arm}
        y2={top + boxHeight}
        stroke={colors.primaryLight}
        strokeWidth={3}
      />

      <Line
        x1={left + boxWidth - arm}
        y1={top + boxHeight}
        x2={left + boxWidth}
        y2={top + boxHeight}
        stroke={colors.primaryLight}
        strokeWidth={3}
      />
      <Line
        x1={left + boxWidth}
        y1={top + boxHeight - arm}
        x2={left + boxWidth}
        y2={top + boxHeight}
        stroke={colors.primaryLight}
        strokeWidth={3}
      />
    </>
  );
}

/**
 * The status pill that tells the user what to do next.
 */
export function CaptureStatusPill({
  hint,
  capturing,
}: {
  hint: CaptureHint;
  capturing?: boolean;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  const tone =
    hint === 'ready'
      ? colors.success
      : hint === 'hold_steady' || hint === 'improve_lighting'
        ? colors.warning
        : colors.info;

  const label = capturing ? 'Capturing' : HINT_MESSAGES[hint];

  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        gap: spacing.sm,
        alignSelf: 'center',
        paddingHorizontal: spacing.lg,
        paddingVertical: spacing.sm,
        borderRadius: radii.pill,
        backgroundColor: colors.surface,
        borderWidth: 1,
        borderColor: colors.border,
      }}
    >
      <View
        style={{
          width: 9,
          height: 9,
          borderRadius: 5,
          backgroundColor: tone,
        }}
      />
      <Text style={[typography.captionStrong, { color: colors.text }]}>{label}</Text>
    </View>
  );
}
