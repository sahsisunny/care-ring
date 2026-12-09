import React from 'react';
import { View, Text, StyleSheet, Image } from 'react-native';
import { getAvatarColor } from '../theme/colors';
import { useTheme } from '../theme/ThemeContext';
import { getMemberInitials } from '../models/Member';
import { Icon } from './Icon';

export type AvatarStatusTone = 'moving' | 'stationary' | 'ghost' | 'offline';

export interface AvatarProps {
  name: string;
  avatarUrl?: string | null;
  size?: number;
  statusTone?: AvatarStatusTone;
  borderWidth?: number;
  borderColor?: string;
  showBattery?: boolean;
  batteryLevel?: number | null;
  isCharging?: boolean;
  showOnlineDot?: boolean;
  isOnline?: boolean;
  statusBorderColor?: string;
  dotPosition?: 'top-right' | 'bottom-right';
}

export const Avatar: React.FC<AvatarProps> = React.memo(({
  name,
  avatarUrl,
  size = 48,
  statusTone,
  borderWidth = 0,
  borderColor = 'transparent',
  showBattery = false,
  batteryLevel,
  isCharging = false,
  showOnlineDot = false,
  isOnline = true,
  statusBorderColor,
  dotPosition = 'bottom-right',
}) => {
  const { colors } = useTheme();
  const initials = getMemberInitials(name);
  const bgColor = getAvatarColor(name);
  const fontSize = Math.max(13, Math.round(size * 0.4));

  const ringColor =
    statusTone === 'moving'
      ? colors.moving
      : statusTone === 'ghost'
      ? colors.accent
      : statusTone === 'offline'
      ? colors.offline
      : statusTone === 'stationary'
      ? colors.primary
      : borderColor;

  const effectiveBorderWidth = statusTone ? Math.max(2.5, borderWidth) : borderWidth;

  const getBatteryColor = (level?: number | null, charging?: boolean) => {
    if (charging) return colors.batteryCharging;
    if (level === undefined || level === null) return colors.textMuted;
    if (level <= 20) return colors.batteryLow;
    if (level <= 50) return colors.batteryMed;
    return colors.batteryHigh;
  };

  const dotSize = Math.max(12, Math.min(18, Math.round(size * 0.24)));
  const dotBorderWidth = Math.max(2, Math.round(dotSize * 0.16));
  const activeBorderColor = statusBorderColor || colors.card;
  const [imgError, setImgError] = React.useState(false);

  React.useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  return (
    <View
      style={{ width: size, height: size }}
      accessible={true}
      accessibilityLabel={`${name}${showBattery && batteryLevel != null ? `, battery ${batteryLevel}%${isCharging ? ', charging' : ''}` : ''}`}
    >
      <View
        style={[
          styles.container,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            borderWidth: effectiveBorderWidth,
            borderColor: ringColor,
            backgroundColor: avatarUrl && !imgError ? colors.surfaceSubtle : bgColor,
          },
        ]}
      >
        {avatarUrl && avatarUrl.trim().length > 0 && !imgError ? (
          <Image
            source={{ uri: avatarUrl }}
            style={styles.image}
            resizeMode="cover"
            onError={() => setImgError(true)}
          />
        ) : (
          <Text maxFontSizeMultiplier={1.5} style={[styles.initials, { fontSize }]}>
            {initials}
          </Text>
        )}
      </View>

      {showOnlineDot && (
        <View
          style={[
            styles.onlineDot,
            {
              width: dotSize,
              height: dotSize,
              borderRadius: dotSize / 2,
              borderWidth: dotBorderWidth,
              borderColor: activeBorderColor,
              backgroundColor: isOnline ? colors.success : colors.offline,
              right: 0,
              ...(dotPosition === 'top-right' ? { top: 0 } : { bottom: 0 }),
            },
          ]}
        />
      )}

      {showBattery && batteryLevel !== undefined && batteryLevel !== null && (
        <View
          style={[
            styles.batteryPill,
            {
              backgroundColor: colors.card,
              borderColor: colors.cardBorder,
            },
          ]}
        >
          <Icon
            name={isCharging ? 'zap' : 'battery'}
            size={10}
            color={getBatteryColor(batteryLevel, isCharging)}
          />
          <Text
            maxFontSizeMultiplier={1.3}
            style={[styles.batteryText, { color: colors.textMain }]}
          >
            {batteryLevel}%
          </Text>
        </View>
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  initials: {
    color: '#FFFFFF',
    fontWeight: '700',
    letterSpacing: 0.4,
  },
  onlineDot: {
    position: 'absolute',
  },
  batteryPill: {
    position: 'absolute',
    bottom: -4,
    left: -6,
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 10,
    paddingHorizontal: 5,
    paddingVertical: 1.5,
    borderWidth: 1,
    gap: 2,
  },
  batteryText: {
    fontSize: 9.5,
    fontWeight: '700',
  },
});

