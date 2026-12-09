import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Spacing } from '../theme/layout';
import { Icon } from './Icon';
import { Button } from './Button';

export interface ErrorStateProps {
  title: string;
  body: string;
  retryLabel?: string;
  onRetry?: () => void;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  title,
  body,
  retryLabel = 'Try again',
  onRetry,
}) => {
  const { colors, simpleMode } = useTheme();

  return (
    <View style={styles.container} accessibilityRole="alert">
      <View style={[styles.iconCircle, { backgroundColor: colors.dangerSoft }]}>
        <Icon name="alert-circle" size={28} color={colors.danger} />
      </View>
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.title, { color: colors.textMain, fontSize: simpleMode ? 20 : 18 }]}
      >
        {title}
      </Text>
      <Text
        maxFontSizeMultiplier={2}
        style={[styles.body, { color: colors.textMuted, fontSize: simpleMode ? 16 : 14 }]}
      >
        {body}
      </Text>
      {onRetry ? (
        <Button
          title={retryLabel}
          icon="refresh-cw"
          variant="secondary"
          onPress={onRetry}
          style={styles.cta}
        />
      ) : null}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing.xxl,
    paddingHorizontal: Spacing.xl,
    gap: Spacing.sm,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.xs,
  },
  title: {
    fontWeight: '700',
    textAlign: 'center',
  },
  body: {
    textAlign: 'center',
    lineHeight: 20,
    maxWidth: 300,
  },
  cta: {
    marginTop: Spacing.sm,
  },
});

