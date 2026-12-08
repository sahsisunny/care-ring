import React from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Circle } from '../models/Circle';
import { MemberData } from '../models/Member';
import { useTheme } from '../theme/ThemeContext';
import { getWebGlassPillStyle } from '../theme/colors';
import { hapticService } from '../services/HapticService';
import { Skeleton } from './common/Skeleton';

interface TopFloatingHeaderProps {
  selectedCircle: Circle | null;
  selectedMember?: MemberData | null;
  isSheetExpanded?: boolean;
  circleMemberCount?: number;
  isLoading?: boolean;
  unreadAlertCount?: number;
  onCirclePress: () => void;
  onChatTapped: () => void;
  onAlertsTapped: () => void;
  onSettingsTapped?: () => void;
  onBackFromMember?: () => void;
  onRefreshMember?: () => void;
  onBackFromMemberList?: () => void;
  onRefreshMemberList?: () => void;
}

const TopFloatingHeaderInner: React.FC<TopFloatingHeaderProps> = ({
  selectedCircle,
  selectedMember,
  isSheetExpanded = false,
  circleMemberCount,
  isLoading = false,
  unreadAlertCount = 0,
  onCirclePress,
  onChatTapped,
  onAlertsTapped,
  onSettingsTapped,
  onBackFromMember,
  onRefreshMember,
  onBackFromMemberList,
  onRefreshMemberList,
}) => {
  const insets = useSafeAreaInsets();
  const statusBarHeight = Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 36) : Math.max(insets.top, 44);
  const topOffset = statusBarHeight + 10;
  const { colors, isDark, isGlass } = useTheme();

  const webGlassPill = getWebGlassPillStyle(isDark, isGlass);

  const dynamicCardStyle = [
    {
      backgroundColor: colors.card,
      borderColor: colors.cardBorder,
    },
    webGlassPill,
  ];

  const dynamicElevation = isGlass
    ? isDark
      ? styles.darkGlassShadow
      : styles.lightGlassShadow
    : styles.standardShadow;

  // 1. User Profile active: Left Back Button (Google Maps rounded square design)
  if (selectedMember) {
    return (
      <View style={[styles.topContainer, { top: topOffset }]} pointerEvents="box-none">
        <TouchableOpacity
          activeOpacity={0.8}
          onPress={() => {
            hapticService.light();
            onBackFromMember?.();
          }}
          style={[styles.circleIconButton, dynamicCardStyle, dynamicElevation]}
          accessibilityLabel="Back to circle map"
        >
          <Ionicons name="chevron-back" size={22} color={colors.textMain} />
        </TouchableOpacity>
      </View>
    );
  }

  // 2. Member List expanded: Hidden (no separate back button needed as requested)
  if (isSheetExpanded) {
    return null;
  }

  // 3. Normal Map View: Circle Command Switcher on Left, Alerts + Chat on Right
  return (
    <View style={[styles.topContainer, { top: topOffset }]} pointerEvents="box-none">
      {/* Top-Left Corner: Circle Command Switcher */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={() => {
          hapticService.light();
          onCirclePress();
        }}
        style={[styles.circleSelectorPillLeft, dynamicCardStyle, dynamicElevation]}
        accessibilityLabel="Switch family circle"
      >
        {selectedCircle?.badgeEmoji ? (
          <View style={[styles.circleBadgeWrap, { backgroundColor: colors.primaryLight }]}>
            <Text style={{ fontSize: 15 }}>{selectedCircle.badgeEmoji}</Text>
          </View>
        ) : selectedCircle?.initials ? (
          <View
            style={[
              styles.circleBadgeWrap,
              { backgroundColor: selectedCircle.color || colors.primary },
            ]}
          >
            <Text style={{ fontSize: 11, fontWeight: '800', color: '#FFFFFF' }}>
              {selectedCircle.initials}
            </Text>
          </View>
        ) : (
          <View style={[styles.circleBadgeWrap, { backgroundColor: colors.primaryLight }]}>
            <Ionicons name="people" size={16} color={colors.primary} />
          </View>
        )}

        <View style={styles.circleTitleCol}>
          {isLoading && !selectedCircle ? (
            <Skeleton width={76} height={14} borderRadius={7} />
          ) : (
            <>
              <Text style={[styles.circleNameText, { color: colors.textMain }]} numberOfLines={1}>
                {selectedCircle ? selectedCircle.name : 'Select Circle'}
              </Text>
              <Text style={[styles.circleSubText, { color: colors.textMuted }]} numberOfLines={1}>
                {selectedCircle
                  ? `${circleMemberCount ?? 1} ${circleMemberCount === 1 ? 'member' : 'members'} • Live`
                  : 'Create or join'}
              </Text>
            </>
          )}
        </View>
        <Ionicons name="chevron-down" size={15} color={colors.textMuted} />
      </TouchableOpacity>

      {/* Top-Right Corner: Alerts Bell + Circle Chat */}
      <View style={styles.rightActionsRow} pointerEvents="box-none">
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => {
            hapticService.light();
            onAlertsTapped();
          }}
          style={[styles.circleIconButton, dynamicCardStyle, dynamicElevation]}
          accessibilityLabel="Safety alerts inbox"
        >
          <Ionicons
            name={unreadAlertCount > 0 ? 'notifications' : 'notifications-outline'}
            size={20}
            color={unreadAlertCount > 0 ? colors.sos : colors.textMain}
          />
          {unreadAlertCount > 0 && (
            <View style={[styles.badgePill, { borderColor: colors.card, backgroundColor: colors.sos }]}>
              <Text style={styles.badgeText}>
                {unreadAlertCount > 9 ? '9+' : unreadAlertCount}
              </Text>
            </View>
          )}
        </TouchableOpacity>

        {Boolean(selectedCircle) && (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => {
              hapticService.light();
              onChatTapped();
            }}
            style={[styles.circleIconButton, dynamicCardStyle, dynamicElevation]}
            accessibilityLabel="Circle Chat"
          >
            <Ionicons name="chatbubble-ellipses" size={20} color={colors.primary} />
          </TouchableOpacity>
        )}
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  topContainer: {
    position: 'absolute',
    top: Platform.OS === 'ios' ? 52 : 38,
    left: 16,
    right: 16,
    zIndex: 10000,
    elevation: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  circleIconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    zIndex: 10001,
    elevation: 4,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
  },
  circleSelectorPillLeft: {
    height: 46,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
    paddingLeft: 8,
    paddingRight: 13,
    borderRadius: 23,
    borderWidth: 1,
    maxWidth: 220,
    elevation: 4,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
  },
  circleBadgeWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleTitleCol: {
    justifyContent: 'center',
    maxWidth: 132,
  },
  circleNameText: {
    fontSize: 13.5,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  circleSubText: {
    fontSize: 10.5,
    fontWeight: '600',
    marginTop: -1,
  },
  circleAvatarBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rightActionsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  badgePill: {
    position: 'absolute',
    top: -2,
    right: -2,
    backgroundColor: '#FF4B4B',
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
    borderWidth: 1.5,
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '900',
  },
  lightGlassShadow: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    elevation: 6,
  },
  darkGlassShadow: {
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  standardShadow: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 4,
  },
  memberBackHeaderPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 26,
    borderWidth: 1.5,
    maxWidth: '78%',
  },
  memberHeaderTextWrap: {
    justifyContent: 'center',
  },
  memberHeaderTitle: {
    fontSize: 15,
    fontWeight: '800',
    letterSpacing: -0.2,
  },
  memberHeaderSub: {
    fontSize: 11,
    fontWeight: '500',
    marginTop: 1,
  },
  topRightProfileAvatarWrap: {
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
 
export const TopFloatingHeader = React.memo(TopFloatingHeaderInner);
