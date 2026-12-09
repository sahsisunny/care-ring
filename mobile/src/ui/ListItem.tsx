import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import { hapticService } from '../services/HapticService';
import { Icon, IconName } from './Icon';

export interface ListItemProps {
  title: string;
  subtitle?: string;
  leading?: React.ReactNode;
  leadingIcon?: IconName;
  leadingIconColor?: string;
  trailing?: React.ReactNode;
  showChevron?: boolean;
  onPress?: () => void;
  destructive?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  accessibilityLabel?: string;
}

export const ListItem: React.FC<ListItemProps> = ({
  title,
  subtitle,
  leading,
  leadingIcon,
  leadingIconColor,
  trailing,
  showChevron = false,
  onPress,
  destructive = false,
  disabled = false,
  style,
  accessibilityLabel,
}) => {
  const { colors, simpleMode } = useTheme();
  const titleColor = destructive ? colors.danger : colors.textMain;

  const content = (
    <View
      style={[
        styles.row,
        {
          minHeight: simpleMode ? 64 : 56,
          opacity: disabled ? 0.5 : 1,
        },
        style,
      ]}
    >
      {leading ? (
        <View style={styles.leading}>{leading}</View>
      ) : leadingIcon ? (
        <View
          style={[
            styles.iconWrap,
            {
              backgroundColor: destructive
                ? colors.dangerSoft
                : colors.surfaceSubtle,
            },
          ]}
        >
          <Icon
            name={leadingIcon}
            size={20}
            color={
              destructive
                ? colors.danger
                : leadingIconColor || colors.primary
            }
          />
        </View>
      ) : null}

      <View style={styles.textCol}>
        <Text
          maxFontSizeMultiplier={2}
          style={[
            styles.title,
            { color: titleColor, fontSize: simpleMode ? 17 : 15 },
          ]}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            maxFontSizeMultiplier={2}
            style={[
              styles.subtitle,
              { color: colors.textMuted, fontSize: simpleMode ? 14 : 13 },
            ]}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>

      {trailing ? <View style={styles.trailing}>{trailing}</View> : null}
      {showChevron && onPress ? (
        <Icon name="chevron-right" size={18} color={colors.textMuted} />
      ) : null}
    </View>
  );

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.75}
        disabled={disabled}
        onPress={() => {
          hapticService.light();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel || (subtitle ? `${title}, ${subtitle}` : title)}
        accessibilityState={{ disabled }}
      >
        {content}
      </TouchableOpacity>
    );
  }

  return content;
};

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: Spacing.sm,
    paddingHorizontal: Spacing.xs,
    gap: Spacing.md,
    minHeight: MIN_TOUCH_TARGET,
  },
  leading: {
    alignItems: 'center',
    justifyContent: 'center',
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
  subtitle: {
    lineHeight: 18,
  },
  trailing: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
});

