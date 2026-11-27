import React from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type KeyboardTypeOptions,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeProvider';

/**
 * A labelled text field.
 */
export function TextField({
  label,
  error,
  hint,
  containerStyle,
  style,
  testID,
  ...inputProps
}: {
  label?: string;
  error?: string | null;
  hint?: string | null;
  containerStyle?: StyleProp<ViewStyle>;
  style?: StyleProp<ViewStyle>;
  testID?: string;
} & TextInputProps): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();
  const [focused, setFocused] = React.useState(false);

  return (
    <View style={[{ gap: spacing.xs }, containerStyle]}>
      {label ? (
        <Text style={[typography.captionStrong, { color: colors.textSecondary }]}>{label}</Text>
      ) : null}

      <TextInput
        testID={testID}
        placeholderTextColor={colors.textTertiary}
        {...inputProps}
        onFocus={(event) => {
          setFocused(true);
          inputProps.onFocus?.(event);
        }}
        onBlur={(event) => {
          setFocused(false);
          inputProps.onBlur?.(event);
        }}
        style={[
          {
            backgroundColor: colors.surfaceMuted,
            borderRadius: radii.md,
            borderWidth: 1,
            borderColor: error ? colors.danger : focused ? colors.primary : colors.border,
            paddingHorizontal: spacing.lg,
            paddingVertical: spacing.md,
            color: colors.text,
            fontSize: 15,
            minHeight: 48,
          },
          style,
        ]}
      />

      {error ? (
        <Text style={[typography.caption, { color: colors.danger }]}>{error}</Text>
      ) : hint ? (
        <Text style={[typography.caption, { color: colors.textTertiary }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

/**
 * A search field with a leading icon slot.
 */
export function SearchField({
  value,
  onChangeText,
  placeholder = 'Search…',
  onClear,
  onSubmitEditing,
  style,
  testID,
}: {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  onClear?: () => void;
  onSubmitEditing?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}): React.JSX.Element {
  const { colors, radii, spacing, typography } = useTheme();

  return (
    <View
      style={[
        {
          flexDirection: 'row',
          alignItems: 'center',
          backgroundColor: colors.surface,
          borderRadius: radii.md,
          borderWidth: StyleSheet.hairlineWidth,
          borderColor: colors.border,
          paddingHorizontal: spacing.lg,
          height: 46,
          gap: spacing.sm,
        },
        style,
      ]}
    >
      <View
        style={{
          width: 14,
          height: 14,
          borderRadius: 7,
          borderWidth: 1.6,
          borderColor: colors.textTertiary,
        }}
      />
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={colors.textTertiary}
        autoCorrect={false}
        onSubmitEditing={onSubmitEditing}
        returnKeyType="search"
        style={[
          {
            flex: 1,
            color: colors.text,
            fontSize: 15,
            paddingVertical: 0,
          },
        ]}
      />
      {value.length > 0 && onClear ? (
        <Text
          onPress={onClear}
          accessibilityRole="button"
          accessibilityLabel="Clear the search"
          style={[typography.captionStrong, { color: colors.primaryLight }]}
        >
          Clear
        </Text>
      ) : null}
    </View>
  );
}

/**
 * A numeric field that only accepts whole numbers.
 */
export function NumberField({
  label,
  value,
  onChangeText,
  error,
  hint,
  ...props
}: {
  label?: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string | null;
  hint?: string | null;
} & Omit<TextInputProps, 'value' | 'onChangeText' | 'keyboardType'>): React.JSX.Element {
  return (
    <TextField
      {...props}
      label={label}
      error={error}
      hint={hint}
      value={value}
      onChangeText={(next) => onChangeText(next.replace(/[^0-9]/g, ''))}
      keyboardType={'number-pad' as KeyboardTypeOptions}
      inputMode="numeric"
    />
  );
}
