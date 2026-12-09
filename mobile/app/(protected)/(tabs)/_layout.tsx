import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Tabs } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../../src/theme/ThemeContext';
import { useMapSession, MainTabId } from '../_layout';
import { hapticService } from '../../../src/services/HapticService';
import { Icon, IconName } from '../../../src/ui/Icon';
import { MIN_TOUCH_TARGET } from '../../../src/theme/layout';
import { useTranslation } from '../../../src/i18n';

function UnifiedTabBar() {
  const { colors, simpleMode } = useTheme();
  const { isTabBarHidden, activeNavTab, triggerTabPress, unreadChatCount } = useMapSession();
  const insets = useSafeAreaInsets();
  const { t } = useTranslation();

  if (isTabBarHidden) {
    return null;
  }

  const tabs: Array<{
    id: MainTabId;
    label: string;
    icon: IconName;
    badge?: number;
  }> = [
    { id: 'map', label: t('tabs.map'), icon: 'map-pin' },
    { id: 'places', label: t('tabs.places'), icon: 'home' },
    { id: 'drive', label: t('tabs.drive'), icon: 'navigation' },
    { id: 'chat', label: t('tabs.chat'), icon: 'message-circle', badge: unreadChatCount },
    { id: 'circle', label: t('tabs.circle'), icon: 'users' },
  ];

  const barHeight = (simpleMode ? 70 : 64) + insets.bottom;

  return (
    <View
      style={[
        styles.tabBarContainer,
        {
          backgroundColor: colors.card,
          borderTopColor: colors.cardBorder,
          minHeight: barHeight,
          paddingBottom: Math.max(insets.bottom, 8),
        },
      ]}
      accessibilityRole="tablist"
    >
      {tabs.map((tab) => {
        const isActive = activeNavTab === tab.id;
        const color = isActive ? colors.primary : colors.textMuted;

        return (
          <TouchableOpacity
            key={tab.id}
            onPress={() => {
              hapticService.light();
              triggerTabPress(tab.id);
            }}
            style={styles.tabButton}
            activeOpacity={0.75}
            accessibilityRole="tab"
            accessibilityLabel={
              tab.badge && tab.badge > 0
                ? `${tab.label}, ${tab.badge} unread`
                : tab.label
            }
            accessibilityState={{ selected: isActive }}
          >
            <View
              style={[
                styles.tabActivePill,
                isActive && { backgroundColor: colors.primaryLight },
              ]}
            >
              <Icon name={tab.icon} size={simpleMode ? 22 : 20} color={color} />
              {tab.badge && tab.badge > 0 ? (
                <View style={[styles.badge, { backgroundColor: colors.sos }]}>
                  <Text maxFontSizeMultiplier={1.3} style={styles.badgeText}>
                    {tab.badge > 99 ? '99+' : tab.badge}
                  </Text>
                </View>
              ) : null}
            </View>
            <Text
              maxFontSizeMultiplier={1.6}
              numberOfLines={1}
              style={[
                styles.tabLabel,
                {
                  color,
                  fontWeight: isActive ? '700' : '600',
                  fontSize: simpleMode ? 12 : 11,
                },
              ]}
            >
              {tab.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export default function TabsLayout() {
  return (
    <Tabs
      tabBar={() => <UnifiedTabBar />}
      screenOptions={{ headerShown: false }}
    >
      <Tabs.Screen name="index" options={{ title: 'Map' }} />
      <Tabs.Screen name="driving" options={{ href: null }} />
      <Tabs.Screen name="safety" options={{ href: null }} />
      <Tabs.Screen name="settings" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  tabBarContainer: {
    flexDirection: 'row',
    borderTopWidth: 1,
    paddingTop: 6,
    elevation: 10,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.06,
    shadowRadius: 12,
  },
  tabButton: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  tabActivePill: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: 999,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tabLabel: {
    letterSpacing: -0.1,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: 2,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    paddingHorizontal: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    color: '#FFFFFF',
    fontSize: 9.5,
    fontWeight: '800',
  },
});
