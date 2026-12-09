import React from 'react';
import { View, TouchableOpacity, Text, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import { hapticService } from '../services/HapticService';

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
}

export interface SegmentedControlProps<T extends string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  style?: ViewStyle;
}

export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  style,
}: SegmentedControlProps<T>) {
  const { colors, simpleMode } = useTheme();

  return (
    <View
      style={[
        styles.container,
        {
          backgroundColor: colors.surfaceSubtle,
          borderColor: colors.cardBorder,
        },
        style,
      ]}
      accessibilityRole="tablist"
    >
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <TouchableOpacity
            key={opt.value}
            activeOpacity={0.78}
            onPress={() => {
              if (!selected) {
                hapticService.light();
                onChange(opt.value);
              }
            }}
            accessibilityRole="tab"
            accessibilityLabel={opt.label}
            accessibilityState={{ selected }}
            style={[
              styles.option,
              {
                minHeight: MIN_TOUCH_TARGET - 6,
                backgroundColor: selected ? colors.card : 'transparent',
                borderColor: selected ? colors.cardBorder : 'transparent',
              },
            ]}
          >
            <Text
              maxFontSizeMultiplier={1.8}
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: selected ? colors.primary : colors.textMuted,
                  fontWeight: selected ? '700' : '600',
                  fontSize: simpleMode ? 15 : 13,
                },
              ]}
            >
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    borderRadius: BorderRadius.pill,
    borderWidth: 1,
    padding: 4,
    gap: 4,
  },
  option: {
    flex: 1,
    borderRadius: BorderRadius.xs,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.xs,
  },
  label: {
    textAlign: 'center',
  },
});

