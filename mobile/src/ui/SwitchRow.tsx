import React from 'react';
import { View, Text, Switch, StyleSheet, ViewStyle } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import { hapticService } from '../services/HapticService';
import { Icon, IconName } from './Icon';

export interface SwitchRowProps {
  title: string;
  description?: string;
  value: boolean;
  onValueChange: (val: boolean) => void;
  icon?: IconName;
  disabled?: boolean;
  style?: ViewStyle;
}

export const SwitchRow: React.FC<SwitchRowProps> = ({
  title,
  description,
  value,
  onValueChange,
  icon,
  disabled = false,
  style,
}) => {
  const { colors, simpleMode } = useTheme();

  return (
    <View
      style={[
        styles.row,
        { minHeight: simpleMode ? 64 : 56, opacity: disabled ? 0.5 : 1 },
        style,
      ]}
      accessible={true}
      accessibilityRole="switch"
      accessibilityLabel={description ? `${title}. ${description}` : title}
      accessibilityState={{ checked: value, disabled }}
    >
      {icon ? (
        <View style={[styles.iconWrap, { backgroundColor: colors.surfaceSubtle }]}>
          <Icon name={icon} size={20} color={colors.primary} />
        </View>
      ) : null}

      <View style={styles.textCol}>
        <Text
          maxFontSizeMultiplier={2}
          style={[styles.title, { color: colors.textMain, fontSize: simpleMode ? 17 : 15 }]}
        >
          {title}
        </Text>
        {description ? (
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.desc, { color: colors.textMuted, fontSize: simpleMode ? 14 : 13 }]}
          >
            {description}
          </Text>
        ) : null}
      </View>

      <Switch
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          hapticService.light();
          onValueChange(next);
        }}
        trackColor={{ false: colors.cardBorder, true: colors.primary }}
        thumbColor="#FFFFFF"
      />
    </View>
  );
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    gap: Spacing.md,
    minHeight: MIN_TOUCH_TARGET,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  title: {
    fontWeight: '600',
  },
  desc: {
    lineHeight: 18,
  },
});

