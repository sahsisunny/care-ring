import React from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
  TextStyle,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../../theme/ThemeContext';
import { hapticService } from '../../services/HapticService';

interface SurfaceCardProps {
  children: React.ReactNode;
  style?: ViewStyle | ViewStyle[];
  onPress?: () => void;
  elevated?: boolean;
  padding?: number;
}

export const SurfaceCard: React.FC<SurfaceCardProps> = ({
  children,
  style,
  onPress,
  elevated = false,
  padding = 16,
}) => {
  const { colors, isDark } = useTheme();
  const cardStyle: ViewStyle = {
    backgroundColor: elevated ? colors.surfaceElevated : colors.card,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: 20,
    padding,
    ...(Platform.OS === 'ios'
      ? {
          shadowColor: isDark ? '#000000' : '#0B1220',
          shadowOffset: { width: 0, height: elevated ? 6 : 2 },
          shadowOpacity: isDark ? 0.25 : 0.04,
          shadowRadius: elevated ? 16 : 8,
        }
      : { elevation: elevated ? 3 : 1 }),
  };

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => {
          hapticService.light();
          onPress();
        }}
        style={[cardStyle, style]}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={[cardStyle, style]}>{children}</View>;
};

interface SectionLabelProps {
  title: string;
  rightText?: string;
  onRightPress?: () => void;
  style?: ViewStyle;
}

export const SectionLabel: React.FC<SectionLabelProps> = ({
  title,
  rightText,
  onRightPress,
  style,
}) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.sectionRow, style]}>
      <Text style={[styles.sectionTitle, { color: colors.textMuted }]}>{title}</Text>
      {rightText && onRightPress ? (
        <TouchableOpacity onPress={onRightPress} activeOpacity={0.7}>
          <Text style={[styles.sectionAction, { color: colors.primary }]}>{rightText}</Text>
        </TouchableOpacity>
      ) : rightText ? (
        <Text style={[styles.sectionAction, { color: colors.textMuted }]}>{rightText}</Text>
      ) : null}
    </View>
  );
};

interface ActionButtonProps {
  title: string;
  onPress: () => void;
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  icon?: keyof typeof Ionicons.glyphMap;
  loading?: boolean;
  disabled?: boolean;
  style?: ViewStyle;
  textStyle?: TextStyle;
  size?: 'md' | 'lg';
}

export const ActionButton: React.FC<ActionButtonProps> = ({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading = false,
  disabled = false,
  style,
  textStyle,
  size = 'lg',
}) => {
  const { colors } = useTheme();
  const isDisabled = disabled || loading;

  const bgColor =
    variant === 'primary'
      ? colors.primary
      : variant === 'danger'
      ? colors.sos
      : variant === 'secondary'
      ? colors.surfaceSubtle
      : 'transparent';

  const borderColor =
    variant === 'secondary'
      ? colors.cardBorder
      : variant === 'ghost'
      ? 'transparent'
      : 'transparent';

  const fgColor =
    variant === 'primary' || variant === 'danger'
      ? '#FFFFFF'
      : variant === 'ghost'
      ? colors.primary
      : colors.textMain;

  return (
    <TouchableOpacity
      activeOpacity={0.82}
      disabled={isDisabled}
      onPress={() => {
        hapticService.light();
        onPress();
      }}
      style={[
        styles.buttonBase,
        {
          height: size === 'lg' ? 52 : 44,
          backgroundColor: bgColor,
          borderColor,
          borderWidth: variant === 'secondary' ? 1 : 0,
          opacity: isDisabled ? 0.55 : 1,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={fgColor} />
      ) : (
        <>
          {icon && <Ionicons name={icon} size={18} color={fgColor} />}
          <Text style={[styles.buttonText, { color: fgColor }, textStyle]}>{title}</Text>
        </>
      )}
    </TouchableOpacity>
  );
};

interface StatusPillProps {
  label: string;
  tone?: 'primary' | 'success' | 'warning' | 'danger' | 'neutral' | 'cyan';
  icon?: keyof typeof Ionicons.glyphMap;
  style?: ViewStyle;
}

export const StatusPill: React.FC<StatusPillProps> = ({
  label,
  tone = 'primary',
  icon,
  style,
}) => {
  const { colors } = useTheme();
  const palette = {
    primary: { bg: colors.primaryLight, fg: colors.primary },
    success: { bg: colors.successSoft, fg: colors.success },
    warning: { bg: colors.warningSoft, fg: colors.warning },
    danger: { bg: colors.dangerSoft, fg: colors.danger },
    cyan: { bg: colors.accentCyanSoft, fg: colors.accentCyan },
    neutral: { bg: colors.surfaceSubtle, fg: colors.textMuted },
  }[tone];

  return (
    <View style={[styles.pill, { backgroundColor: palette.bg }, style]}>
      {icon && <Ionicons name={icon} size={12} color={palette.fg} />}
      <Text style={[styles.pillText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
};

interface ModalSheetHeaderProps {
  title: string;
  subtitle?: string;
  onClose: () => void;
  leftIcon?: keyof typeof Ionicons.glyphMap;
  leftIconColor?: string;
  leftIconBg?: string;
}

export const ModalSheetHeader: React.FC<ModalSheetHeaderProps> = ({
  title,
  subtitle,
  onClose,
  leftIcon,
  leftIconColor,
  leftIconBg,
}) => {
  const { colors } = useTheme();
  return (
    <View style={[styles.modalHeader, { borderBottomColor: colors.divider }]}>
      <View style={styles.modalHeaderLeft}>
        {leftIcon && (
          <View
            style={[
              styles.modalIconBox,
              { backgroundColor: leftIconBg || colors.primaryLight },
            ]}
          >
            <Ionicons name={leftIcon} size={20} color={leftIconColor || colors.primary} />
          </View>
        )}
        <View style={{ flex: 1 }}>
          <Text style={[styles.modalTitle, { color: colors.textMain }]} numberOfLines={1}>
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.modalSubtitle, { color: colors.textMuted }]} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>
      <TouchableOpacity
        onPress={() => {
          hapticService.light();
          onClose();
        }}
        style={[styles.closeBtn, { backgroundColor: colors.surfaceSubtle }]}
        accessibilityLabel="Close"
        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      >
        <Ionicons name="close" size={20} color={colors.textSecondary} />
      </TouchableOpacity>
    </View>
  );
};

const styles = StyleSheet.create({
  sectionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 20,
    marginBottom: 10,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  sectionAction: {
    fontSize: 12,
    fontWeight: '700',
  },
  buttonBase: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 16,
    paddingHorizontal: 18,
    gap: 8,
  },
  buttonText: {
    fontSize: 15,
    fontWeight: '700',
    letterSpacing: -0.1,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  pillText: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingBottom: 14,
    marginBottom: 16,
    borderBottomWidth: 1,
  },
  modalHeaderLeft: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginRight: 12,
  },
  modalIconBox: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalTitle: {
    fontSize: 18,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  modalSubtitle: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 2,
  },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

