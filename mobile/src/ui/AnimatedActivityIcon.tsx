import React, { useEffect, useRef } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { Icon } from './Icon';

export interface AnimatedActivityIconProps {
  activityType?: string | null;
  isMoving?: boolean;
  isHome?: boolean;
  size?: number;
  color?: string;
}

export const AnimatedActivityIcon: React.FC<AnimatedActivityIconProps> = React.memo(({
  activityType,
  isMoving = false,
  isHome = false,
  size = 14,
  color,
}) => {
  const { colors, reduceMotion } = useTheme();
  const anim = useRef(new Animated.Value(0)).current;

  const act = (activityType || '').toLowerCase();
  const isDriving = act === 'driving' || act === 'high_speed';
  const isRiding = act === 'riding';
  const isCycling = act === 'cycling';
  const isWalking = act === 'walking';
  const isRunning = act === 'running';

  const emoji = isDriving
    ? '🚗'
    : isRiding
    ? '🏍️'
    : isCycling
    ? '🚴'
    : isRunning
    ? '🏃'
    : isWalking
    ? '🚶'
    : isMoving
    ? '🚗'
    : null;

  useEffect(() => {
    if (!isMoving || reduceMotion) {
      anim.setValue(0);
      return;
    }

    const duration = isRunning
      ? 360
      : isWalking
      ? 580
      : isCycling
      ? 620
      : isRiding
      ? 520
      : 720;

    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(anim, {
          toValue: 1,
          duration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: Platform.OS !== 'web',
        }),
        Animated.timing(anim, {
          toValue: 0,
          duration,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: Platform.OS !== 'web',
        }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [isMoving, isRunning, isWalking, isCycling, isRiding, isDriving, reduceMotion, anim]);

  if (!isMoving || !emoji) {
    return (
      <View>
        <Icon
          name={isHome ? 'home' : 'map-pin'}
          size={size}
          color={color || colors.primary}
        />
      </View>
    );
  }

  const fontSize = Math.max(12, Math.round(size * 1.05));

  if (reduceMotion) {
    return (
      <View>
        <Text style={{ fontSize, lineHeight: fontSize + 3 }}>{emoji}</Text>
      </View>
    );
  }

  let transform: any[] = [];

  if (isRunning) {
    // Fast energetic hop + forward lean
    transform = [
      { translateY: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [2, -3, 2] }) },
      { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-1, 2.5] }) },
      { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '8deg'] }) },
    ];
  } else if (isWalking) {
    // Gentle left-right step sway + light step lift
    transform = [
      { translateY: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, -1.5, 1] }) },
      { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['-6deg', '6deg'] }) },
    ];
  } else if (isCycling) {
    // Smooth pedal tilt + forward glide
    transform = [
      { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-2, 2.5] }) },
      { translateY: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.5, -1, 0.5] }) },
      { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['-4deg', '4deg'] }) },
    ];
  } else if (isRiding) {
    // Motorcycle lean + brisk cruise
    transform = [
      { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-2, 3] }) },
      { rotate: anim.interpolate({ inputRange: [0, 1], outputRange: ['-5deg', '5deg'] }) },
      { scale: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.97, 1.06, 0.97] }) },
    ];
  } else {
    // Driving: smooth highway cruise + subtle suspension hum
    transform = [
      { translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-2.5, 2.5] }) },
      { translateY: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.5, -0.8, 0.5] }) },
      { scale: anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.98, 1.05, 0.98] }) },
    ];
  }

  return (
    <Animated.View style={{ transform }}>
      <Text style={{ fontSize, lineHeight: fontSize + 3 }}>{emoji}</Text>
    </Animated.View>
  );
});
