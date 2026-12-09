import React, { useRef, useEffect, useState, useCallback } from 'react';
import {
  View,
  Animated,
  PanResponder,
  StyleSheet,
  Dimensions,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Shadows, Spacing } from '../theme/layout';
import { Icon } from './Icon';

export type SnapPoint = 'peek' | 'half' | 'full';

export interface BottomSheetProps {
  children: React.ReactNode;
  peekHeight?: number;
  halfHeight?: number;
  fullHeight?: number;
  initialSnap?: SnapPoint;
  snapPoint?: SnapPoint;
  onSnapChange?: (snap: SnapPoint) => void;
  header?: React.ReactNode;
  allowOverflow?: boolean;
}

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export const BottomSheet: React.FC<BottomSheetProps> = ({
  children,
  peekHeight = 112,
  halfHeight = Math.round(SCREEN_HEIGHT * 0.44),
  fullHeight = Math.round(SCREEN_HEIGHT * 0.78),
  initialSnap = 'peek',
  snapPoint: controlledSnap,
  onSnapChange,
  header,
  allowOverflow = false,
}) => {
  const { colors, reduceMotion } = useTheme();
  const [internalSnap, setInternalSnap] = useState<SnapPoint>(initialSnap);
  const currentSnap = controlledSnap ?? internalSnap;

  const snapOffsets = React.useMemo(
    () => ({
      full: 0,
      half: Math.max(0, fullHeight - halfHeight),
      peek: Math.max(0, fullHeight - peekHeight),
    }),
    [fullHeight, halfHeight, peekHeight]
  );

  const translateY = useRef(new Animated.Value(snapOffsets[currentSnap])).current;
  const currentOffsetRef = useRef(snapOffsets[currentSnap]);

  const animateTo = useCallback(
    (target: SnapPoint) => {
      setInternalSnap(target);
      onSnapChange?.(target);
      const toValue = snapOffsets[target];
      currentOffsetRef.current = toValue;

      if (reduceMotion) {
        translateY.setValue(toValue);
        return;
      }

      Animated.timing(translateY, {
        toValue,
        duration: 220,
        useNativeDriver: Platform.OS !== 'web',
      }).start();
    },
    [onSnapChange, reduceMotion, snapOffsets, translateY]
  );

  useEffect(() => {
    if (controlledSnap !== undefined) {
      animateTo(controlledSnap);
    }
  }, [controlledSnap, animateTo]);

  const panResponder = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, gesture) =>
        Math.abs(gesture.dy) > 8 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderGrant: () => {
        translateY.stopAnimation((val) => {
          currentOffsetRef.current = val;
        });
      },
      onPanResponderMove: (_, gesture) => {
        const next = Math.max(
          snapOffsets.full,
          Math.min(snapOffsets.peek, currentOffsetRef.current + gesture.dy)
        );
        translateY.setValue(next);
      },
      onPanResponderRelease: (_, gesture) => {
        const endY = currentOffsetRef.current + gesture.dy + gesture.vy * 45;
        const points: Array<{ key: SnapPoint; y: number }> = [
          { key: 'full', y: snapOffsets.full },
          { key: 'half', y: snapOffsets.half },
          { key: 'peek', y: snapOffsets.peek },
        ];
        points.sort((a, b) => Math.abs(a.y - endY) - Math.abs(b.y - endY));
        animateTo(points[0].key);
      },
    })
  ).current;

  const cycleSnap = () => {
    if (currentSnap === 'peek') animateTo('half');
    else if (currentSnap === 'half') animateTo('full');
    else animateTo('peek');
  };

  return (
    <Animated.View
      style={[
        styles.sheet,
        {
          height: fullHeight,
          backgroundColor: colors.card,
          borderColor: colors.cardBorder,
          overflow: allowOverflow ? 'visible' : 'hidden',
          transform: [{ translateY }],
        },
        Shadows.floating,
      ]}
    >
      <View {...panResponder.panHandlers} style={[styles.handleArea, allowOverflow && styles.handleAreaCompact]}>
        {!allowOverflow ? (
          <TouchableOpacity
            onPress={cycleSnap}
            accessibilityRole="button"
            accessibilityLabel={
              currentSnap === 'full' ? 'Collapse panel' : 'Expand panel'
            }
            style={styles.handleHit}
          >
            <View style={[styles.handleBar, { backgroundColor: colors.divider }]} />
          </TouchableOpacity>
        ) : null}
        {header}
      </View>

      <View style={styles.body}>{children}</View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    borderTopLeftRadius: BorderRadius.sheet,
    borderTopRightRadius: BorderRadius.sheet,
    borderWidth: 1,
    borderBottomWidth: 0,
    overflow: 'hidden',
  },
  handleArea: {
    paddingTop: Spacing.sm,
    paddingHorizontal: Spacing.base,
  },
  handleAreaCompact: {
    paddingTop: 0,
  },
  handleHit: {
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.xs,
  },
  handleBar: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  body: {
    flex: 1,
  },
});

