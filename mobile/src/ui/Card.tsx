import React from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  ViewStyle,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Shadows, Spacing } from '../theme/layout';
import { hapticService } from '../services/HapticService';

export interface CardProps {
  children: React.ReactNode;
  onPress?: () => void;
  elevated?: boolean;
  padding?: number;
  style?: ViewStyle | ViewStyle[];
  accessibilityLabel?: string;
}

export const Card: React.FC<CardProps> = ({
  children,
  onPress,
  elevated = false,
  padding = Spacing.base,
  style,
  accessibilityLabel,
}) => {
  const { colors } = useTheme();
  const baseStyle: ViewStyle = {
    backgroundColor: elevated ? colors.surfaceElevated : colors.card,
    borderColor: colors.cardBorder,
    borderWidth: 1,
    borderRadius: BorderRadius.card,
    padding,
    ...(elevated ? Shadows.floating : Shadows.card),
  };

  if (onPress) {
    return (
      <TouchableOpacity
        activeOpacity={0.78}
        onPress={() => {
          hapticService.light();
          onPress();
        }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        style={[baseStyle, style]}
      >
        {children}
      </TouchableOpacity>
    );
  }

  return <View style={[baseStyle, style]}>{children}</View>;
};

