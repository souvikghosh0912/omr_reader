import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeProvider';
import { ModalSheet } from '../../components/Feedback';

/**
 * Lets the user pick the option for one question.
 *
 * It is used by the scan confirmation screen so that any answer the
 * recognition got wrong can be corrected before the evaluation.
 */
export function OptionPicker({
  visible,
  questionNumber,
  options,
  selectedOption,
  onSelect,
  onClose,
}: {
  visible: boolean;
  questionNumber: number | null;
  options: string[];
  selectedOption: string | null;
  onSelect: (option: string | null) => void;
  onClose: () => void;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <ModalSheet visible={visible} onClose={onClose} title={`Question ${questionNumber ?? ''}`}>
      <View style={{ gap: spacing.sm }}>
        {options.map((option) => {
          const selected = selectedOption === option;

          return (
            <Pressable
              key={option}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              accessibilityLabel={`Option ${option}`}
              testID={`option-${option}`}
              onPress={() => onSelect(option)}
              style={({ pressed }) => ({
                flexDirection: 'row',
                alignItems: 'center',
                justifyContent: 'space-between',
                paddingVertical: spacing.lg,
                paddingHorizontal: spacing.lg,
                borderRadius: radii.md,
                borderWidth: 1,
                borderColor: selected ? colors.primary : colors.border,
                backgroundColor: selected ? 'rgba(139, 92, 246, 0.14)' : colors.surfaceMuted,
                opacity: pressed ? 0.8 : 1,
              })}
            >
              <Text style={[typography.title3, { color: colors.text }]}>{option}</Text>
              {selected ? (
                <View
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: 11,
                    backgroundColor: colors.primary,
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Text style={{ color: colors.onPrimary, fontSize: 13, fontWeight: '700' }}>✓</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}

        <Pressable
          accessibilityRole="radio"
          accessibilityState={{ selected: selectedOption === null }}
          accessibilityLabel="Mark as unanswered"
          testID="option-unanswered"
          onPress={() => onSelect(null)}
          style={({ pressed }) => ({
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingVertical: spacing.lg,
            paddingHorizontal: spacing.lg,
            borderRadius: radii.md,
            borderWidth: 1,
            borderColor: selectedOption === null ? colors.warning : colors.border,
            backgroundColor: colors.surfaceMuted,
            opacity: pressed ? 0.8 : 1,
          })}
        >
          <Text style={[typography.bodyStrong, { color: colors.textSecondary }]}>
            Mark as unanswered
          </Text>
          <View style={[StyleSheet.absoluteFill, { opacity: 0 }]} />
        </Pressable>
      </View>
    </ModalSheet>
  );
}
