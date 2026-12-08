import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useNavigation } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  View,
  Text,
  StyleSheet,
  StatusBar,
  Animated,
  TouchableOpacity,
  Platform,
  Alert,
  AppState,
  BackHandler,
  ToastAndroid,
  PanResponder,
  Dimensions,
  ActivityIndicator,
  Linking,
} from 'react-native';
import { navigationService } from '../services/NavigationService';
import { Ionicons, Feather, MaterialIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { MapView, MapViewRef, MapViewportInfo } from '../components/MapView';
import { TopFloatingHeader } from '../components/TopFloatingHeader';
import { DynamicMemberRadar } from '../components/DynamicMemberRadar';
import { BottomDraggableSheet } from '../components/BottomDraggableSheet';
import { BottomNavBar, BottomNavTab } from '../components/BottomNavBar';
import { CreateCircleModal, CreateCirclePayload } from '../components/modals/CreateCircleModal';
import { JoinCircleModal } from '../components/modals/JoinCircleModal';
import { InviteMemberModal } from '../components/modals/InviteMemberModal';
import { ManageCirclesModal } from '../components/modals/ManageCirclesModal';
import { CircleSettingsModal } from '../components/modals/CircleSettingsModal';
import { ProfilePhotoModal } from '../components/modals/ProfilePhotoModal';
import { AlertsInboxModal, AlertItem } from '../components/modals/AlertsInboxModal';
import { WeeklyDriveReportModal } from '../components/modals/WeeklyDriveReportModal';
import { CreateBubbleModal } from '../components/modals/CreateBubbleModal';
import { SavePlaceModal } from '../components/modals/SavePlaceModal';
import { CheckInModal } from '../components/modals/CheckInModal';
import {
  TriggerSOSModal,
  IncomingSOSAlertModal,
} from '../components/modals/EmergencySOSModal';
import { CrashCountdownModal } from '../components/modals/CrashCountdownModal';
import { safetyDetectionEngine, SafetyConfig, SafetyEvent } from '../safety';
import { safetyService } from '../services/SafetyService';
import { GroupChatModal } from '../components/modals/GroupChatModal';
import { DirectChatModal } from '../components/modals/DirectChatModal';
import { MemberTimelineModal } from '../components/modals/MemberTimelineModal';
import { PermissionsModal } from '../components/modals/PermissionsModal';
import { MapStylePickerModal } from '../components/modals/MapStylePickerModal';
import { AppUpdateBanner } from '../components/banners/AppUpdateBanner';
import { AppUpdateModal } from '../components/modals/AppUpdateModal';
import { MemberData } from '../models/Member';
import { Circle } from '../models/Circle';
import { MapStyleConfig, MAP_STYLES, ALL_MAP_STYLES } from '../models/MapStyle';
import { SOSAlertData } from '../models/Telemetry';
import { ChatMessage, DirectChatMessage } from '../models/Chat';
import { authService } from '../services/AuthService';
import { WebSocketClient } from '../services/WebSocketClient';
import { AdaptiveLocationEngine } from '../services/AdaptiveLocationEngine';
import { deviceHeadingService } from '../services/DeviceHeadingService';
import { MarkerInterpolator } from '../services/MarkerInterpolator';
import { NicknameService } from '../services/NicknameService';
import { circleCustomizationService, CircleCustomMeta, CircleType } from '../services/CircleCustomizationService';
import { distancePreferencesService } from '../services/DistancePreferencesService';
import { syncService } from '../services/SyncService';
import { Colors, getWebGlassCardStyle, getWebGlassPillStyle } from '../theme/colors';
import { calculateDistanceMeters } from '../utils/geoMath';
import { hapticService } from '../services/HapticService';
import { InAppPushBanner } from '../components/InAppPushBanner';
import { notificationService } from '../services/NotificationService';
import { SafeNotifications } from '../services/SafeNotifications';
import { backgroundLocationService } from '../services/BackgroundLocationService';
import { sirenService } from '../services/SirenService';
import { useTheme } from '../theme/ThemeContext';
import { PRODUCTION_WS_URL } from '../services/backendUrl';

import { DrivingTabScreen } from './DrivingTabScreen';
import { SafetyTabScreen } from './SafetyTabScreen';
import { SettingsTabScreen } from './SettingsTabScreen';
import { FeaturesCatalogModal } from './FeaturesCatalogModal';
import {
  TileCacheService,
  CacheStats,
  CacheProgress,
  FrequentLocation,
  SmartCacheConfig,
} from '../services/TileCacheService';

interface MapScreenProps {
  currentUserId: string;
  currentUserName: string;
  backendWsUrl?: string;
  onSignOut: () => void;
  onServerChanged?: (newWsUrl: string) => void;
  initialTab?: BottomNavTab;
  controlledActiveTab?: BottomNavTab;
  onNavTabChange?: (tab: BottomNavTab) => void;
  hideBottomBar?: boolean;
  onTabBarHiddenChange?: (hidden: boolean) => void;
  externalTabPullUpTrigger?: number;
}

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export const MapScreen: React.FC<MapScreenProps> = ({
  currentUserId,
  currentUserName,
  backendWsUrl = PRODUCTION_WS_URL,
  onSignOut,
  onServerChanged,
  initialTab = 'location',
  controlledActiveTab,
  onNavTabChange,
  hideBottomBar = false,
  onTabBarHiddenChange,
  externalTabPullUpTrigger,
}) => {
  const mapRef = useRef<MapViewRef>(null);
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  // Tab Navigation State & History Stack
  const [internalActiveNavTab, setInternalActiveNavTab] = useState<BottomNavTab>(controlledActiveTab || initialTab);
  const activeNavTab = controlledActiveTab !== undefined ? controlledActiveTab : internalActiveNavTab;
  const setActiveNavTab = useCallback((tab: BottomNavTab) => {
    setInternalActiveNavTab(tab);
    onNavTabChange?.(tab);
  }, [onNavTabChange]);
  const tabHistoryRef = useRef<BottomNavTab[]>([controlledActiveTab || initialTab]);
  const [isSettingsSubView, setIsSettingsSubView] = useState(false);
  const isSettingsSubViewRef = useRef(false);
  const activeNavTabRef = useRef<BottomNavTab>(controlledActiveTab || initialTab);

  useEffect(() => {
    if (controlledActiveTab !== undefined) {
      activeNavTabRef.current = controlledActiveTab;
      if (tabHistoryRef.current[tabHistoryRef.current.length - 1] !== controlledActiveTab) {
        tabHistoryRef.current.push(controlledActiveTab);
        if (tabHistoryRef.current.length > 25) {
          tabHistoryRef.current = tabHistoryRef.current.slice(-15);
        }
      }
      setIsSheetExpanded(false);
      setSelectedMember(null);
    }
  }, [controlledActiveTab]);

  useEffect(() => {
    if (!controlledActiveTab && initialTab && initialTab !== internalActiveNavTab) {
      setInternalActiveNavTab(initialTab);
      activeNavTabRef.current = initialTab;
      setIsSheetExpanded(false);
    }
  }, [initialTab, controlledActiveTab, internalActiveNavTab]);
  const selectedMemberRef = useRef<MemberData | null>(null);
  const isSheetExpandedRef = useRef<boolean>(false);
  const hasOpenModalRef = useRef<boolean>(false);
  const lastBackPressRef = useRef<number>(0);

  // Profile & Theme State
  const { colors, isDark, isGlass, themeId, setTheme } = useTheme();

  const webGlassCard = getWebGlassCardStyle(isDark, isGlass);
  const webGlassPill = getWebGlassPillStyle(isDark, isGlass);

  const [displayName, setDisplayName] = useState(currentUserName);
  const [currentUserAvatar, setCurrentUserAvatar] = useState<string | null>(authService.getUserAvatar());
  const [activeMapStyle, setActiveMapStyle] = useState<MapStyleConfig>(MAP_STYLES.detailedOsm);

  // Circle State
  const [circles, setCircles] = useState<Circle[]>([]);
  const [selectedCircle, setSelectedCircle] = useState<Circle | null>(null);

  // Members & Location State
  const [membersMap, setMembersMap] = useState<Record<string, MemberData>>({});
  const [selectedMember, setSelectedMember] = useState<MemberData | null>(null);
  const [focusedMemberId, setFocusedMemberId] = useState<string | null>(null);
  const [myPosition, setMyPosition] = useState<{
    latitude: number;
    longitude: number;
    heading: number;
    speed?: number;
    accuracy?: number;
    timestamp?: number;
    activity?: string;
  } | null>(null);
  const [mapViewport, setMapViewport] = useState<MapViewportInfo | null>(null);
  const [memberCollapseToPeekKey, setMemberCollapseToPeekKey] = useState<number>(0);
  const [memberRestoreHalfKey, setMemberRestoreHalfKey] = useState<number>(0);
  const hasInitialFitDoneRef = useRef<Record<string, boolean>>({});

  // Unread alerts count for inbox mail icon
  const [unreadAlertCount, setUnreadAlertCount] = useState<number>(0);
  const [placesList, setPlacesList] = useState<any[]>([]);
  const [alertsList, setAlertsList] = useState<AlertItem[]>([]);

  // Banner Notification State (for Geofence / Alerts)
  const [bannerMessage, setBannerMessage] = useState<string | null>(null);
  const bannerAnim = useRef(new Animated.Value(-100)).current;

  // Modals Visibility
  const [showManageCircles, setShowManageCircles] = useState(false);
  const [showCircleSettings, setShowCircleSettings] = useState(false);
  const [showProfilePhotoModal, setShowProfilePhotoModal] = useState(false);
  const [showAlertsInbox, setShowAlertsInbox] = useState(false);
  const [showWeeklyReport, setShowWeeklyReport] = useState(false);
  const [showCreateBubble, setShowCreateBubble] = useState(false);
  const [showSavePlace, setShowSavePlace] = useState(false);
  const [savePlaceMember, setSavePlaceMember] = useState<MemberData | null>(null);
  const [editingPlace, setEditingPlace] = useState<any | null>(null);
  const [reportMember, setReportMember] = useState<MemberData | null>(null);
  const [bubbleMember, setBubbleMember] = useState<MemberData | null>(null);
  const [driverReportData, setDriverReportData] = useState<any>(null);
  const [selectedCircleMeta, setSelectedCircleMeta] = useState<CircleCustomMeta | null>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showJoinModal, setShowJoinModal] = useState(false);
  const [showInviteModal, setShowInviteModal] = useState(false);
  const [showFeaturesCatalog, setShowFeaturesCatalog] = useState(false);
  const [showTriggerSOS, setShowTriggerSOS] = useState(false);
  const [pendingCrashEvent, setPendingCrashEvent] = useState<SafetyEvent | null>(null);
  const [showCrashCountdown, setShowCrashCountdown] = useState(false);
  const [incomingSOS, setIncomingSOS] = useState<SOSAlertData | null>(null);
  const [myActiveSOS, setMyActiveSOS] = useState(false);
  const [isSirenPlaying, setIsSirenPlaying] = useState(false);

  // Map rotation & style picker state
  const [mapBearing, setMapBearing] = useState(0);
  const [showMapStylePicker, setShowMapStylePicker] = useState(false);

  useEffect(() => {
    const unsubSiren = sirenService.subscribe((playing) => {
      setIsSirenPlaying(playing);
    });

    const unsubNotifs = notificationService.subscribePreferences((prefs) => {
      // If user disables SOS alerts while an incoming alert is showing, dismiss and mute!
      if (!prefs.enabled || !prefs.sosAlerts) {
        setIncomingSOS(null);
        sirenService.stopSiren();
      } else if (!prefs.soundEnabled) {
        // If sound is turned off in settings, stop siren immediately
        sirenService.stopSiren();
      }
    });

    // Hydrate crash detection setting and subscribe to live crash events
    safetyService.isCrashDetectionEnabled().then((enabled) => {
      safetyDetectionEngine.setCrashDetectionEnabled(enabled);
    }).catch(() => {});

    const checkPendingCrash = async () => {
      try {
        const raw = await AsyncStorage.getItem(SafetyConfig.STORAGE_KEY_PENDING_CRASH);
        if (raw) {
          await AsyncStorage.removeItem(SafetyConfig.STORAGE_KEY_PENDING_CRASH);
          const parsed: SafetyEvent = JSON.parse(raw);
          if (parsed && parsed.type === 'CRASH_DETECTED' && Date.now() - parsed.timestamp < 60000) {
            setPendingCrashEvent(parsed);
            setShowCrashCountdown(true);
          }
        }
      } catch (_) {}
    };

    checkPendingCrash();

    const unsubSafetyEvents = safetyDetectionEngine.subscribeEvents((event) => {
      if (event.type === 'CRASH_DETECTED') {
        AsyncStorage.removeItem(SafetyConfig.STORAGE_KEY_PENDING_CRASH).catch(() => {});
        setPendingCrashEvent(event);
        setShowCrashCountdown(true);
      }
    });

    const appStateCrashSub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        checkPendingCrash();
      }
    });

    return () => {
      unsubSiren();
      unsubNotifs();
      unsubSafetyEvents();
      appStateCrashSub.remove();
    };
  }, []);

  // Synchronize currentUserId with notificationService for strict actor self-suppression
  useEffect(() => {
    notificationService.setCurrentUserId(currentUserId);
  }, [currentUserId]);

  // Offline Tile Cache State
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [cacheProgress, setCacheProgress] = useState<CacheProgress | null>(null);
  const [smartConfig, setSmartConfig] = useState<SmartCacheConfig | null>(null);
  const [isCachingTiles, setIsCachingTiles] = useState(false);

  // Chat & Timeline State
  const [showCheckInModal, setShowCheckInModal] = useState(false);
  const [showChatModal, setShowChatModal] = useState(false);
  const [showTimelineModal, setShowTimelineModal] = useState(false);
  const [timelineInitialFilter, setTimelineInitialFilter] = useState<'all' | 'places' | 'drives'>('all');
  const [showPermissionsModal, setShowPermissionsModal] = useState(false);
  const [isSheetExpanded, setIsSheetExpanded] = useState(false);
  const [sheetCollapseKey, setSheetCollapseKey] = useState(0);
  const [tabPullUpTriggers, setTabPullUpTriggers] = useState<Record<BottomNavTab, number>>({
    location: 0,
    driving: 0,
    safety: 0,
    settings: 0,
  });

  const handleCollapseMemberList = useCallback(() => {
    setIsSheetExpanded(false);
    setSheetCollapseKey((prev) => prev + 1);
  }, []);
  const [timelineMember, setTimelineMember] = useState<MemberData | null>(null);
  const [activeTimelineRouteUser, setActiveTimelineRouteUser] = useState<string | null>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [showDirectChat, setShowDirectChat] = useState(false);
  const [directChatPeer, setDirectChatPeer] = useState<MemberData | null>(null);
  const [directMessages, setDirectMessages] = useState<DirectChatMessage[]>([]);

  // Refs for services
  const wsClientRef = useRef<WebSocketClient | null>(null);
  const locationEngineRef = useRef<AdaptiveLocationEngine | null>(null);
  const interpolatorRef = useRef<MarkerInterpolator | null>(null);
  const directChatPeerRef = useRef<MemberData | null>(null);
  const showChatModalRef = useRef(false);
  const showDirectChatRef = useRef(false);
  useEffect(() => {
    showChatModalRef.current = showChatModal;
  }, [showChatModal]);
  useEffect(() => {
    showDirectChatRef.current = showDirectChat;
  }, [showDirectChat]);
  const hasCenteredInitialRef = useRef(false);
  const lastStateUpdateRef = useRef<Record<string, { time: number; lat: number; lng: number; battery: number; isCharging: boolean; isStationary: boolean }>>({});
  const lastTelemetryTimestampRef = useRef<Record<string, number>>({});

  // Typing Indicators State
  const [groupTypingUsers, setGroupTypingUsers] = useState<{ [userId: string]: string }>({});
  const groupTypingTimersRef = useRef<{ [userId: string]: any }>({});
  const [isDirectPeerTyping, setIsDirectPeerTyping] = useState(false);
  const directTypingTimerRef = useRef<any>(null);
  const [favoriteMemberIds, setFavoriteMemberIds] = useState<string[]>([]);

  // Async & Skeleton Loading States
  const [isLoadingCircles, setIsLoadingCircles] = useState(true);
  const [isLoadingMembers, setIsLoadingMembers] = useState(true);
  const [isLoadingPlaces, setIsLoadingPlaces] = useState(false);
  const [isLoadingAlerts, setIsLoadingAlerts] = useState(false);
  const [isLoadingMessages, setIsLoadingMessages] = useState(false);
  const [isLoadingDirectMessages, setIsLoadingDirectMessages] = useState(false);
  const [isLoadingDriverReport, setIsLoadingDriverReport] = useState(false);

  // Global Fresh Data Sync State & Animation across all tabs/features
  const [isGlobalSyncing, setIsGlobalSyncing] = useState<boolean>(false);
  const [globalSyncMsg, setGlobalSyncMsg] = useState<string>('Fetching latest data...');
  const syncAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const unsub = syncService.addStatusListener((syncing, msg) => {
      setIsGlobalSyncing(syncing);
      if (msg) setGlobalSyncMsg(msg);
      Animated.timing(syncAnim, {
        toValue: syncing ? 1 : 0,
        duration: 250,
        useNativeDriver: true,
      }).start();
    });
    return () => unsub();
  }, [syncAnim]);

  const showToast = useCallback((msg: string) => {
    setBannerMessage(msg);
    Animated.sequence([
      Animated.timing(bannerAnim, {
        toValue: Platform.OS === 'ios' ? 54 : Math.max(StatusBar.currentHeight || 0, 36) + 12,
        duration: 300,
        useNativeDriver: true,
      }),
      Animated.delay(3500),
      Animated.timing(bannerAnim, {
        toValue: -100,
        duration: 250,
        useNativeDriver: true,
      }),
    ]).start(() => setBannerMessage(null));
  }, [bannerAnim]);

  // Load favorite members from local cache and sync with cloud
  useEffect(() => {
    if (!currentUserId) return;
    const storageKey = `@carering_fav_members_${currentUserId}`;
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        if (raw) {
          try {
            const parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
              setFavoriteMemberIds(parsed);
            }
          } catch (e) {}
        }
      })
      .catch(() => {});

    if (selectedCircle?.id) {
      authService.fetchFavorites(backendWsUrl, selectedCircle.id, currentUserId)
        .then((remoteFavs) => {
          if (Array.isArray(remoteFavs) && remoteFavs.length > 0) {
            setFavoriteMemberIds(remoteFavs);
            AsyncStorage.setItem(storageKey, JSON.stringify(remoteFavs)).catch(() => {});
          }
        })
        .catch(() => {});
    }
  }, [currentUserId, selectedCircle?.id, backendWsUrl]);

  const handleToggleFavorite = useCallback(
    (member: MemberData) => {
      if (!selectedCircle?.id || !currentUserId) return;
      hapticService.light();
      setFavoriteMemberIds((prev) => {
        const isFav = prev.includes(member.id);
        const next = isFav ? prev.filter((id) => id !== member.id) : [...prev, member.id];
        AsyncStorage.setItem(
          `@carering_fav_members_${currentUserId}`,
          JSON.stringify(next)
        ).catch(() => {});

        // 1. WebSocket real-time delivery
        wsClientRef.current?.toggleFavorite(member.id, !isFav);

        // 2. PostgreSQL cloud database persistence
        authService.toggleFavorite(backendWsUrl, selectedCircle.id, member.id, !isFav, currentUserId).catch(() => {});

        const firstName = member.fullName.replace(/\s*\(You\)/gi, '').trim().split(' ')[0];
        if (!isFav) {
          showToast(`💖 ${firstName} added to Favorites (Tracking on Map Radar)`);
        } else {
          showToast(`🤍 ${firstName} removed from Favorites (List only)`);
        }
        return next;
      });
    },
    [currentUserId, selectedCircle?.id, backendWsUrl, showToast]
  );

  // Personal Nicknames (Private to user, cached locally & synced to cloud database)
  const [nicknames, setNicknames] = useState<Record<string, string>>({});

  useEffect(() => {
    if (currentUserId && selectedCircle?.id) {
      // 1. Instant local read (<5ms)
      NicknameService.getNicknames(currentUserId, selectedCircle.id).then((saved) => {
        setNicknames(saved || {});
      });
      // 2. Background sync from PostgreSQL
      NicknameService.fetchNicknamesFromServer(currentUserId, selectedCircle.id, backendWsUrl).then((remote) => {
        if (remote && Object.keys(remote).length > 0) {
          setNicknames(remote);
        }
      });
    } else {
      setNicknames({});
    }
  }, [currentUserId, selectedCircle?.id, backendWsUrl]);

  const handleUpdateNickname = useCallback(
    async (memberId: string, nickname: string) => {
      if (!currentUserId || !selectedCircle?.id) return;
      const updated = await NicknameService.setNickname(
        currentUserId,
        selectedCircle.id,
        memberId,
        nickname,
        backendWsUrl,
        wsClientRef.current
      );
      setNicknames(updated);
      const targetMember = membersMap[memberId];
      const targetName = targetMember?.fullName || 'Member';
      if (nickname.trim()) {
        showToast(`Private nickname for ${targetName} set to "${nickname.trim()}"`);
      } else {
        showToast(`Reset nickname for ${targetName}`);
      }
    },
    [currentUserId, selectedCircle?.id, membersMap, backendWsUrl, showToast]
  );

  const handleUpdateMemberRole = useCallback(
    async (memberId: string, newRole: string) => {
      if (!selectedCircle?.id) return;
      const ok = await authService.updateMemberRole(
        backendWsUrl,
        selectedCircle.id,
        memberId,
        newRole,
        currentUserId
      );
      if (ok) {
        setMembersMap((prev) => {
          if (!prev[memberId]) return prev;
          return {
            ...prev,
            [memberId]: { ...prev[memberId], role: newRole },
          };
        });
        showToast(`Updated member role to ${newRole}`);
      } else {
        Alert.alert('Permission Denied', 'Could not update role. Only the circle owner can change roles.');
      }
    },
    [backendWsUrl, selectedCircle?.id, currentUserId, showToast]
  );

  const handleRemoveMember = useCallback(
    async (memberId: string) => {
      if (!selectedCircle?.id || !currentUserId) return;
      const res = await authService.removeMemberFromCircle(
        backendWsUrl,
        selectedCircle.id,
        memberId,
        currentUserId
      );
      if (res.success) {
        setMembersMap((prev) => {
          const next = { ...prev };
          delete next[memberId];
          return next;
        });
        if (selectedMember?.id === memberId) {
          setSelectedMember(null);
        }
        showToast(res.message || 'Member removed from circle');
      } else {
        Alert.alert('Cannot Remove Member', res.error || 'Failed to remove member');
      }
    },
    [backendWsUrl, selectedCircle?.id, currentUserId, selectedMember?.id, showToast]
  );

  // Offline Tile Cache Statistics & Config Subscription
  useEffect(() => {
    TileCacheService.getCacheStats().then(setCacheStats);
    TileCacheService.getSmartConfig().then(setSmartConfig);
    const unsubStats = TileCacheService.subscribeStats(setCacheStats);
    const unsubConfig = TileCacheService.subscribeConfig(setSmartConfig);
    const unsubProgress = TileCacheService.subscribeProgress((p) => {
      setCacheProgress(p);
      if (p.isDone) {
        setIsCachingTiles(false);
      }
    });
    return () => {
      unsubStats();
      unsubConfig();
      unsubProgress();
    };
  }, []);

  // Ensure map recalculates tile layout when switching back to location, driving, or safety tab
  useEffect(() => {
    if (activeNavTab !== 'settings') {
      const timer = setTimeout(() => {
        mapRef.current?.invalidateSize();
      }, 100);
      return () => clearTimeout(timer);
    }
  }, [activeNavTab]);

  // Invalidate map layout and trigger background sync when returning to foreground
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        mapRef.current?.invalidateSize();
        if (currentUserId && backendWsUrl) {
          syncService.syncNow(currentUserId, selectedCircle?.id || null, backendWsUrl).catch(() => {});
        }
      }
    });
    return () => sub.remove();
  }, [currentUserId, selectedCircle?.id, backendWsUrl]);

  // Subscribe to background sync reconciliations
  useEffect(() => {
    const unsub = syncService.addListener((payload) => {
      if (payload.circles && payload.circles.length > 0) {
        setCircles(payload.circles);
      }
      if (payload.places) {
        setPlacesList(payload.places);
      }
      if (payload.favorites) {
        setFavoriteMemberIds(payload.favorites);
      }
      if (payload.nicknames) {
        setNicknames(payload.nicknames);
      }
      if (payload.members && payload.members.length > 0) {
        setMembersMap((prev) => {
          const next = { ...prev };
          payload.members!.forEach((m) => {
            if (m.id !== currentUserId) {
              next[m.id] = { ...(next[m.id] || {}), ...m };
            } else {
              const existingSelf = next[currentUserId];
              next[currentUserId] = {
                ...(existingSelf || m),
                role: m.role || existingSelf?.role || 'member',
                joinedAt: m.joinedAt || existingSelf?.joinedAt,
                fullName: displayName.replace(/\s*\(You\)/gi, '').trim() || displayName,
                avatarUrl: currentUserAvatar || authService.getUserAvatar(),
                isOnline: true,
              };
            }
          });
          return next;
        });
      }
    });
    return () => unsub();
  }, [currentUserId, displayName, currentUserAvatar]);

  // Subscribe to central AuthService user session updates (single source of truth for user profile)
  useEffect(() => {
    const unsub = authService.subscribe((sess) => {
      if (sess) {
        if (sess.fullName && sess.fullName !== displayName) {
          setDisplayName(sess.fullName);
        }
        if (sess.avatarUrl !== undefined && sess.avatarUrl !== currentUserAvatar) {
          setCurrentUserAvatar(sess.avatarUrl || null);
        }
        setMembersMap((prev) => {
          const self = prev[sess.userId];
          if (!self) return prev;
          if (self.fullName === sess.fullName && self.avatarUrl === (sess.avatarUrl || null)) {
            return prev;
          }
          return {
            ...prev,
            [sess.userId]: {
              ...self,
              fullName: sess.fullName,
              avatarUrl: sess.avatarUrl || null,
            },
          };
        });
      }
    });
    return () => unsub();
  }, [displayName, currentUserAvatar]);

  // Subscribe to circle customization changes (type, badge emoji, units)
  useEffect(() => {
    const unsub = circleCustomizationService.addListener((circleId, meta) => {
      if (selectedCircle?.id === circleId) {
        setSelectedCircleMeta(meta);
      }
      setSelectedCircle((prev) => {
        if (prev && prev.id === circleId) {
          return {
            ...prev,
            circleType: meta.circleType,
            badgeEmoji: meta.badgeEmoji,
            imageUrl: meta.imageUri,
            distanceUnit: meta.distanceUnit,
          };
        }
        return prev;
      });
      setCircles((prev) =>
        prev.map((c) =>
          c.id === circleId
            ? {
                ...c,
                circleType: meta.circleType,
                badgeEmoji: meta.badgeEmoji,
                imageUrl: meta.imageUri,
                distanceUnit: meta.distanceUnit,
              }
            : c
        )
      );
    });
    return () => unsub();
  }, [selectedCircle?.id]);

  useEffect(() => {
    if (selectedCircle?.id) {
      circleCustomizationService.getCircleMeta(selectedCircle.id).then((meta) => {
        setSelectedCircleMeta(meta);
        if (meta.distanceUnit) {
          distancePreferencesService.setPreferences({
            unit: meta.distanceUnit === 'miles' ? 'imperial' : 'metric',
          }).catch(() => {});
        }
      });
    }
  }, [selectedCircle?.id]);

  // 1. Marker animation is handled natively via Leaflet CSS transitions in WebView.
  // We avoid dispatching 60 React state updates per second to setMembersMap, which
  // previously caused severe UI thread blocking, stuttering, and frame drops across the app.
  useEffect(() => {
    interpolatorRef.current = new MarkerInterpolator((memberId, pos, heading) => {
      // Background / visual interpolator step
    });
    return () => {
      interpolatorRef.current?.dispose();
    };
  }, []);

  // Check and prompt all essential protections on mount (after successful login)
  useEffect(() => {
    if (Platform.OS === 'web') return;

    backgroundLocationService.checkPermissions().then(async (status) => {
      // If location permission is already given, NEVER show the modal!
      if (status.foregroundLocation) {
        if (status.backgroundLocation) {
          backgroundLocationService.startTracking();
        }
        return;
      }

      // Only if location is completely missing, check if we should auto-prompt
      const shouldPrompt = await backgroundLocationService.shouldAutoPromptPermissions();
      if (shouldPrompt) {
        backgroundLocationService.markPermissionsAutoPrompted();
        const timer = setTimeout(() => {
          setShowPermissionsModal(true);
        }, 350);
        return () => clearTimeout(timer);
      }
    });
  }, []);

  // 2. Fetch Circle Members via REST
  const fetchCircleMembers = useCallback(
    async (circleId: string) => {
      // 0. Pre-load cached places, members, alerts & chat immediately for 0ms instant UI rendering
      syncService.getCachedPlaces(circleId).then((cached) => {
        if (cached && cached.length > 0) setPlacesList(cached);
      });
      syncService.getCachedAlerts(circleId).then((cached) => {
        if (cached && cached.length > 0) {
          setAlertsList(cached);
          setUnreadAlertCount(cached.length);
        }
      });
      syncService.getCachedChatMessages(circleId).then((cached) => {
        if (cached && cached.length > 0) setChatMessages(cached);
      });
      syncService.getCachedMembers(circleId).then((cached) => {
        if (cached && cached.length > 0) {
          const map: Record<string, MemberData> = {};
          cached.forEach((m) => {
            if (m.id !== currentUserId) map[m.id] = m;
          });
          setMembersMap((prev) => ({ ...prev, ...map }));

          const validCached = cached.filter((m) => m.latitude != null && m.longitude != null && !isNaN(Number(m.latitude)) && !isNaN(Number(m.longitude)));
          if (validCached.length > 0 && !hasInitialFitDoneRef.current[circleId] && !selectedMember) {
            hasInitialFitDoneRef.current[circleId] = true;
            setTimeout(() => {
              mapRef.current?.fitBounds(validCached);
            }, 350);
          }
        }
      });

      setIsLoadingMembers(true);
      setIsLoadingPlaces(true);
      setIsLoadingAlerts(true);
      try {
        const list = await authService.fetchCircleMembers(backendWsUrl, circleId, currentUserId);
        const next: Record<string, MemberData> = {};
        list.forEach((m: MemberData) => {
          if (m.id === currentUserId) {
            m.fullName = displayName.replace(/\s*\(You\)/gi, '').trim() || displayName;
            m.avatarUrl = currentUserAvatar || authService.getUserAvatar();
            m.isOnline = true; // Actively running the client app
            m.lastOnlineAt = new Date();
            // Preserve current device GPS position if backend has null or if myPosition has fresher coords
            if (myPosition?.latitude != null && myPosition?.longitude != null) {
              if (m.latitude == null || m.longitude == null || isNaN(Number(m.latitude))) {
                m.latitude = myPosition.latitude;
                m.longitude = myPosition.longitude;
                m.heading = myPosition.heading || 0;
              }
            } else if (m.latitude != null && m.longitude != null) {
              setMyPosition((prev) => prev || {
                latitude: m.latitude,
                longitude: m.longitude,
                heading: m.heading,
              });
            }
          }
          next[m.id] = m;
          if (m.latitude != null && m.longitude != null) {
            const locTimestamp = m.lastLocationTime
              ? (m.lastLocationTime instanceof Date ? m.lastLocationTime.getTime() : new Date(m.lastLocationTime).getTime())
              : Date.now();
            const safeTs = isNaN(locTimestamp) ? Date.now() : locTimestamp;
            lastTelemetryTimestampRef.current[m.id] = Math.max(lastTelemetryTimestampRef.current[m.id] || 0, safeTs);
            mapRef.current?.updateLiveLocation?.({
              memberId: m.id,
              latitude: m.latitude,
              longitude: m.longitude,
              heading: m.heading,
              speed: m.speed,
              accuracy: (m as any).accuracy,
              timestamp: safeTs,
              activity: m.activityType,
            });
            interpolatorRef.current?.updateTarget({
              memberId: m.id,
              newPosition: { latitude: m.latitude, longitude: m.longitude },
              newHeading: m.heading,
              speed: m.speed,
              accuracy: (m as any).accuracy,
              timestamp: safeTs,
              activity: m.activityType,
            });
          }
        });

        // Ensure current user is never omitted from membersMap
        if (currentUserId && !next[currentUserId]) {
          const selfLat = myPosition?.latitude;
          const selfLng = myPosition?.longitude;
          next[currentUserId] = {
            id: currentUserId,
            fullName: displayName.replace(/\s*\(You\)/gi, '').trim() || displayName || 'You',
            avatarUrl: currentUserAvatar || authService.getUserAvatar(),
            latitude: selfLat as any,
            longitude: selfLng as any,
            heading: myPosition?.heading || 0,
            speed: myPosition?.speed || 0,
            batteryLevel: 100,
            isCharging: false,
            isStationary: true,
            isOnline: true,
            lastOnlineAt: new Date(),
            role: 'member',
          } as any;
        }

        setMembersMap(next);
        syncService.setCachedMembers(circleId, Object.values(next));

        // Auto-fit bounds so all members in the circle are immediately visible on the map
        const validCoords = Object.values(next).filter(
          (m) => m.latitude != null && m.longitude != null && !isNaN(Number(m.latitude)) && !isNaN(Number(m.longitude))
        );
        if (validCoords.length > 0 && !hasInitialFitDoneRef.current[circleId] && !selectedMember) {
          hasInitialFitDoneRef.current[circleId] = true;
          setTimeout(() => {
            mapRef.current?.fitBounds(validCoords);
          }, 350);
        }

        // Fetch saved places (geofences) for this circle
        const circlePlaces = await authService.fetchPlaces(backendWsUrl, circleId);
        setPlacesList(circlePlaces);
        syncService.setCachedPlaces(circleId, circlePlaces);

        // Fetch real alerts for this circle
        const circleAlerts = await authService.fetchAlerts(backendWsUrl, circleId);
        setAlertsList(circleAlerts);
        setUnreadAlertCount(circleAlerts.length);
        syncService.setCachedAlerts(circleId, circleAlerts);
      } catch (err) {
        console.warn('[MapScreen] Error fetching circle members:', err);
      } finally {
        setIsLoadingMembers(false);
        setIsLoadingPlaces(false);
        setIsLoadingAlerts(false);
      }
    },
    [backendWsUrl, currentUserId, displayName, currentUserAvatar]
  );

  // 3. Connect WebSocket for Active Circle
  const initWebSocket = useCallback(
    (circleId: string) => {
      if (wsClientRef.current) {
        wsClientRef.current.dispose();
      }

      const client = new WebSocketClient({
        serverUrl: backendWsUrl,
        circleId,
        userId: currentUserId,
      });

      client.onTelemetryReceived = (data) => {
        if (data.userId === currentUserId) return; // Skip self echo

        // 0. Out-of-order & Future Timestamp Guards:
        const now = Date.now();
        const packetTimestamp = typeof data.timestamp === 'number' && !isNaN(data.timestamp) ? data.timestamp : now;
        // Reject timestamps more than 2 minutes in the future
        if (packetTimestamp > now + 120_000) {
          return;
        }
        // Ignore telemetry older than or equal to the stored one
        const storedTs = lastTelemetryTimestampRef.current[data.userId] || 0;
        if (packetTimestamp <= storedTs) {
          return;
        }
        lastTelemetryTimestampRef.current[data.userId] = packetTimestamp;

        // 1. Instant smooth live location handoff to MapView (0ms latency, runs natively on Leaflet without React re-renders):
        if (data.latitude != null && data.longitude != null) {
          mapRef.current?.updateLiveLocation?.({
            memberId: data.userId,
            latitude: data.latitude,
            longitude: data.longitude,
            heading: data.heading,
            speed: data.speed,
            accuracy: data.accuracy,
            timestamp: packetTimestamp,
            activity: data.activity,
          });

          // Tween to new position smoothly in interpolator
          interpolatorRef.current?.updateTarget({
            memberId: data.userId,
            newPosition: { latitude: data.latitude, longitude: data.longitude },
            newHeading: data.heading,
            speed: data.speed,
            accuracy: data.accuracy,
            timestamp: data.timestamp,
            activity: data.activity,
          });
        }

        // 2. Intelligent React state throttling:
        // Do not trigger a full React component tree re-render (which causes UI flicker / blinking)
        // on minor sub-meter GPS noise if the member is stationary and metadata hasn't changed.
        const last = lastStateUpdateRef.current[data.userId];
        const timeSinceLast = last ? now - last.time : Infinity;

        let distMeters = 0;
        if (last && typeof data.latitude === 'number' && typeof data.longitude === 'number' && !isNaN(data.latitude) && !isNaN(data.longitude)) {
          const dLat = (data.latitude - last.lat) * 111320;
          const dLng = (data.longitude - last.lng) * 111320 * Math.cos(data.latitude * (Math.PI / 180));
          distMeters = Math.hypot(dLat, dLng);
        }

        const isFirstTime = !last;
        const isMovedSignificant = distMeters >= 10;
        const isBatteryChanged = last && Math.abs((data.batteryLevel ?? 0) - last.battery) >= 2;
        const isChargingChanged = last && data.isCharging !== last.isCharging;
        const isStationaryChanged = data.isStationary !== undefined && last && data.isStationary !== last.isStationary;
        const isTimeElapsed = timeSinceLast >= 5000;
        const isBubbleChange = Boolean(data.inBubble !== undefined || data.bubbleUntil);

        const shouldUpdateState = isFirstTime || isMovedSignificant || isBatteryChanged || isChargingChanged || isStationaryChanged || isTimeElapsed || isBubbleChange;

        if (shouldUpdateState) {
          lastStateUpdateRef.current[data.userId] = {
            time: now,
            lat: data.latitude,
            lng: data.longitude,
            battery: data.batteryLevel ?? 0,
            isCharging: Boolean(data.isCharging),
            isStationary: Boolean(data.isStationary),
          };

          setMembersMap((prev) => {
            const existing = prev[data.userId];
            const isSelf = data.userId === currentUserId;
            const bubbleUntilDate = (isSelf && data.bubbleUntil) ? new Date(data.bubbleUntil) : undefined;
            const isBubble = isSelf
              ? (data.inBubble !== undefined
                  ? Boolean(data.inBubble)
                  : Boolean(bubbleUntilDate && bubbleUntilDate.getTime() > Date.now()))
              : false;

            const effectiveAvatar = (data.avatarUrl && data.avatarUrl.trim().length > 0)
              ? data.avatarUrl
              : (existing?.avatarUrl || null);

            const speedVal = (typeof data.speed === 'number' && !isNaN(data.speed) && data.speed > 0) ? data.speed : 0;
            const isStat = speedVal < 1.8 ? true : (data.isStationary ?? false);
            const isMov = speedVal >= 1.8 && !isStat;
            const actType = speedVal < 1.8 ? 'stationary' : (data.activity ? (data.activity.toLowerCase() as any) : undefined);

            // If member is newly discovered via socket telemetry, create member entry
            if (!existing) {
              const newMember: MemberData = {
                id: data.userId,
                fullName: data.userName || 'Family Member',
                avatarUrl: effectiveAvatar,
                latitude: data.latitude,
                longitude: data.longitude,
                speed: isStat ? 0 : speedVal,
                heading: data.heading,
                batteryLevel: data.batteryLevel,
                isCharging: data.isCharging,
                resolvedAddress: data.resolvedAddress || null,
                stationarySince: data.stationarySince ? new Date(data.stationarySince) : undefined,
                isStationary: isStat,
                isMoving: isMov,
                lastOnlineAt: new Date(),
                lastLocationTime: new Date(data.timestamp || Date.now()),
                isOnline: true,
                role: 'member',
                inBubble: isBubble,
                bubbleRadius: isSelf ? (data.bubbleRadius || 0) : 0,
                bubbleUntil: isSelf ? bubbleUntilDate : undefined,
                activityType: actType,
                activityConfidence: data.activityConfidence,
                activityStartedAt: data.activityStartedAt ? new Date(data.activityStartedAt) : undefined,
              };
              return { ...prev, [data.userId]: newMember };
            }

            const updated: MemberData = {
              ...existing,
              fullName: data.userName || existing.fullName,
              avatarUrl: effectiveAvatar,
              latitude: data.latitude,
              longitude: data.longitude,
              speed: isStat ? 0 : speedVal,
              heading: data.heading,
              batteryLevel: data.batteryLevel,
              isCharging: data.isCharging,
              resolvedAddress: data.resolvedAddress || existing.resolvedAddress || null,
              stationarySince: data.stationarySince ? new Date(data.stationarySince) : existing.stationarySince,
              isStationary: isStat,
              isMoving: isMov,
              lastOnlineAt: new Date(),
              lastLocationTime: new Date(data.timestamp || Date.now()),
              isOnline: true,
              inBubble: isBubble,
              bubbleRadius: isSelf ? (data.bubbleRadius !== undefined ? data.bubbleRadius : existing.bubbleRadius) : 0,
              bubbleUntil: isSelf ? (bubbleUntilDate !== undefined ? bubbleUntilDate : existing.bubbleUntil) : undefined,
              activityType: actType || existing.activityType,
              activityConfidence: data.activityConfidence !== undefined ? data.activityConfidence : existing.activityConfidence,
              activityStartedAt: data.activityStartedAt ? new Date(data.activityStartedAt) : existing.activityStartedAt,
            };
            return { ...prev, [data.userId]: updated };
          });
        }

        // Speed & Movement Notification Check (Never alert on user's own speed!)
        const isSelf = data.userId === currentUserId || notificationService.isSelfUser(data.userId);
        if (!isSelf && data.speed !== undefined && data.speed > 0) {
          const prefs = notificationService.getPreferences();
          if (data.speed >= prefs.speedThresholdKmH) {
            notificationService.notifySpeeding(data.userName || 'Member', data.speed, data.userId, data.avatarUrl);
          }
        }

        // Low Battery Notification Check (Alert circle about other members only)
        if (
          !isSelf &&
          data.batteryLevel !== undefined &&
          data.batteryLevel <= 15 &&
          !data.isCharging
        ) {
          notificationService.notifyLowBattery(
            data.userName || 'Member',
            data.batteryLevel,
            data.userId,
            data.avatarUrl
          );
        }
      };

      client.onSpeedingAlert = (alert) => {
        if (!notificationService.isSelfUser(alert.userId) && alert.userId !== currentUserId) {
          notificationService.notifySpeeding(alert.userName, alert.speed, alert.userId);
        }
      };

      client.onMovementAlert = (alert) => {
        if (!notificationService.isSelfUser(alert.userId) && alert.userId !== currentUserId) {
          notificationService.notifyMovement(alert.userName, alert.speed, alert.userId);
        }
      };

      client.onSafetyAlert = (alert) => {
        if (!notificationService.isSelfUser(alert.userId) && alert.userId !== currentUserId) {
          showToast(`${alert.title}: ${alert.message}`);
          notificationService.notifySafetyAlert(alert.title, alert.message, alert.userId);
        }
        setMembersMap((prev) => {
          const existing = prev[alert.userId];
          if (!existing) return prev;
          const updated: MemberData = {
            ...existing,
            recentSafetyEvent: alert.message.replace(/^.* experienced /i, '').replace(/^Possible distraction detected for .*/i, 'Possible distraction'),
            safetySeverity: alert.severity,
          };
          return { ...prev, [alert.userId]: updated };
        });
      };

      client.onGeofenceAlert = (alert) => {
        // Strict anti-spam rule: NEVER notify the user that they left/arrived at their own place!
        if (notificationService.isSelfUser(alert.userId) || alert.userId === currentUserId) {
          return;
        }

        const verb = alert.event === 'ENTER' ? 'arrived at' : 'left';
        showToast(`📍 ${alert.userName} has ${verb} ${alert.placeName}`);
        setUnreadAlertCount((c) => c + 1);
        setAlertsList((prev) => [
          {
            id: `geo_${Date.now()}_${Math.random()}`,
            title: alert.event === 'ENTER' ? `Arrival: ${alert.placeName}` : `Departure: ${alert.placeName}`,
            desc: `${alert.userName} has ${verb} ${alert.placeName}.`,
            timestamp: new Date().toISOString(),
            time: 'Just now',
            icon: alert.event === 'ENTER' ? 'log-in' : 'log-out',
            color: alert.event === 'ENTER' ? '#10B981' : '#6366F1',
          },
          ...prev,
        ]);
        notificationService.notifyGeofence(alert.userName, alert.placeName, alert.event, alert.userId);
      };

      client.onSOSAlert = (sos) => {
        // Crucial safety rule: Never sound panic siren or display takeover modal on the sender's own device!
        if (sos.userId === currentUserId) {
          return;
        }

        const isSOSEnabled = notificationService.isSOSAlertsEnabled();
        const isSoundEnabled = notificationService.isSoundEnabled();

        // If Emergency SOS broadcast notifications are turned off in settings:
        // Do NOT show the modal, do NOT play siren sound, and do NOT pop notification!
        if (!isSOSEnabled) {
          console.log('[MapScreen] Emergency SOS alert suppressed: SOS broadcasts disabled in notification settings');
          return;
        }

        setIncomingSOS(sos);

        // Only play siren sound if Sound is enabled in notification settings!
        if (isSoundEnabled) {
          sirenService.playSiren();
        }

        setUnreadAlertCount((c) => c + 1);
        setAlertsList((prev) => [
          {
            id: `sos_${Date.now()}`,
            title: '🚨 Emergency SOS Triggered',
            desc: `${sos.userName} triggered an SOS distress alert in your circle!`,
            timestamp: new Date().toISOString(),
            time: 'Just now',
            icon: 'warning',
            color: '#EF4444',
          },
          ...prev,
        ]);
        notificationService.notifySOS(sos.userName, sos.phone, sos.userId);
      };

      client.onSOSResolved = (data) => {
        if (incomingSOS?.userId === data.userId) {
          sirenService.stopSiren();
          setIncomingSOS(null);
        }
        showToast(`✅ ${data.userName || 'Family member'} marked safe. Emergency SOS resolved.`);
      };

      client.onAddressResolved = (userId, address) => {
        setMembersMap((prev) => {
          if (!prev[userId]) return prev;
          return {
            ...prev,
            [userId]: { ...prev[userId], resolvedAddress: address },
          };
        });
      };

      client.onLiveReaction = (data) => {
        const emoji = data.emoji || '💖';
        const label = data.label || 'Reaction';
        const sender = data.senderName || 'Family member';
        showToast(`${sender} sent ${emoji} ${label}!`);

        const targetMember = membersMap[data.targetUserId] || membersMap[data.senderId];
        if (targetMember && targetMember.latitude && targetMember.longitude) {
          mapRef.current?.triggerReaction(targetMember.latitude, targetMember.longitude, emoji);
        } else if (myPosition) {
          mapRef.current?.triggerReaction(myPosition.latitude, myPosition.longitude, emoji);
        }
      };

      client.onCheckIn = (data) => {
        showToast(`📍 ${data.userName} checked in at ${data.address || 'Current Location'}!`);
        setUnreadAlertCount((c) => c + 1);
        setAlertsList((prev) => [
          {
            id: `chk_${Date.now()}`,
            title: `Check-in from ${data.userName}`,
            desc: `${data.userName} checked in at ${data.address || 'Current Location'}.`,
            timestamp: new Date().toISOString(),
            time: 'Just now',
            icon: 'checkmark-circle',
            color: Colors.primary,
          },
          ...prev,
        ]);
      };

      client.onChatMessage = (msg) => {
        setChatMessages((prev) => {
          const existingIndex = prev.findIndex(
            (m) =>
              m.id === msg.id ||
              (m.id.startsWith('temp-') &&
                m.content === msg.content &&
                m.userId === msg.userId)
          );
          if (existingIndex >= 0) {
            const updated = [...prev];
            updated[existingIndex] = msg;
            return updated;
          }
          return [...prev, msg];
        });
        if (msg.userId !== currentUserId) {
          // Only show banner if user is not currently inside circle chat
          if (!showChatModalRef.current) {
            notificationService.notifyChat(msg.userName, msg.content, msg.userId, msg.avatarUrl, false);
          }
        }
      };

      client.onDirectMessage = (msg) => {
        const activePeerId = directChatPeerRef.current?.id;
        if (activePeerId && (msg.senderId === activePeerId || msg.recipientId === activePeerId)) {
          setDirectMessages((prev) => {
            const existingIndex = prev.findIndex(
              (m) =>
                m.id === msg.id ||
                (m.id.startsWith('temp-') &&
                  m.content === msg.content &&
                  m.senderId === msg.senderId)
            );
            if (existingIndex >= 0) {
              const updated = [...prev];
              updated[existingIndex] = msg;
              return updated;
            }
            return [...prev, msg];
          });
        }
        if (msg.senderId !== currentUserId) {
          // Only show banner if user is not actively chatting with this specific sender in direct chat
          const isDirectChattingWithSender = showDirectChatRef.current && activePeerId === msg.senderId;
          if (!isDirectChattingWithSender) {
            notificationService.notifyChat(msg.senderName, msg.content, msg.senderId, msg.senderAvatar, true);
          }
        }
      };

      client.onTypingStatus = (event) => {
        if (event.userId === currentUserId) return;

        if (event.isTyping) {
          setGroupTypingUsers((prev) => ({ ...prev, [event.userId]: event.userName }));

          if (groupTypingTimersRef.current[event.userId]) {
            clearTimeout(groupTypingTimersRef.current[event.userId]);
          }
          groupTypingTimersRef.current[event.userId] = setTimeout(() => {
            setGroupTypingUsers((prev) => {
              const updated = { ...prev };
              delete updated[event.userId];
              return updated;
            });
            delete groupTypingTimersRef.current[event.userId];
          }, 4000);
        } else {
          if (groupTypingTimersRef.current[event.userId]) {
            clearTimeout(groupTypingTimersRef.current[event.userId]);
            delete groupTypingTimersRef.current[event.userId];
          }
          setGroupTypingUsers((prev) => {
            const updated = { ...prev };
            delete updated[event.userId];
            return updated;
          });
        }
      };

      client.onDirectTypingStatus = (event) => {
        const activePeerId = directChatPeerRef.current?.id;
        if (activePeerId && event.senderId === activePeerId) {
          if (event.isTyping) {
            setIsDirectPeerTyping(true);
            if (directTypingTimerRef.current) {
              clearTimeout(directTypingTimerRef.current);
            }
            directTypingTimerRef.current = setTimeout(() => {
              setIsDirectPeerTyping(false);
              directTypingTimerRef.current = null;
            }, 4000);
          } else {
            if (directTypingTimerRef.current) {
              clearTimeout(directTypingTimerRef.current);
              directTypingTimerRef.current = null;
            }
            setIsDirectPeerTyping(false);
          }
        }
      };

      // Real-time presence change event from server
      client.onPresenceChange = (presenceData) => {
        setMembersMap((prev) => {
          const target = prev[presenceData.userId];
          if (!target) return prev;
          return {
            ...prev,
            [presenceData.userId]: {
              ...target,
              isOnline: presenceData.isOnline,
              lastOnlineAt: presenceData.lastOnlineAt ? new Date(presenceData.lastOnlineAt) : new Date(),
            },
          };
        });
      };

      // Socket status change
      client.onStatusChange = (connected) => {
        if (connected) {
          setMembersMap((prev) => {
            const self = prev[currentUserId];
            if (!self) return prev;
            return {
              ...prev,
              [currentUserId]: {
                ...self,
                isOnline: true,
                lastOnlineAt: new Date(),
              },
            };
          });
        }
      };

      // 0ms Real-Time Member Joined via Socket
      client.onMemberJoined = (event) => {
        if (event.circleId !== circleId) return;
        const m = event.member;
        showToast(`🎉 ${m.fullName} joined the circle!`);
        notificationService.notifyMemberJoined(m.fullName, m.id);

        setAlertsList((prev) => [
          {
            id: `join_${Date.now()}`,
            title: 'New Member Joined',
            desc: `${m.fullName} has joined your family circle!`,
            timestamp: new Date().toISOString(),
            time: 'Just now',
            icon: 'person-add',
            color: Colors.primary,
          },
          ...prev,
        ]);
        setUnreadAlertCount((c) => c + 1);

        setMembersMap((prev) => {
          const newMember: MemberData = {
            id: m.id,
            fullName: m.fullName,
            phone: m.phone || null,
            avatarUrl: m.avatarUrl || null,
            role: m.role || 'member',
            batteryLevel: m.batteryLevel ?? 85,
            isCharging: !!m.isBatteryCharging,
            latitude: (m.latitude != null && !isNaN(Number(m.latitude))) ? Number(m.latitude) : null as any,
            longitude: (m.longitude != null && !isNaN(Number(m.longitude))) ? Number(m.longitude) : null as any,
            speed: 0,
            heading: 0,
            resolvedAddress: m.address || null,
            isStationary: true,
            isMoving: false,
            isOnline: Boolean(m.isOnline),
            lastOnlineAt: m.isOnline ? new Date() : new Date(Date.now() - 300000),
          };
          return { ...prev, [m.id]: newMember };
        });

        setCircles((prev) =>
          prev.map((c) => (c.id === circleId ? { ...c, memberCount: (c.memberCount || 1) + 1 } : c))
        );
      };

      // Real-Time Member Left via Socket
      client.onMemberLeft = (event) => {
        if (event.circleId !== circleId) return;
        showToast(`${event.userName || 'A member'} left the circle.`);
        setMembersMap((prev) => {
          const updated = { ...prev };
          delete updated[event.userId];
          return updated;
        });
        setCircles((prev) =>
          prev.map((c) =>
            c.id === circleId ? { ...c, memberCount: Math.max(1, (c.memberCount || 2) - 1) } : c
          )
        );
      };

      // Real-Time Circle Updated via Socket
      client.onCircleUpdated = (event) => {
        if (event.circleId === circleId) {
          if (event.name) showToast(`Circle updated to "${event.name}"`);
          setSelectedCircle((prev) => (prev ? {
            ...prev,
            name: event.name || prev.name,
            circleType: event.circleType || prev.circleType,
            badgeEmoji: event.badgeEmoji || prev.badgeEmoji,
            imageUrl: event.imageUrl !== undefined ? event.imageUrl : prev.imageUrl,
            distanceUnit: (event.distanceUnit as any) || prev.distanceUnit,
          } : prev));
        }
        setCircles((prev) =>
          prev.map((c) => (c.id === event.circleId ? {
            ...c,
            name: event.name || c.name,
            circleType: event.circleType || c.circleType,
            badgeEmoji: event.badgeEmoji || c.badgeEmoji,
            imageUrl: event.imageUrl !== undefined ? event.imageUrl : c.imageUrl,
            distanceUnit: (event.distanceUnit as any) || c.distanceUnit,
          } : c))
        );
        syncService.onRemoteCircleUpdated(event.circleId, event);
      };

      // Real-Time Circle Custom Meta (Type, Badge Emoji, Cover) via Socket
      client.onCircleMetaUpdated = (event) => {
        circleCustomizationService.applyRemoteMeta(event.circleId, {
          circleType: event.circleType as any,
          badgeEmoji: event.badgeEmoji,
          imageUri: event.imageUrl || undefined,
          distanceUnit: event.distanceUnit as any,
        });
        setCircles((prev) =>
          prev.map((c) =>
            c.id === event.circleId
              ? {
                  ...c,
                  circleType: event.circleType || c.circleType,
                  badgeEmoji: event.badgeEmoji || c.badgeEmoji,
                  imageUrl: event.imageUrl !== undefined ? event.imageUrl : c.imageUrl,
                  distanceUnit: (event.distanceUnit as any) || c.distanceUnit,
                }
              : c
          )
        );
        syncService.onRemoteCircleUpdated(event.circleId, event);
      };

      // Real-Time Circle Deleted via Socket
      client.onCircleDeleted = (event) => {
        if (event.circleId === circleId) {
          showToast('Circle was deleted by owner');
          refreshCircles();
        }
      };

      // Real-Time Place Created via Socket
      client.onPlaceCreated = (event) => {
        if (event.circleId === circleId) {
          const p = event.place;
          showToast(`📍 Place added: ${p.name}`);
          setPlacesList((prev) => {
            if (prev.some((item) => item.id === p.id)) return prev;
            return [p, ...prev];
          });
          syncService.onRemotePlaceCreated(event.circleId, p);
        }
      };

      // Real-Time Place Updated via Socket
      client.onPlaceUpdated = (event) => {
        if (event.circleId === circleId) {
          const p = event.place;
          setPlacesList((prev) => prev.map((item) => item.id === p.id ? { ...item, ...p } : item));
          syncService.onRemotePlaceUpdated(event.circleId, p);
        }
      };

      // Real-Time Place Deleted via Socket
      client.onPlaceDeleted = (event) => {
        if (event.circleId === circleId) {
          setPlacesList((prev) => prev.filter((item) => item.id !== event.placeId));
          syncService.onRemotePlaceDeleted(event.circleId, event.placeId);
        }
      };

      // Real-Time Member Role Updated via Socket
      client.onMemberRoleUpdated = (event) => {
        if (event.circleId !== circleId) return;
        setMembersMap((prev) => {
          if (!prev[event.userId]) return prev;
          const memberName = prev[event.userId].fullName;
          showToast(`🎖️ ${memberName}'s role updated to ${event.newRole}`);
          return {
            ...prev,
            [event.userId]: {
              ...prev[event.userId],
              role: event.newRole,
            },
          };
        });
        if (event.userId === currentUserId) {
          setSelectedCircle((prev) => (prev ? { ...prev, role: event.newRole } : prev));
          setCircles((prev) =>
            prev.map((c) => (c.id === circleId ? { ...c, role: event.newRole } : c))
          );
        }
      };

      // Real-Time Member Removed via Socket
      client.onMemberRemoved = (event) => {
        if (event.circleId !== circleId) return;
        if (event.userId === currentUserId) {
          showToast('You have been removed from this circle.');
          refreshCircles();
          return;
        }
        showToast(`${event.userName || 'A member'} was removed from the circle.`);
        setMembersMap((prev) => {
          const updated = { ...prev };
          delete updated[event.userId];
          return updated;
        });
        setCircles((prev) =>
          prev.map((c) =>
            c.id === circleId ? { ...c, memberCount: Math.max(1, (c.memberCount || 2) - 1) } : c
          )
        );
      };

      // Real-Time Invite Code Regenerated via Socket
      client.onInviteCodeRegenerated = (event) => {
        if (event.circleId !== circleId) return;
        showToast(`🔑 Invite code refreshed: ${event.newInviteCode}`);
        setSelectedCircle((prev) => (prev ? { ...prev, inviteCode: event.newInviteCode } : prev));
        setCircles((prev) =>
          prev.map((c) => (c.id === event.circleId ? { ...c, inviteCode: event.newInviteCode } : c))
        );
      };

      // Real-Time In-App Push Notification via Socket
      client.onNotificationCreated = (event) => {
        if (event.circleId && event.circleId !== circleId) return;
        notificationService.triggerNotification({
          id: event.id || String(Date.now()),
          type: 'info',
          title: event.title,
          message: event.body,
          timestamp: Date.now(),
          actionPayload: event.data,
        });
        setUnreadAlertCount((c) => c + 1);
      };


      // Real-Time Nicknames Updated via Socket
      client.onNicknameUpdated = (event) => {
        if (event.userId === currentUserId) {
          setNicknames((prev) => ({ ...prev, [event.targetUserId]: event.nickname }));
          NicknameService.applyRemoteNickname(currentUserId, event.circleId, event.targetUserId, event.nickname);
        }
      };

      client.onNicknameDeleted = (event) => {
        if (event.userId === currentUserId) {
          setNicknames((prev) => {
            const next = { ...prev };
            delete next[event.targetUserId];
            return next;
          });
          NicknameService.applyRemoteNickname(currentUserId, event.circleId, event.targetUserId, '');
        }
      };

      // Real-Time Favorite Member Toggled via Socket
      client.onFavoritesUpdated = (event) => {
        if (event.userId === currentUserId) {
          setFavoriteMemberIds((prev) => {
            const next = event.isFavorite
              ? Array.from(new Set([...prev, event.favoriteUserId]))
              : prev.filter((id) => id !== event.favoriteUserId);
            syncService.onRemoteFavoritesUpdated(event.circleId, event.favoriteUserId, event.isFavorite);
            return next;
          });
        }
      };

      // Real-Time Privacy Bubble Status via Socket (Discreet Ghost Mode: Self-only)
      client.onBubbleStatusChanged = (event) => {
        if (event.circleId === circleId) {
          // Privacy rule: Ghost mode is strictly private to the self user.
          // Other circle members are never notified and never receive ghost status.
          if (event.userId !== currentUserId) {
            return;
          }
          const isActive = Boolean(event.bubbleUntil && new Date(event.bubbleUntil).getTime() > Date.now());
          setMembersMap((prev) => {
            const target = prev[event.userId];
            if (!target) return prev;

            return {
              ...prev,
              [event.userId]: {
                ...target,
                inBubble: isActive,
                bubbleUntil: event.bubbleUntil ? new Date(event.bubbleUntil) : null,
                bubbleRadius: event.bubbleRadius || 0,
              },
            };
          });
        }
      };

      // Real-Time Profile Updated via Socket
      client.onProfileUpdated = (event) => {
        setMembersMap((prev) => {
          const target = prev[event.userId];
          if (!target) return prev;
          return {
            ...prev,
            [event.userId]: {
              ...target,
              fullName: event.fullName !== undefined ? event.fullName : target.fullName,
              avatarUrl: event.avatarUrl !== undefined ? event.avatarUrl : target.avatarUrl,
              phone: event.phone !== undefined ? event.phone : target.phone,
            },
          };
        });
      };

      // Real-Time User Preferences Updated via Socket
      client.onUserPreferencesUpdated = (event) => {
        if (event.userId === currentUserId && event.preferences) {
          const np = event.preferences.notificationPreferences || {};
          notificationService.updatePreferences({
            soundEnabled: event.preferences.sound_enabled ?? np.soundEnabled ?? undefined,
            enabled: event.preferences.notifications_enabled ?? event.preferences.safetyNotificationsEnabled ?? np.enabled ?? undefined,
            speedingAlerts: event.preferences.speed_alerts ?? np.speedingAlerts ?? undefined,
            speedThresholdKmH: event.preferences.speed_threshold_kmh ?? np.speedThresholdKmH ?? undefined,
            geofenceAlerts: event.preferences.geofence_alerts ?? np.geofenceAlerts ?? undefined,
            sosAlerts: event.preferences.sos_alerts ?? np.sosAlerts ?? undefined,
            lowBatteryAlerts: event.preferences.low_battery_alerts ?? np.lowBatteryAlerts ?? undefined,
          }).catch(() => {});
          const unit = event.preferences.distanceUnit || event.preferences.distance_unit;
          if (unit) {
            distancePreferencesService.setPreferences({
              unit: unit === 'imperial' ? 'imperial' : 'metric',
            }).catch(() => {});
          }
          if (event.preferences.map_style) {
            const matched = ALL_MAP_STYLES.find((s) => s.id === event.preferences.map_style);
            if (matched) {
              setActiveMapStyle(matched);
              mapRef.current?.setMapStyle(matched);
            }
          }
        }
      };

      client.connect();
      wsClientRef.current = client;
    },
    // NOTE: intentionally omitting membersMap and myPosition from deps.
    // Those are accessed via closures inside callbacks (onLiveReaction, onMemberJoined)
    // and the values there are acceptable to be slightly stale — the tradeoff avoids
    // reconnecting the WebSocket on every GPS update or member telemetry tick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [backendWsUrl, currentUserId, showToast]
  );

  // 4a. One-shot initial GPS acquisition on mount so map locates user immediately
  useEffect(() => {
    let isMounted = true;
    (async () => {
      try {
        const { status } = await Location.getForegroundPermissionsAsync();
        if (status === 'granted') {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          if (!isMounted) return;
          const pos = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            heading: loc.coords.heading || 0,
          };
          setMyPosition(pos);
          setMembersMap((prev) => {
            const self = prev[currentUserId];
            return {
              ...prev,
              [currentUserId]: {
                id: currentUserId,
                fullName: displayName.replace(/\s*\(You\)/gi, '').trim() || displayName,
                avatarUrl: currentUserAvatar || authService.getUserAvatar(),
                role: self?.role || 'owner',
                latitude: pos.latitude,
                longitude: pos.longitude,
                speed: (loc.coords.speed || 0) * 3.6,
                heading: pos.heading,
                batteryLevel: self?.batteryLevel ?? 100,
                isCharging: self?.isCharging ?? false,
                isStationary: (loc.coords.speed || 0) < 0.8,
                isMoving: (loc.coords.speed || 0) >= 0.8,
                lastOnlineAt: new Date(),
                isOnline: true,
                inBubble: self?.inBubble,
                bubbleRadius: self?.bubbleRadius,
                bubbleUntil: self?.bubbleUntil,
                joinedAt: self?.joinedAt,
                createdAt: self?.createdAt,
              },
            };
          });
          if (!hasCenteredInitialRef.current) {
            hasCenteredInitialRef.current = true;
            mapRef.current?.animateToPosition(pos.latitude, pos.longitude, 14.8);
          }
        }
      } catch (err) {
        console.warn('[MapScreen] Initial GPS acquisition:', err);
      }
    })();
    return () => {
      isMounted = false;
    };
  }, [currentUserId, displayName, currentUserAvatar]);

  // 4b. Start Adaptive Location Engine (runs continuously, even without a circle)
  useEffect(() => {
    const engine = new AdaptiveLocationEngine({
      userId: currentUserId,
      circleId: selectedCircle?.id || '',
      userName: displayName,
      onTelemetry: (ping) => {
        if (selectedCircle) {
          const isWsActive = Boolean(wsClientRef.current?.isConnected);
          if (isWsActive) {
            wsClientRef.current?.sendTelemetry(ping);
          } else {
            authService.syncTelemetry(backendWsUrl, ping).catch(() => {});
          }
        }

        // Direct smooth live location handoff to MapView:
        mapRef.current?.updateLiveLocation?.({
          memberId: currentUserId,
          latitude: ping.latitude,
          longitude: ping.longitude,
          heading: ping.heading,
          speed: ping.speed,
          accuracy: ping.accuracy,
          timestamp: ping.timestamp,
          activity: ping.activity,
        });

        setMyPosition({
          latitude: ping.latitude,
          longitude: ping.longitude,
          heading: ping.heading,
          speed: ping.speed,
          accuracy: ping.accuracy,
          timestamp: ping.timestamp,
          activity: ping.activity,
        });

        setMembersMap((prev) => {
          const self = prev[currentUserId];
          const updatedSelf: MemberData = {
            id: currentUserId,
            fullName: displayName.replace(/\s*\(You\)/gi, '').trim() || displayName,
            avatarUrl: currentUserAvatar || authService.getUserAvatar(),
            role: self?.role || selectedCircle?.role || 'owner',
            latitude: ping.latitude,
            longitude: ping.longitude,
            speed: ping.speed,
            heading: ping.heading,
            batteryLevel: ping.batteryLevel,
            isCharging: ping.isCharging,
            resolvedAddress: self?.resolvedAddress,
            stationarySince: self?.stationarySince || new Date(),
            isStationary: ping.speed < 1.8,
            isMoving: (ping.speed || 0) >= 1.8,
            lastOnlineAt: new Date(),
            isOnline: true,
            inBubble: self?.inBubble,
            bubbleRadius: self?.bubbleRadius,
            bubbleUntil: self?.bubbleUntil,
            joinedAt: self?.joinedAt,
            createdAt: self?.createdAt,
            activityType: ping.activity ? (ping.activity.toLowerCase() as any) : self?.activityType,
            activityConfidence: ping.activityConfidence !== undefined ? ping.activityConfidence : self?.activityConfidence,
            activityStartedAt: ping.activityStartedAt ? new Date(ping.activityStartedAt) : self?.activityStartedAt,
          };
          return { ...prev, [currentUserId]: updatedSelf };
        });

        interpolatorRef.current?.updateTarget({
          memberId: currentUserId,
          newPosition: { latitude: ping.latitude, longitude: ping.longitude },
          newHeading: ping.heading,
          speed: ping.speed,
          accuracy: ping.accuracy,
          timestamp: ping.timestamp,
          activity: ping.activity,
        });

        if (!hasCenteredInitialRef.current) {
          hasCenteredInitialRef.current = true;
          mapRef.current?.animateToPosition(ping.latitude, ping.longitude, 14.8);
        }
      },
    });

    engine.start().catch((err) => {
      console.warn('[MapScreen] Location engine start error:', err);
    });

    locationEngineRef.current = engine;

    return () => {
      engine.dispose();
    };
  }, [currentUserId, displayName, currentUserAvatar, selectedCircle?.id, backendWsUrl]);

  // 4c. Real-Time Hardware Compass / Orientation Sensor Fusion
  useEffect(() => {
    const onHeadingUpdate = (heading: number) => {
      // Direct IPC to Leaflet to rotate the beam with zero React re-renders or DOM recreations
      mapRef.current?.updateUserHeading?.(heading);
    };

    deviceHeadingService.start(onHeadingUpdate).catch((err) => {
      console.warn('[MapScreen] DeviceHeadingService start error:', err);
    });

    return () => {
      deviceHeadingService.stop(onHeadingUpdate);
    };
  }, []);

  // 5. Load Real Circles from Database for this Authenticated User
  const refreshCircles = useCallback(async () => {
    setIsLoadingCircles(true);
    try {
      const userCircles = await authService.fetchUserCircles(backendWsUrl);
      setCircles(userCircles);
      if (currentUserId) {
        syncService.setCachedCircles(currentUserId, userCircles);
      }

      if (userCircles.length > 0) {
        const lastCircleId = currentUserId ? await syncService.getCachedLastSelectedCircle(currentUserId) : null;
        const active = (selectedCircle?.id && userCircles.find((c) => c.id === selectedCircle.id))
          || (lastCircleId && userCircles.find((c) => c.id === lastCircleId))
          || userCircles[0];
        setSelectedCircle(active);
        authService.setActiveCircle(active);
        if (currentUserId) {
          syncService.setContext(currentUserId, active.id, backendWsUrl);
          syncService.setCachedLastSelectedCircle(currentUserId, active.id);
        }
        initWebSocket(active.id);
        fetchCircleMembers(active.id);
        authService.fetchCircleMessages(backendWsUrl, active.id).then((msgs) => {
          setChatMessages(msgs);
          syncService.setCachedChatMessages(active.id, msgs);
        });
      } else {
        setSelectedCircle(null);
        authService.setActiveCircle(null);
        setChatMessages([]);
        wsClientRef.current?.dispose();
        // Preserve user's own location pin in membersMap
        setMembersMap((prev) => {
          const self = prev[currentUserId];
          if (self) {
            return { [currentUserId]: self };
          }
          if (myPosition) {
            return {
              [currentUserId]: {
                id: currentUserId,
                fullName: displayName.replace(/\s*\(You\)/gi, '').trim() || displayName,
                avatarUrl: currentUserAvatar || authService.getUserAvatar(),
                role: 'owner',
                latitude: myPosition.latitude,
                longitude: myPosition.longitude,
                speed: 0,
                heading: myPosition.heading || 0,
                batteryLevel: 100,
                isCharging: false,
                isStationary: true,
                isMoving: false,
                lastOnlineAt: new Date(),
                isOnline: true,
              },
            };
          }
          return {};
        });
      }
    } catch (err) {
      console.warn('[MapScreen] Error loading circles:', err);
    } finally {
      setIsLoadingCircles(false);
    }
  }, [backendWsUrl, fetchCircleMembers, initWebSocket, selectedCircle?.id, currentUserId, displayName, currentUserAvatar, myPosition]);

  const loadMessages = useCallback(async (circleId: string) => {
    // 0. Pre-load cached chat messages immediately
    syncService.getCachedChatMessages(circleId).then((cached) => {
      if (cached && cached.length > 0) setChatMessages(cached);
    });
    setIsLoadingMessages(true);
    try {
      const msgs = await authService.fetchCircleMessages(backendWsUrl, circleId);
      setChatMessages(msgs);
      syncService.setCachedChatMessages(circleId, msgs);
    } finally {
      setIsLoadingMessages(false);
    }
  }, [backendWsUrl]);

  const handleSendChatMessage = useCallback(async (
    content: string,
    messageType: 'text' | 'preset' | 'location' = 'text'
  ) => {
    if (!selectedCircle) return;
    const cleanName = displayName.replace(/\s*\(You\)/gi, '').trim() || displayName;
    const avatar = currentUserAvatar || authService.getUserAvatar();

    // 0ms Optimistic UI: display immediately in group chat!
    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const optimisticMessage: ChatMessage = {
      id: tempId,
      circleId: selectedCircle.id,
      userId: currentUserId,
      userName: cleanName,
      avatarUrl: avatar,
      content,
      messageType,
      createdAt: new Date().toISOString(),
    };

    setChatMessages((prev) => [...prev, optimisticMessage]);

    const sentViaWs = wsClientRef.current?.sendChatMessage(
      content,
      messageType,
      cleanName,
      avatar
    );

    if (!sentViaWs) {
      try {
        const saved = await authService.sendCircleMessage(
          backendWsUrl,
          selectedCircle.id,
          content,
          messageType
        );
        if (saved) {
          setChatMessages((prev) => {
            const filtered = prev.filter((m) => m.id !== tempId);
            if (filtered.some((m) => m.id === saved.id)) return filtered;
            return [...filtered, saved];
          });
        }
      } catch (err) {
        console.warn('[MapScreen] Failed to send circle message via REST:', err);
      }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCircle, backendWsUrl, currentUserId, displayName, currentUserAvatar]);

  const handleOpenDirectChat = useCallback(async (peer: MemberData) => {
    if (!selectedCircle) return;
    setDirectChatPeer(peer);
    directChatPeerRef.current = peer;
    setShowDirectChat(true);
    setIsLoadingDirectMessages(true);
    try {
      const msgs = await authService.fetchDirectMessages(
        backendWsUrl,
        selectedCircle.id,
        peer.id
      );
      setDirectMessages(msgs);
    } catch (err) {
      console.warn('[MapScreen] Error fetching direct messages:', err);
    } finally {
      setIsLoadingDirectMessages(false);
    }
  }, [selectedCircle, backendWsUrl]);

  const handleSendDirectMessage = async (
    content: string,
    messageType: 'text' | 'preset' | 'location' = 'text'
  ) => {
    if (!selectedCircle || !directChatPeer) return;

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`;
    const optimisticMessage: DirectChatMessage = {
      id: tempId,
      circleId: selectedCircle.id,
      senderId: currentUserId,
      senderName: displayName,
      recipientId: directChatPeer.id,
      content,
      messageType,
      createdAt: new Date().toISOString(),
    };

    setDirectMessages((prev) => [...prev, optimisticMessage]);

    const sentViaWs = wsClientRef.current?.sendDirectMessage(
      directChatPeer.id,
      content,
      messageType
    );

    if (!sentViaWs) {
      try {
        const saved = await authService.sendDirectMessage(
          backendWsUrl,
          selectedCircle.id,
          directChatPeer.id,
          content,
          messageType
        );
        if (saved) {
          setDirectMessages((prev) => {
            const idx = prev.findIndex((m) => m.id === tempId);
            if (idx >= 0) {
              const updated = [...prev];
              updated[idx] = saved;
              return updated;
            }
            if (prev.some((m) => m.id === saved.id)) return prev;
            return [...prev, saved];
          });
        }
      } catch (err) {
        console.warn('[MapScreen] Failed to send direct message via REST fallback:', err);
      }
    }
  };

  const handleGroupTypingStatus = useCallback(
    (isTyping: boolean) => {
      wsClientRef.current?.sendTypingStatus(isTyping, displayName);
    },
    [displayName]
  );

  const handleDirectTypingStatus = useCallback(
    (isTyping: boolean) => {
      const activePeerId = directChatPeerRef.current?.id;
      if (activePeerId) {
        wsClientRef.current?.sendDirectTypingStatus(activePeerId, isTyping, displayName);
      }
    },
    [displayName]
  );

  useEffect(() => {
    // 1. Instant 0ms Cold Cache Hydration (WhatsApp/Google style)
    if (currentUserId) {
      Promise.all([
        syncService.getCachedCircles(currentUserId),
        syncService.getCachedLastSelectedCircle(currentUserId),
      ]).then(([cachedCircles, lastCircleId]) => {
        if (cachedCircles && cachedCircles.length > 0) {
          setCircles(cachedCircles);
          const active = (lastCircleId && cachedCircles.find((c) => c.id === lastCircleId)) || cachedCircles[0];
          setSelectedCircle(active);
          authService.setActiveCircle(active);
          syncService.setContext(currentUserId, active.id, backendWsUrl);

          // Hydrate cached members, places, alerts, favorites, chat messages immediately
          syncService.getCachedMembers(active.id).then((cachedMembers) => {
            if (cachedMembers && cachedMembers.length > 0) {
              const memberMap: Record<string, MemberData> = {};
              cachedMembers.forEach((m) => {
                memberMap[m.id] = m;
              });
              setMembersMap((prev) => ({ ...memberMap, ...prev }));
            }
          });
          syncService.getCachedPlaces(active.id).then((cachedPlaces) => {
            if (cachedPlaces && cachedPlaces.length > 0) {
              setPlacesList(cachedPlaces);
            }
          });
          syncService.getCachedFavorites(currentUserId, active.id).then((cachedFavs) => {
            if (cachedFavs && cachedFavs.length > 0) {
              setFavoriteMemberIds(cachedFavs);
            }
          });
          syncService.getCachedAlerts(active.id).then((cachedAlerts) => {
            if (cachedAlerts && cachedAlerts.length > 0) {
              setAlertsList(cachedAlerts);
              setUnreadAlertCount(cachedAlerts.length);
            }
          });
          syncService.getCachedChatMessages(active.id).then((cachedMsgs) => {
            if (cachedMsgs && cachedMsgs.length > 0) {
              setChatMessages(cachedMsgs);
            }
          });
        }
      });
    }

    // 2. Fetch fresh from cloud database in background
    refreshCircles();
    return () => {
      wsClientRef.current?.dispose();
    };
  }, [backendWsUrl, currentUserId]);

  // Handlers for Map Actions
  // From Member List: open profile and animate to position (centered in visible top-half map)
  const handleSelectMember = useCallback((member: MemberData) => {
    hapticService.selection();
    setIsSheetExpanded(false);
    setSelectedMember(member);
    setFocusedMemberId(member.id);
    // Slide profile drawer from bottom up to mid (half screen)
    setMemberRestoreHalfKey((prev) => prev + 1);
    // Start live map follow — map will continuously pan to this member as they move
    mapRef.current?.setFollowingMember?.(member.id);
    if (member.latitude && member.longitude) {
      // Calculate exact center of visible map area between top floating header and half-screen drawer
      const topHeaderBottom = 105;
      const drawerHeight = Math.round(SCREEN_HEIGHT * 0.48);
      const drawerTop = SCREEN_HEIGHT - drawerHeight;
      const visibleCenterY = (topHeaderBottom + drawerTop) / 2;
      // Avatar icon visual center is ~35px above GPS anchor point
      const targetGpsY = visibleCenterY + 35;
      const halfScreenMapOffset = Math.round(SCREEN_HEIGHT * 0.5 - targetGpsY);
      mapRef.current?.animateToPosition(member.latitude, member.longitude, 15.0, halfScreenMapOffset);
    } else {
      showToast(`${member.fullName} has not reported a GPS fix yet.`);
    }
  }, [showToast]);

  const handleRecenterMember = useCallback((member: MemberData) => {
    hapticService.selection();
    setMemberRestoreHalfKey((prev) => prev + 1);
    mapRef.current?.setFollowingMember?.(member.id);
    if (member.latitude && member.longitude) {
      const topHeaderBottom = 105;
      const drawerHeight = Math.round(SCREEN_HEIGHT * 0.48);
      const drawerTop = SCREEN_HEIGHT - drawerHeight;
      const visibleCenterY = (topHeaderBottom + drawerTop) / 2;
      const targetGpsY = visibleCenterY + 35;
      const halfScreenMapOffset = Math.round(SCREEN_HEIGHT * 0.5 - targetGpsY);
      mapRef.current?.animateToPosition(member.latitude, member.longitude, 15.0, halfScreenMapOffset);
    }
  }, []);

  const handleMapDragStart = useCallback(() => {
    if (selectedMemberRef.current) {
      mapRef.current?.setFollowingMember?.(null);
      setMemberCollapseToPeekKey((prev) => prev + 1);
    }
  }, []);

  // Stable reset callback to wipe all temporary map overlays and additional preview data
  const resetMapOverlays = useCallback(() => {
    mapRef.current?.clearBubble();
    mapRef.current?.clearTimelineRoute();
    mapRef.current?.clearRouteReplay();
    mapRef.current?.resetOverlays?.();
    setActiveTimelineRouteUser(null);
  }, []);

  // Stable callbacks for MapView props — prevents MapView from re-mounting on every render
  const handleMapDeselect = useCallback(() => {
    setSelectedMember(null);
    setFocusedMemberId(null);
    // Stop following any member when map is tapped to dismiss
    mapRef.current?.setFollowingMember?.(null);
    resetMapOverlays();
  }, [resetMapOverlays]);

  const handleViewportChange = useCallback((viewport: MapViewportInfo) => {
    setMapViewport(viewport);
  }, []);

  // When user clicks on the dynamic user direction profile (DynamicMemberRadar beacon):
  const handleRadarMemberPress = useCallback((member: MemberData) => {
    hapticService.light();
    handleSelectMember(member);
  }, [handleSelectMember]);

  // From Map marker / Olympic cluster ring:
  // Open user profile in half screen and center on top half map directly
  const handleMapMemberPress = useCallback((member: MemberData) => {
    handleSelectMember(member);
  }, [handleSelectMember]);

  const handleCenterAll = useCallback(() => {
    const list = Object.values(membersMap).filter((m) => m.latitude && m.longitude);
    if (list.length > 0) {
      mapRef.current?.fitBounds(list);
    } else if (myPosition) {
      mapRef.current?.animateToPosition(myPosition.latitude, myPosition.longitude, 14.8);
    }
  }, [membersMap, myPosition]);
  const handleCacheProgressUpdate = useCallback((p: CacheProgress) => {
    setCacheProgress(p);
    if (p.isDone) setIsCachingTiles(false);
  }, []);

  // Stable tab-switch handler so BottomNavBar never re-renders and records navigation history
  const handleNavTabSelect = useCallback((tab: BottomNavTab) => {
    if (tab === 'location') {
      resetMapOverlays();
    }
    setTabPullUpTriggers((prev) => ({
      ...prev,
      [tab]: prev[tab] + 1,
    }));
    if (tabHistoryRef.current[tabHistoryRef.current.length - 1] !== tab) {
      tabHistoryRef.current.push(tab);
      if (tabHistoryRef.current.length > 25) {
        tabHistoryRef.current = tabHistoryRef.current.slice(-15);
      }
    }
    setInternalActiveNavTab(tab);
    onNavTabChange?.(tab);
    setIsSheetExpanded(false);
    setSelectedMember((prev) => (prev ? null : prev));
  }, [onNavTabChange, resetMapOverlays]);

  // Unified Deep-Link Navigation for both In-App Banners and Native System Notifications
  const handleOpenNotificationTarget = useCallback((notif: {
    type?: string;
    userId?: string;
    userName?: string;
    actionPayload?: any;
  }) => {
    if (!notif) return;
    const targetUserId = notif.userId || notif.actionPayload?.memberId;
    const targetMember = targetUserId
      ? (membersMap[targetUserId] || Object.values(membersMap).find((m) => m.id === targetUserId))
      : (notif.userName ? Object.values(membersMap).find((m) => m.fullName.toLowerCase() === notif.userName?.toLowerCase()) : null);

    if (notif.type === 'chat') {
      const isDirect = notif.actionPayload?.isDirect;
      if (isDirect && targetMember) {
        // Navigate directly to 1-on-1 Direct Chat with this member
        setShowChatModal(false);
        directChatPeerRef.current = targetMember;
        setDirectChatPeer(targetMember);
        setShowDirectChat(true);
      } else {
        // Navigate to Family Circle Chat
        setShowDirectChat(false);
        setShowChatModal(true);
        if (selectedCircle) loadMessages(selectedCircle.id);
      }
      return;
    }

    if (notif.type === 'sos') {
      handleNavTabSelect('location');
      const victimLat = notif.actionPayload?.victimLat || targetMember?.latitude;
      const victimLng = notif.actionPayload?.victimLng || targetMember?.longitude;
      if (victimLat && victimLng) {
        mapRef.current?.animateToPosition(victimLat, victimLng, 18);
      }
      if (targetMember) {
        handleSelectMember(targetMember);
      }
      return;
    }

    if (notif.type === 'geofence') {
      handleNavTabSelect('location');
      if (notif.actionPayload?.latitude && notif.actionPayload?.longitude) {
        mapRef.current?.animateToPosition(
          notif.actionPayload.latitude,
          notif.actionPayload.longitude,
          17
        );
      } else if (targetMember?.latitude && targetMember?.longitude) {
        mapRef.current?.animateToPosition(
          targetMember.latitude,
          targetMember.longitude,
          17
        );
      }
      if (targetMember) {
        handleSelectMember(targetMember);
      }
      return;
    }

    // Speeding, Movement, Low Battery, Info, etc.
    handleNavTabSelect('location');
    if (targetMember) {
      handleSelectMember(targetMember);
      if (targetMember.latitude && targetMember.longitude) {
        mapRef.current?.animateToPosition(
          targetMember.latitude,
          targetMember.longitude,
          17
        );
      }
    }
  }, [membersMap, selectedCircle, handleSelectMember, handleNavTabSelect, loadMessages]);

  // Listen for native OS push/system notification taps (from phone lock screen or notification shade)
  useEffect(() => {
    const sub = SafeNotifications.addNotificationResponseReceivedListener((response) => {
      const data = response?.notification?.request?.content?.data;
      if (data) {
        handleOpenNotificationTarget(data);
      }
    });

    // Check if app cold-started from tapping a system notification
    SafeNotifications.getLastNotificationResponseAsync().then((response) => {
      const data = response?.notification?.request?.content?.data;
      if (data) {
        handleOpenNotificationTarget(data);
      }
    }).catch(() => {});

    return () => {
      sub.remove();
    };
  }, [handleOpenNotificationTarget]);

  // Listen to external tab press events (from Expo Router tabs layout or parent screen)
  useEffect(() => {
    if (externalTabPullUpTrigger && externalTabPullUpTrigger > 0) {
      setTabPullUpTriggers((prev) => ({
        ...prev,
        [activeNavTab]: prev[activeNavTab] + 1,
      }));
    }
  }, [externalTabPullUpTrigger, activeNavTab]);

  // Listen directly to React Navigation tabPress events
  useEffect(() => {
    const unsub = (navigation as any)?.addListener?.('tabPress', () => {
      handleNavTabSelect(activeNavTab);
    });
    return unsub;
  }, [navigation, activeNavTab, handleNavTabSelect]);

  const handleGoToMyLocation = async () => {
    const halfScreenMapOffset = selectedMemberRef.current
      ? Math.round(SCREEN_HEIGHT * 0.5 - ((105 + (SCREEN_HEIGHT - Math.round(SCREEN_HEIGHT * 0.48))) / 2 + 35))
      : 0;

    if (myPosition) {
      mapRef.current?.animateToPosition(myPosition.latitude, myPosition.longitude, 14.8, halfScreenMapOffset);
    } else {
      showToast('Acquiring device GPS...');
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (status === 'granted') {
          const loc = await Location.getCurrentPositionAsync({
            accuracy: Location.Accuracy.Balanced,
          });
          const pos = {
            latitude: loc.coords.latitude,
            longitude: loc.coords.longitude,
            heading: loc.coords.heading || 0,
          };
          setMyPosition(pos);
          setMembersMap((prev) => {
            const self = prev[currentUserId];
            return {
              ...prev,
              [currentUserId]: {
                id: currentUserId,
                fullName: displayName.replace(/\s*\(You\)/gi, '').trim() || displayName,
                avatarUrl: currentUserAvatar || authService.getUserAvatar(),
                role: 'owner',
                latitude: pos.latitude,
                longitude: pos.longitude,
                speed: (loc.coords.speed || 0) * 3.6,
                heading: pos.heading,
                batteryLevel: self?.batteryLevel ?? 100,
                isCharging: self?.isCharging ?? false,
                isStationary: (loc.coords.speed || 0) < 0.8,
                isMoving: (loc.coords.speed || 0) >= 0.8,
                lastOnlineAt: new Date(),
                isOnline: true,
                inBubble: self?.inBubble,
                bubbleRadius: self?.bubbleRadius,
                bubbleUntil: self?.bubbleUntil,
                joinedAt: self?.joinedAt,
                createdAt: self?.createdAt,
              },
            };
          });
          mapRef.current?.animateToPosition(pos.latitude, pos.longitude, 14.8, halfScreenMapOffset);
        } else {
          showToast('Location permission is required to view your position');
        }
      } catch (err) {
        showToast('Unable to acquire GPS fix. Please ensure location is enabled.');
      }
    }
  };

  const currentSosPlace = useMemo(() => {
    const lat = myPosition?.latitude ?? membersMap[currentUserId]?.latitude;
    const lng = myPosition?.longitude ?? membersMap[currentUserId]?.longitude;
    if (!lat || !lng || !placesList || placesList.length === 0) return null;

    for (const p of placesList) {
      const pLat = Number(p.latitude);
      const pLng = Number(p.longitude);
      const radius = Number(p.radius_meters) || 200;
      if (!isNaN(pLat) && !isNaN(pLng)) {
        const dLat = (pLat - lat) * (Math.PI / 180);
        const dLng = (pLng - lng) * (Math.PI / 180);
        const a =
          Math.sin(dLat / 2) * Math.sin(dLat / 2) +
          Math.cos(lat * (Math.PI / 180)) *
            Math.cos(pLat * (Math.PI / 180)) *
            Math.sin(dLng / 2) *
            Math.sin(dLng / 2);
        const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        const dist = 6371000 * c;
        if (dist <= radius) {
          return { name: p.name, address: p.address || null };
        }
      }
    }
    return null;
  }, [myPosition, membersMap, currentUserId, placesList]);

  const currentSosPlaceName =
    currentSosPlace?.name ||
    (membersMap[currentUserId]?.resolvedAddress ? membersMap[currentUserId].resolvedAddress.split(',')[0].trim() : null) ||
    'Current Location';

  const currentSosAddress =
    currentSosPlace?.address ||
    membersMap[currentUserId]?.resolvedAddress ||
    null;

  const handleTriggerSOS = useCallback(() => {
    setShowTriggerSOS(true);
  }, []);

  const handleConfirmSOS = useCallback(async () => {
    setShowTriggerSOS(false);
    // Burst privacy bubble immediately on emergency SOS for life safety
    setMembersMap((prev) => {
      const self = prev[currentUserId];
      if (!self) return prev;
      return {
        ...prev,
        [currentUserId]: {
          ...self,
          inBubble: false,
          bubbleRadius: 0,
          bubbleUntil: null,
        },
      };
    });
    mapRef.current?.clearBubble();

    const targetCircleId =
      selectedCircle?.id ||
      (circles.length > 0 ? circles[0].id : null) ||
      authService.getActiveCircleId();

    if (!targetCircleId) {
      showToast('Join or create a family group to broadcast emergency SOS alerts');
      return;
    }

    // High-resolution location resolution with progressive fallbacks
    let lat = myPosition?.latitude ?? membersMap[currentUserId]?.latitude;
    let lng = myPosition?.longitude ?? membersMap[currentUserId]?.longitude;

    if (!lat || !lng) {
      try {
        const last = await Location.getLastKnownPositionAsync();
        if (last?.coords) {
          lat = last.coords.latitude;
          lng = last.coords.longitude;
        }
      } catch (_) {}
    }

    if (!lat || !lng) {
      lat = 12.9095;
      lng = 77.6753;
    }

    const placeNameToTransmit = currentSosPlaceName;
    const addressToTransmit = currentSosAddress;

    // 1. Instant WebSocket broadcast to active circle room
    wsClientRef.current?.sendSOS(lat, lng, placeNameToTransmit, addressToTransmit);

    // 2. Parallel HTTP REST dispatch (guarantees delivery even if WebSocket is disconnected/reconnecting)
    authService.triggerSOS(backendWsUrl, targetCircleId, currentUserId, lat, lng, placeNameToTransmit, addressToTransmit).catch(() => {});
    authService.deleteBubble(backendWsUrl, targetCircleId, currentUserId).catch(() => {});

    // 3. Subtle tactile confirmation on sender's device (no siren sound to keep victim safe)
    hapticService.heavy();
    setMyActiveSOS(true);

    showToast('🚨 Emergency SOS broadcasted! Distress beacon sent to circle.');
  }, [currentUserId, selectedCircle, circles, myPosition, membersMap, currentSosPlaceName, currentSosAddress, backendWsUrl, showToast]);

  const handleResolveSOS = useCallback(() => {
    Alert.alert(
      "Mark Yourself Safe?",
      "This will resolve the emergency broadcast and notify your family circle that you are safe.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "I'M SAFE",
          style: "default",
          onPress: async () => {
            wsClientRef.current?.sendSOSResolve();
            const targetCircleId =
              selectedCircle?.id ||
              (circles.length > 0 ? circles[0].id : null) ||
              authService.getActiveCircleId();
            if (targetCircleId) {
              authService.resolveSOS(backendWsUrl, targetCircleId, currentUserId).catch(() => {});
            }
            setMyActiveSOS(false);
            showToast('✅ Emergency broadcast resolved. Circle notified that you are safe.');
          },
        },
      ]
    );
  }, [currentUserId, selectedCircle, circles, backendWsUrl, showToast]);

  // CRUD Handlers for Circles
  const handleSelectCircle = (circle: Circle) => {
    // Reset initial fit flag so the new circle's members are auto-framed on the map
    hasInitialFitDoneRef.current[circle.id] = false;

    // 0ms instant display of cached members & places for this circle
    syncService.getCachedMembers(circle.id).then((cached) => {
      if (cached && cached.length > 0) {
        const memberMap: Record<string, MemberData> = {};
        cached.forEach((m) => {
          memberMap[m.id] = m;
        });
        setMembersMap((prev) => ({ ...memberMap, ...prev }));

        const validCached = cached.filter((m) => m.latitude != null && m.longitude != null && !isNaN(Number(m.latitude)) && !isNaN(Number(m.longitude)));
        if (validCached.length > 0) {
          hasInitialFitDoneRef.current[circle.id] = true;
          setTimeout(() => {
            mapRef.current?.fitBounds(validCached);
          }, 350);
        }
      } else {
        setMembersMap({});
      }
    });
    syncService.getCachedPlaces(circle.id).then((cachedPlaces) => {
      if (cachedPlaces && cachedPlaces.length > 0) {
        setPlacesList(cachedPlaces);
      }
    });

    setSelectedMember(null);
    setFocusedMemberId(null);
    mapRef.current?.setFollowingMember?.(null);
    resetMapOverlays();
    setSelectedCircle(circle);
    authService.setActiveCircle(circle);
    if (currentUserId) {
      syncService.setContext(currentUserId, circle.id, backendWsUrl);
      syncService.setCachedLastSelectedCircle(currentUserId, circle.id);
    }
    initWebSocket(circle.id);
    fetchCircleMembers(circle.id);
    loadMessages(circle.id);
    showToast(`Switched to "${circle.name}"`);
    setShowManageCircles(false);
  };

  const handleCreateCircle = async (payload: CreateCirclePayload | string) => {
    const params = typeof payload === 'string' ? { name: payload } : payload;
    const newCircle = await authService.createCircle({
      backendUrl: backendWsUrl,
      ...params,
    });
    if (params.circleType || params.badgeEmoji || params.distanceUnit || params.imageUrl) {
      await circleCustomizationService.saveCircleMeta(newCircle.id, {
        circleType: (params.circleType as CircleType) || 'family',
        badgeEmoji: params.badgeEmoji || '👨‍👩‍👧‍👦',
        distanceUnit: (params.distanceUnit as 'km' | 'miles') || 'km',
        bubblesAllowed: params.bubblesAllowed !== false,
        invitePolicyAdminsOnly: params.invitePolicy === 'admins_only',
        imageUri: params.imageUrl || undefined,
      });
    }
    await refreshCircles();
    handleSelectCircle(newCircle);
    showToast(`Created "${newCircle.name}" circle!`);
  };

  const handleJoinCircle = async (inviteCode: string) => {
    const joined = await authService.joinCircle({ backendUrl: backendWsUrl, inviteCode });
    await refreshCircles();
    handleSelectCircle(joined);
    showToast(`Joined "${joined.name}"!`);
  };

  const handleRenameCircle = async (circleId: string, newName: string) => {
    await authService.updateCircle({ backendUrl: backendWsUrl, circleId, name: newName });
    await refreshCircles();
    showToast('Family group renamed');
  };

  const handleLeaveCircle = async (circleId: string) => {
    await authService.leaveCircle({ backendUrl: backendWsUrl, circleId });
    await refreshCircles();
    showToast('Left family group');
  };

  const handleDeleteCircle = async (circleId: string) => {
    await authService.deleteCircle({ backendUrl: backendWsUrl, circleId });
    await refreshCircles();
    showToast('Family group deleted');
  };

  const handleUpdateName = async (newName: string) => {
    await authService.updateProfile({ backendUrl: backendWsUrl, fullName: newName });
    setDisplayName(newName);
    setMembersMap((prev) => {
      const self = prev[currentUserId];
      if (!self) return prev;
      return {
        ...prev,
        [currentUserId]: {
          ...self,
          fullName: newName,
        },
      };
    });
    showToast('Profile name updated');
  };

  const handleSaveAvatar = async (newAvatarUrl: string | null) => {
    try {
      await authService.updateProfile({
        backendUrl: backendWsUrl,
        avatarUrl: newAvatarUrl || '',
      });
      setCurrentUserAvatar(newAvatarUrl);
      setMembersMap((prev) => {
        const self = prev[currentUserId];
        if (!self) return prev;
        return {
          ...prev,
          [currentUserId]: {
            ...self,
            avatarUrl: newAvatarUrl,
          },
        };
      });
      showToast(newAvatarUrl ? 'Profile photo updated!' : 'Clean initials avatar restored.');
    } catch (err) {
      console.warn('[MapScreen] Error saving avatar:', err);
    }
  };

  const handleSelectMapStyle = (style: MapStyleConfig) => {
    setActiveMapStyle(style);
    TileCacheService.setActiveStyleId(style.id);
    mapRef.current?.setMapStyle(style);
    TileCacheService.getCacheStats(style.id).then((stats) => {
      setCacheStats(stats);
    });
  };

  const handleCycleMapLayers = () => {
    const currentIndex = ALL_MAP_STYLES.findIndex((s) => s.id === activeMapStyle.id);
    const nextIndex = (currentIndex + 1) % ALL_MAP_STYLES.length;
    const nextStyle = ALL_MAP_STYLES[nextIndex];
    handleSelectMapStyle(nextStyle);
    showToast(`Map style: ${nextStyle.name}`);
  };

  const handleRotateMap = (bearing: number) => {
    const normalised = ((bearing % 360) + 360) % 360;
    setMapBearing(normalised);
    mapRef.current?.rotateMap?.(normalised);
  };

  const handleResetBearing = () => {
    setMapBearing(0);
    mapRef.current?.resetBearing?.();
  };

  // Safety & Interactive Actions
  const handleSendLiveReaction = useCallback(async (member: MemberData, emoji: string, label: string) => {
    if (member.latitude && member.longitude) {
      mapRef.current?.triggerReaction(member.latitude, member.longitude, emoji);
    }
    wsClientRef.current?.sendLiveReaction(member.id, emoji, label, displayName);
    if (selectedCircle) {
      authService.sendLiveReaction(backendWsUrl, selectedCircle.id, {
        targetUserId: member.id,
        emoji,
        label,
      });
    }
    showToast(`Sent ${emoji} ${label} to ${member.fullName}!`);
  }, [displayName, selectedCircle, backendWsUrl, showToast]);

  const handleCheckIn = useCallback(() => {
    setShowCheckInModal(true);
  }, []);

  const handleCloseCheckIn = useCallback(() => {
    setShowCheckInModal(false);
  }, []);

  const handleConfirmCheckIn = useCallback(async (place: {
    name: string;
    address: string;
    latitude: number;
    longitude: number;
  }) => {
    const lat = place.latitude || myPosition?.latitude || 12.9095;
    const lng = place.longitude || myPosition?.longitude || 77.6753;
    const addr = place.address ? `${place.name} (${place.address})` : place.name;
    wsClientRef.current?.sendCheckIn(addr, lat, lng, displayName);
    if (selectedCircle) {
      authService.sendCheckIn(backendWsUrl, selectedCircle.id, {
        address: addr,
        latitude: lat,
        longitude: lng,
      });
    }
    showToast(`📍 Checked in at ${place.name}! Broadcasted to circle.`);
  }, [myPosition?.latitude, myPosition?.longitude, displayName, selectedCircle, backendWsUrl, showToast]);

  const handleCloseBubble = useCallback(() => {
    setShowCreateBubble(false);
    setBubbleMember(null);
    resetMapOverlays();
  }, [resetMapOverlays]);

  const handleBubbleRadiusChange = useCallback((_radiusMeters: number) => {
    // Keep radius adjustment preview inside CreateBubbleModal only so the main map remains completely clean
  }, []);

  const handleCloseSavePlace = useCallback(() => {
    setShowSavePlace(false);
    setEditingPlace(null);
    setSavePlaceMember(null);
    resetMapOverlays();
  }, [resetMapOverlays]);

  const handleConfirmBubble = async (radiusMeters: number, durationMinutes: number) => {
    const target = bubbleMember || membersMap[currentUserId];
    const isSelf = !target || target.id === currentUserId;
    const lat = isSelf
      ? (myPosition?.latitude ?? target?.latitude ?? 12.9095)
      : (target?.latitude ?? myPosition?.latitude ?? 12.9095);
    const lng = isSelf
      ? (myPosition?.longitude ?? target?.longitude ?? 77.6753)
      : (target?.longitude ?? myPosition?.longitude ?? 77.6753);
    const expiresAt = new Date(Date.now() + durationMinutes * 60000);

    // 1. Immediately update self member in state for 0ms reactivity
    setMembersMap((prev) => {
      const self = prev[currentUserId];
      if (!self) return prev;
      return {
        ...prev,
        [currentUserId]: {
          ...self,
          inBubble: true,
          bubbleRadius: radiusMeters,
          bubbleUntil: expiresAt,
        },
      };
    });

    // 2. Animate and show bubble on map
    mapRef.current?.animateToPosition(lat, lng, 13);
    mapRef.current?.showBubble(lat, lng, radiusMeters);

    // 3. Broadcast via WebSocket
    wsClientRef.current?.updateBubble(true, radiusMeters, durationMinutes);

    // 4. Persist via REST
    if (selectedCircle) {
      await authService.createBubble(backendWsUrl, selectedCircle.id, currentUserId, radiusMeters, durationMinutes);
    }
    const durText = durationMinutes >= 60
      ? `${(durationMinutes / 60).toFixed(durationMinutes % 60 === 0 ? 0 : 1)} hrs`
      : `${durationMinutes} mins`;
    showToast(`👻 Ghost Mode active (${durText}) • Circle members are NOT notified`);
  };

  const handlePopBubble = (member: MemberData) => {
    Alert.alert(
      'Turn Off Ghost Mode?',
      'This will immediately reveal your exact location and speed to members in your circle.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Turn Off',
          style: 'destructive',
          onPress: async () => {
            // 1. Clear local state
            setMembersMap((prev) => {
              const self = prev[currentUserId];
              if (!self) return prev;
              return {
                ...prev,
                [currentUserId]: {
                  ...self,
                  inBubble: false,
                  bubbleRadius: 0,
                  bubbleUntil: null,
                },
              };
            });

            // 2. Clear map circles
            mapRef.current?.clearBubble();

            // 3. WebSocket burst broadcast
            wsClientRef.current?.updateBubble(false, 0, 0);

            // 4. REST delete
            if (selectedCircle) {
              await authService.deleteBubble(backendWsUrl, selectedCircle.id, currentUserId);
            }
            showToast('👻 Ghost Mode turned off. Exact location restored.');
          },
        },
      ]
    );
  };

  const handleSavePlace = async (place: any) => {
    setShowSavePlace(false);
    setEditingPlace(null);
    setSavePlaceMember(null);
    resetMapOverlays();
    if (!selectedCircle) return;
    try {
      const created = await authService.createPlace(backendWsUrl, selectedCircle.id, {
        name: place.name,
        category: place.category,
        latitude: place.latitude,
        longitude: place.longitude,
        radiusMeters: place.radiusMeters || 200,
        notifyOnEnter: place.notifyOnEnter !== false,
        notifyOnExit: place.notifyOnExit !== false,
      });
      if (created) {
        setPlacesList((prev) => [created, ...prev]);
        syncService.onRemotePlaceCreated(selectedCircle.id, created);
        showToast(`📍 "${place.name}" saved! Geofence active.`);
      }
    } catch (e) {
      console.warn('[MapScreen] Error saving place:', e);
    }
  };

  const handleUpdatePlace = async (place: any) => {
    if (!selectedCircle || !editingPlace) return;
    setShowSavePlace(false);
    setEditingPlace(null);
    setSavePlaceMember(null);
    resetMapOverlays();
    try {
      const updated = await authService.updatePlace(backendWsUrl, selectedCircle.id, editingPlace.id, {
        name: place.name,
        category: place.category,
        latitude: place.latitude,
        longitude: place.longitude,
        radiusMeters: place.radiusMeters || 200,
        notifyOnEnter: place.notifyOnEnter !== false,
        notifyOnExit: place.notifyOnExit !== false,
      });
      if (updated) {
        setPlacesList((prev) => prev.map((p) => p.id === updated.id ? { ...p, ...updated } : p));
        syncService.onRemotePlaceUpdated(selectedCircle.id, updated);
        showToast(`✏️ "${place.name}" updated.`);
      }
    } catch (e) {
      console.warn('[MapScreen] Error updating place:', e);
    }
  };

  const handleEditPlace = (place: any) => {
    setEditingPlace(place);
    setSavePlaceMember(null);
    setShowSavePlace(true);
  };

  const handleDeletePlace = async (placeId: string) => {
    if (!selectedCircle) return;
    const ok = await authService.deletePlace(backendWsUrl, selectedCircle.id, placeId);
    if (ok) {
      setPlacesList((prev) => prev.filter((p) => p.id !== placeId));
      syncService.onRemotePlaceDeleted(selectedCircle.id, placeId);
      showToast('Place deleted.');
    }
  };

  // Memoize so downstream components (BottomDraggableSheet, MapView, DrivingTabScreen)
  // only re-render when the actual map contents change, not on every unrelated state update.
  const membersList = useMemo(() => Object.values(membersMap), [membersMap]);
  const effectiveSelectedMember = useMemo(
    () => (selectedMember ? (membersMap[selectedMember.id] || selectedMember) : null),
    [selectedMember, membersMap]
  );

  const currentUserRole = useMemo(() => {
    return (currentUserId && membersMap[currentUserId]?.role) || selectedCircle?.role || 'member';
  }, [currentUserId, membersMap, selectedCircle?.role]);
  const isCurrentUserAdminOrOwner = currentUserRole === 'owner' || currentUserRole === 'admin';

  const handleTriggerFeature = (actionId: string) => {
    switch (actionId) {
      case 'open_map':
        setActiveNavTab('location');
        break;
      case 'open_safety':
        setActiveNavTab('safety');
        break;
      case 'open_driver_report':
        setActiveNavTab('driving');
        break;
      case 'open_speeding':
        setActiveNavTab('driving');
        break;
      case 'trigger_sos':
        setShowTriggerSOS(true);
        break;
      case 'open_bubble':
        if (selectedCircleMeta?.bubblesAllowed === false && !isCurrentUserAdminOrOwner) {
          Alert.alert(
            'Ghost Mode Restricted',
            'Ghost mode is disabled by the Circle administrator for members in this Circle.'
          );
          break;
        }
        setBubbleMember(membersList.find((m) => m.id === currentUserId) || null);
        setShowCreateBubble(true);
        break;
      case 'open_places':
        setShowSavePlace(true);
        break;
      case 'open_timeline':
        if (membersList.length > 0) {
          setTimelineMember(membersList[0]);
          setShowTimelineModal(true);
        }
        break;
      case 'open_chat':
        setShowChatModal(true);
        if (selectedCircle) loadMessages(selectedCircle.id);
        break;
      case 'open_circle_settings':
        setShowCircleSettings(true);
        break;
      case 'open_map_styles':
        setActiveNavTab('location');
        setShowMapStylePicker(true);
        break;
      case 'open_settings':
      case 'open_privacy':
      case 'offline_tiles':
        setActiveNavTab('settings');
        break;
      default:
        break;
    }
  };

  // Memoize frequent locations so SettingsModal doesn't recompute on every render
  // Get all frequently used locations: current location, saved places, and circle members
  const getFrequentLocations = useCallback((): FrequentLocation[] => {
    const list: FrequentLocation[] = [];

    // 1. User's current location
    if (myPosition && myPosition.latitude && myPosition.longitude) {
      list.push({
        id: 'my-location',
        name: 'My Current Location',
        latitude: myPosition.latitude,
        longitude: myPosition.longitude,
        category: 'current',
      });
    }

    // 2. Saved Places (Home, Work, School, etc.)
    placesList.forEach((place) => {
      if (place.latitude && place.longitude) {
        list.push({
          id: place.id || `place-${place.name}`,
          name: place.name || 'Saved Place',
          latitude: place.latitude,
          longitude: place.longitude,
          category: place.category || 'place',
        });
      }
    });

    // 3. Family Circle Members
    membersList.forEach((member) => {
      if (
        member.id !== currentUserId &&
        member.latitude &&
        member.longitude &&
        !list.some(
          (l) =>
            Math.abs(l.latitude - member.latitude) < 0.001 &&
            Math.abs(l.longitude - member.longitude) < 0.001
        )
      ) {
        list.push({
          id: `member-${member.id}`,
          name: `${member.fullName || 'Member'}'s Location`,
          latitude: member.latitude,
          longitude: member.longitude,
          category: 'member',
        });
      }
    });

    return list;
  }, [myPosition, placesList, membersList, currentUserId]);

  // Stable memoized result — avoids calling getFrequentLocations() inline in JSX
  const frequentLocations = useMemo(() => getFrequentLocations(), [getFrequentLocations]);

  // Smart Background Pre-Caching for Frequent Locations (Home, Work, GPS)
  const hasAutoCachedRef = useRef(false);
  useEffect(() => {
    TileCacheService.getSmartConfig().then((cfg) => {
      if (cfg.enabled && cfg.autoCacheFrequent && myPosition && placesList.length > 0) {
        if (!hasAutoCachedRef.current) {
          hasAutoCachedRef.current = true;
          const locs = getFrequentLocations();
          if (locs.length > 0) {
            mapRef.current?.cacheLocations(locs);
          }
        }
      }
    });
  }, [placesList, myPosition, getFrequentLocations]);

  const handleCacheAllFrequent = () => {
    const locations = getFrequentLocations();
    if (locations.length === 0) {
      Alert.alert(
        'No Locations Found',
        'Acquire your GPS location or save a place (like Home or Work) to cache offline map tiles.'
      );
      return;
    }
    setIsCachingTiles(true);
    mapRef.current?.cacheLocations(locations);
    showToast(`Caching ${locations.length} frequent family locations...`);
  };

  const handleCacheCurrentView = () => {
    setIsCachingTiles(true);
    mapRef.current?.cacheCurrentView();
    showToast('Downloading tiles for current map area...');
  };

  const handleClearTileCache = async (styleId?: string) => {
    const targetStyle = styleId || activeMapStyle.id;
    mapRef.current?.clearTileCache(targetStyle);
    await TileCacheService.clearCache(targetStyle);
    const fresh = await TileCacheService.getCacheStats(targetStyle);
    setCacheStats(fresh);
    showToast(`Offline raster cache for ${activeMapStyle.name} cleared.`);
  };

  const handleOpenWeeklyReport = useCallback(async (member: MemberData) => {
    setReportMember(member);
    setShowWeeklyReport(true);
    setIsLoadingDriverReport(true);
    try {
      if (selectedCircle) {
        const data = await authService.fetchDriverReport(backendWsUrl, selectedCircle.id, member.id);
        if (data) {
          setDriverReportData(data);
        }
      }
    } catch (err) {
      console.warn('[MapScreen] Error fetching driver report:', err);
    } finally {
      setIsLoadingDriverReport(false);
    }
  }, [selectedCircle, backendWsUrl]);

  // Memoized handlers for BottomDraggableSheet to prevent massive child re-renders
  const handleDeselectMember = useCallback(() => {
    setSelectedMember(null);
    setFocusedMemberId(null);
    // Stop map auto-follow when profile sheet is dismissed
    mapRef.current?.setFollowingMember?.(null);
  }, []);

  const handleAddPerson = useCallback(() => {
    if (selectedCircleMeta?.invitePolicyAdminsOnly && !isCurrentUserAdminOrOwner) {
      Alert.alert(
        'Invite Restricted',
        'Only circle admins and the owner can invite new members to this Circle.'
      );
      return;
    }
    setShowInviteModal(true);
  }, [selectedCircleMeta?.invitePolicyAdminsOnly, isCurrentUserAdminOrOwner]);

  const handleSavePlaceTapped = useCallback((m: MemberData) => {
    setSavePlaceMember(m);
    setShowSavePlace(true);
  }, []);

  const handleCreateBubbleTapped = useCallback((m: MemberData) => {
    if (selectedCircleMeta?.bubblesAllowed === false && !isCurrentUserAdminOrOwner) {
      Alert.alert(
        'Ghost Mode Restricted',
        'Ghost mode is disabled by the Circle administrator for members in this Circle.'
      );
      return;
    }
    setBubbleMember(m);
    setShowCreateBubble(true);
  }, [selectedCircleMeta?.bubblesAllowed, isCurrentUserAdminOrOwner]);

  const handleViewSpeeding = useCallback((m: MemberData) => {
    setActiveNavTab('driving');
  }, []);

  const handleViewTimeline = useCallback((m: MemberData, filter: 'all' | 'places' | 'drives' = 'all') => {
    setTimelineMember(m);
    setTimelineInitialFilter(filter);
    setShowTimelineModal(true);
  }, []);

  const handleOpenChat = useCallback(() => {
    setShowChatModal(true);
    if (selectedCircle) loadMessages(selectedCircle.id);
  }, [selectedCircle, loadMessages]);

  // ─── Universal Navigation, Back Stack & Swipe Gesture Management ───────────
  const TABS: BottomNavTab[] = useMemo(() => ['location', 'driving', 'safety', 'settings'], []);

  const handleNextTab = useCallback(() => {
    const currentIndex = TABS.indexOf(activeNavTab);
    if (currentIndex >= 0 && currentIndex < TABS.length - 1) {
      handleNavTabSelect(TABS[currentIndex + 1]);
    }
  }, [activeNavTab, handleNavTabSelect, TABS]);

  const handlePreviousTab = useCallback(() => {
    const currentIndex = TABS.indexOf(activeNavTab);
    if (currentIndex > 0) {
      handleNavTabSelect(TABS[currentIndex - 1]);
    }
  }, [activeNavTab, handleNavTabSelect, TABS]);

  // Keep live refs updated for PanResponder & gestures
  useEffect(() => {
    activeNavTabRef.current = activeNavTab;
  }, [activeNavTab]);

  useEffect(() => {
    selectedMemberRef.current = effectiveSelectedMember;
  }, [effectiveSelectedMember]);

  useEffect(() => {
    isSheetExpandedRef.current = isSheetExpanded;
  }, [isSheetExpanded]);

  useEffect(() => {
    isSettingsSubViewRef.current = isSettingsSubView;
  }, [isSettingsSubView]);

  const hasAnyModalOpen = Boolean(
    incomingSOS ||
    showCrashCountdown ||
    showTriggerSOS ||
    showDirectChat ||
    showChatModal ||
    showTimelineModal ||
    showCheckInModal ||
    showCreateBubble ||
    showSavePlace ||
    showWeeklyReport ||
    showPermissionsModal ||
    showFeaturesCatalog ||
    showManageCircles ||
    showCircleSettings ||
    showProfilePhotoModal ||
    showAlertsInbox ||
    showCreateModal ||
    showJoinModal ||
    showInviteModal
  );

  const isAnySubViewOrModalOpen = Boolean(
    isSettingsSubView ||
    hasAnyModalOpen ||
    selectedMember !== null
  );

  useEffect(() => {
    onTabBarHiddenChange?.(isAnySubViewOrModalOpen);
  }, [isAnySubViewOrModalOpen, onTabBarHiddenChange]);

  useEffect(() => {
    hasOpenModalRef.current = hasAnyModalOpen;
  }, [hasAnyModalOpen]);

  // Priority 100: Active Modals Dismissal
  const handleModalsBack = useCallback((): boolean => {
    if (incomingSOS) {
      sirenService.stopSiren();
      setIncomingSOS(null);
      return true;
    }
    if (showCrashCountdown) {
      sirenService.stopSiren();
      setShowCrashCountdown(false);
      setPendingCrashEvent(null);
      return true;
    }
    if (showTriggerSOS) {
      setShowTriggerSOS(false);
      return true;
    }
    if (showDirectChat) {
      setShowDirectChat(false);
      return true;
    }
    if (showChatModal) {
      setShowChatModal(false);
      return true;
    }
    if (showTimelineModal) {
      setShowTimelineModal(false);
      return true;
    }
    if (showCheckInModal) {
      setShowCheckInModal(false);
      return true;
    }
    if (showCreateBubble) {
      setShowCreateBubble(false);
      return true;
    }
    if (showSavePlace) {
      setShowSavePlace(false);
      return true;
    }
    if (showWeeklyReport) {
      setShowWeeklyReport(false);
      return true;
    }
    if (showPermissionsModal) {
      setShowPermissionsModal(false);
      return true;
    }
    if (showFeaturesCatalog) {
      setShowFeaturesCatalog(false);
      return true;
    }
    if (showManageCircles) {
      setShowManageCircles(false);
      return true;
    }
    if (showCircleSettings) {
      setShowCircleSettings(false);
      return true;
    }
    if (showProfilePhotoModal) {
      setShowProfilePhotoModal(false);
      return true;
    }
    if (showAlertsInbox) {
      setShowAlertsInbox(false);
      return true;
    }
    if (showCreateModal) {
      setShowCreateModal(false);
      return true;
    }
    if (showJoinModal) {
      setShowJoinModal(false);
      return true;
    }
    if (showInviteModal) {
      setShowInviteModal(false);
      return true;
    }
    return false;
  }, [
    incomingSOS,
    showTriggerSOS,
    showDirectChat,
    showChatModal,
    showTimelineModal,
    showCheckInModal,
    showCreateBubble,
    showSavePlace,
    showWeeklyReport,
    showPermissionsModal,
    showFeaturesCatalog,
    showManageCircles,
    showCircleSettings,
    showProfilePhotoModal,
    showAlertsInbox,
    showCreateModal,
    showJoinModal,
    showInviteModal,
  ]);

  // Priority 50: Map Active States (Timeline route, selected member profile, expanded sheet)
  const handleMapStatesBack = useCallback((): boolean => {
    if (activeTimelineRouteUser) {
      setActiveTimelineRouteUser(null);
      return true;
    }
    if (effectiveSelectedMember) {
      handleMapDeselect();
      return true;
    }
    if (isSheetExpanded) {
      handleCollapseMemberList();
      return true;
    }
    return false;
  }, [activeTimelineRouteUser, effectiveSelectedMember, isSheetExpanded, handleMapDeselect, handleCollapseMemberList]);

  // Priority 20: Tab History Navigation
  const handleTabHistoryBack = useCallback((): boolean => {
    if (tabHistoryRef.current.length > 1) {
      tabHistoryRef.current.pop();
      const prevTab = tabHistoryRef.current[tabHistoryRef.current.length - 1] || 'location';
      setActiveNavTab(prevTab);
      return true;
    } else if (activeNavTab !== 'location') {
      setActiveNavTab('location');
      tabHistoryRef.current = ['location'];
      return true;
    }
    return false;
  }, [activeNavTab]);

  // Register Handlers with Central Navigation Service
  useEffect(() => {
    const unregModals = navigationService.registerBackHandler('map_modals', handleModalsBack, 100);
    const unregStates = navigationService.registerBackHandler('map_states', handleMapStatesBack, 50);
    const unregTabs = navigationService.registerBackHandler('map_tabs', handleTabHistoryBack, 20);

    return () => {
      unregModals();
      unregStates();
      unregTabs();
    };
  }, [handleModalsBack, handleMapStatesBack, handleTabHistoryBack]);

  // Root Screen Double-Back Exit Protection
  useEffect(() => {
    navigationService.setRootBackHandler(() => {
      const now = Date.now();
      if (now - lastBackPressRef.current < 2000) {
        BackHandler.exitApp();
        return true;
      }
      lastBackPressRef.current = now;
      if (Platform.OS === 'android') {
        ToastAndroid.show('Press back again to exit', ToastAndroid.SHORT);
      } else {
        showToast('Press back again to exit');
      }
      return true;
    });

    return () => {
      navigationService.setRootBackHandler(null);
    };
  }, [showToast]);

  // iOS & Mobile Edge Swipe Gestures (Edge Swipe Back & Edge Swipe Between Tabs)
  const panResponder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (evt, gestureState) => {
          const { dx, dy, x0 } = gestureState;
          const absDx = Math.abs(dx);
          const absDy = Math.abs(dy);

          // Must be primarily a horizontal swipe; do not intercept vertical list/map scrolling
          if (absDx < 25 || absDx < absDy * 1.8) {
            return false;
          }

          // If a modal is open, do not intercept swipe gestures - modals handle their own touches
          if (hasOpenModalRef.current) {
            return false;
          }

          const screenWidth = Dimensions.get('window').width;
          const screenHeight = Dimensions.get('window').height;

          // Do not intercept gestures in the bottom nav region (bottom tab bar, action buttons)
          if (evt.nativeEvent.pageY > screenHeight - 95) {
            return false;
          }

          // Native mobile edge swipe zone (38px from the left/right screen edges)
          // Gestures in the center body of the screen (> 38px) should NEVER trigger back or tab navigation!
          const EDGE_SWIPE_WIDTH = 38;
          const isLeftEdge = x0 <= EDGE_SWIPE_WIDTH && dx > 32;
          const isRightEdge = x0 >= screenWidth - EDGE_SWIPE_WIDTH && dx < -32;

          // Left-edge swipe: standard native "Back" gesture
          // Triggered only from the left screen bezel / edge, matching native iOS & Android:
          // - Closes member profile
          // - Collapses expanded bottom sheet
          // - Exits Settings sub-view
          // - Or navigates to previous tab / screen
          if (isLeftEdge) {
            return true;
          }

          // Right-edge swipe: "Next tab" gesture
          // Only enabled on top-level tab views when no sub-views, profile, or expanded sheets are active
          if (isRightEdge && !selectedMemberRef.current && !isSettingsSubViewRef.current && !isSheetExpandedRef.current) {
            return true;
          }

          // Central screen area (> 38px from edges):
          // Never intercept! Protects all maps, carousels, member profiles, and scrollable lists from accidental triggers.
          return false;
        },
        onPanResponderRelease: (evt, gestureState) => {
          const { dx, dy, x0 } = gestureState;
          const absDx = Math.abs(dx);
          const absDy = Math.abs(dy);

          if (absDx < 38 || absDx < absDy * 1.5) {
            return;
          }

          const screenWidth = Dimensions.get('window').width;
          const EDGE_SWIPE_WIDTH = 38;

          if (dx > 38 && x0 <= EDGE_SWIPE_WIDTH) {
            // Swiped Left-to-Right from left edge: Back!
            const handled = navigationService.executeBack();
            if (!handled) {
              handlePreviousTab();
            }
          } else if (dx < -38 && x0 >= screenWidth - EDGE_SWIPE_WIDTH) {
            // Swiped Right-to-Left from right edge: Next tab!
            if (!selectedMemberRef.current && !isSettingsSubViewRef.current && !isSheetExpandedRef.current) {
              handleNextTab();
            }
          }
        },
      }),
    [handleNextTab, handlePreviousTab]
  );

  return (
    <>
    <View style={[styles.container, { backgroundColor: colors.background }]} {...panResponder.panHandlers}>
      <StatusBar barStyle={colors.statusBar === 'light' ? 'light-content' : 'dark-content'} {...({ translucent: true } as any)} backgroundColor="transparent" />

      {/* Floating Alert Toast Banner */}
      {bannerMessage && (
        <Animated.View
          style={[
            styles.alertBanner,
            {
              transform: [{ translateY: bannerAnim }],
              backgroundColor: isGlass
                ? isDark
                  ? 'rgba(15, 23, 42, 0.94)'
                  : 'rgba(255, 255, 255, 0.94)'
                : colors.card,
              borderColor: colors.cardBorder,
              borderWidth: 1.5,
            },
            isGlass && (isDark ? styles.darkGlassShadow : styles.lightGlassShadow),
            webGlassCard,
          ]}
        >
          <Ionicons name="notifications" size={18} color={colors.primary} />
          <Text style={[styles.alertBannerText, { color: colors.textMain }]}>{bannerMessage}</Text>
        </Animated.View>
      )}

      {/* Global "Fetching latest data..." Floating Glass Pill */}
      {isGlobalSyncing && (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.globalSyncPill,
            {
              top: Platform.OS === 'ios' ? 56 : (StatusBar.currentHeight || 28) + 12,
              opacity: syncAnim,
              transform: [
                {
                  translateY: syncAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [-16, 0],
                  }),
                },
                {
                  scale: syncAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [0.92, 1],
                  }),
                },
              ],
              backgroundColor: isDark ? 'rgba(15, 23, 42, 0.90)' : 'rgba(30, 41, 59, 0.92)',
            },
          ]}
        >
          <ActivityIndicator size="small" color="#38BDF8" style={{ marginRight: 8 }} />
          <Text style={styles.globalSyncText}>{globalSyncMsg || 'Fetching latest data...'}</Text>
        </Animated.View>
      )}

      {/* Main Tab Content Viewport */}
      <View style={styles.tabContentContainer}>
        {/* Base Map (Persistent background for Location tab, non-interactive on full-page tabs) */}
        <View
          style={StyleSheet.absoluteFill}
          pointerEvents={activeNavTab === 'location' ? 'auto' : 'none'}
        >
          <MapView
            ref={mapRef}
            currentUserId={currentUserId}
            isInCircle={Boolean(selectedCircle || circles.length > 0)}
            members={selectedCircle && !showSavePlace ? membersList : []}
            hideMembers={showSavePlace}
            myPosition={myPosition}
            mapStyle={activeMapStyle}
            isDark={isDark}
            smartConfig={smartConfig || undefined}
            nicknames={nicknames}
            selectedMemberId={showSavePlace ? null : (effectiveSelectedMember?.id || focusedMemberId || null)}
            places={placesList}
            onPlacePress={handleEditPlace}
            onMemberPress={handleMapMemberPress}
            onMapPress={handleMapDeselect}
            onViewportChange={handleViewportChange}
            onMapDragStart={handleMapDragStart}
            onCacheStatsUpdated={setCacheStats}
            onCacheProgress={handleCacheProgressUpdate}
            onBearingChange={setMapBearing}
          />
        </View>

        {/* ======================================================== */}
        {/* TAB 1: LOCATION (Unified Map, Sheet, Floating Header, Radar, Controls) */}
        {/* ======================================================== */}
        {activeNavTab === 'location' && (
          <View style={StyleSheet.absoluteFill} pointerEvents="box-none">


          {/* Active Member Timeline Route Floating Chip */}
          {activeTimelineRouteUser && (
            <View style={styles.activeTimelineRouteBanner}>
              <View style={styles.activeTimelineRouteBadge}>
                <Ionicons name="git-branch" size={13} color="#FFFFFF" />
              </View>
              <Text style={styles.activeTimelineRouteText} numberOfLines={1}>
                {activeTimelineRouteUser}'s Route
              </Text>
              <TouchableOpacity
                onPress={() => {
                  setActiveTimelineRouteUser(null);
                  mapRef.current?.clearTimelineRoute();
                }}
                style={styles.activeTimelineRouteClose}
                activeOpacity={0.7}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close" size={16} color="#FFFFFF" />
              </TouchableOpacity>
            </View>
          )}

          {/* Active Ghost Mode Floating Chip */}
          {membersMap[currentUserId]?.inBubble && (
            <View
              style={[
                styles.activeBubbleFloatingBanner,
                { top: activeTimelineRouteUser ? 150 : 110 },
              ]}
            >
              <View style={styles.activeBubbleFloatingBadge}>
                <Text style={{ fontSize: 13 }}>👻</Text>
              </View>
              <Text style={styles.activeBubbleFloatingText} numberOfLines={1}>
                Ghost Mode Active (~{Math.round((membersMap[currentUserId]?.bubbleRadius || 2000) / 1000)}km)
              </Text>
              <TouchableOpacity
                onPress={() => handlePopBubble(membersMap[currentUserId])}
                style={styles.activeBubbleFloatingBurstBtn}
                activeOpacity={0.8}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Ionicons name="close-circle" size={12} color="#FFFFFF" />
                <Text style={styles.activeBubbleFloatingBurstText}>Turn Off</Text>
              </TouchableOpacity>
            </View>
          )}


          {/* Google Maps Style Top-Right Controls: Map Style/Change Button */}
          {!isSheetExpanded && (
            <View
              style={[
                styles.googleMapsTopRightControls,
                {
                  top:
                    (Platform.OS === 'android'
                      ? Math.max(insets.top, StatusBar.currentHeight || 36)
                      : Math.max(insets.top, 44)) +
                    (!effectiveSelectedMember ? 64 : 10),
                },
              ]}
              pointerEvents="box-none"
            >
              {/* Google Maps Map Change / Style Button */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => {
                  hapticService.light();
                  setShowMapStylePicker(true);
                }}
                style={[
                  styles.googleMapsCtrlBtn,
                  { backgroundColor: colors.card, borderColor: colors.cardBorder },
                  isGlass && (isDark ? styles.darkGlassShadow : styles.lightGlassShadow),
                  webGlassPill,
                ]}
                accessibilityLabel="Change map style"
              >
                <Ionicons name="layers" size={20} color={colors.primary} />
              </TouchableOpacity>
            </View>
          )}

          {/* Solo Floating Map Controls (Locate Me when in 0 groups) */}
          {!selectedCircle && circles.length === 0 && (
            <View style={styles.soloMapControlsGroup} pointerEvents="box-none">
              {/* Locate Me */}
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={handleGoToMyLocation}
                style={[
                  styles.circularSoloMapCtrlBtn,
                  { backgroundColor: colors.card, borderColor: colors.cardBorder },
                  isGlass && (isDark ? styles.darkGlassShadow : styles.lightGlassShadow),
                  webGlassPill,
                ]}
                accessibilityLabel="Locate my position on map"
              >
                <MaterialIcons name="my-location" size={22} color={colors.primary} />
              </TouchableOpacity>
            </View>
          )}

          {/* Empty State Banner (if user is in 0 family groups) */}
          {!selectedCircle && circles.length === 0 && (
            <View
              style={[
                styles.noCircleCard,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.cardBorder,
                  shadowColor: isDark ? '#000000' : '#0B1220',
                },
                webGlassCard,
              ]}
            >
              {/* Top Row: Icon Badge + Title + Live GPS Chip */}
              <View style={styles.noCircleHeaderRow}>
                <View style={[styles.noCircleIconBadge, { backgroundColor: colors.primaryLight }]}>
                  <Ionicons name="people" size={20} color={colors.primary} />
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={[styles.noCircleTitle, { color: colors.textMain }]} numberOfLines={1}>
                    Start Your Safety Circle
                  </Text>
                  <Text style={[styles.noCircleTagline, { color: colors.textMuted }]} numberOfLines={1}>
                    Private family &amp; team protection
                  </Text>
                </View>
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={handleGoToMyLocation}
                  style={[
                    styles.noCircleGpsChip,
                    {
                      backgroundColor: myPosition ? colors.successSoft : colors.primaryLight,
                    },
                  ]}
                >
                  <View
                    style={[
                      styles.noCircleGpsDot,
                      { backgroundColor: myPosition ? colors.success : colors.primary },
                    ]}
                  />
                  <Text
                    style={[
                      styles.noCircleGpsText,
                      { color: myPosition ? colors.success : colors.primary },
                    ]}
                  >
                    {myPosition ? 'GPS Live' : 'Locate'}
                  </Text>
                </TouchableOpacity>
              </View>

              <Text style={[styles.noCircleSubtitle, { color: colors.textSecondary }]}>
                Create a circle for your family or join an existing one with an invite code to share live locations, place alerts, and SOS.
              </Text>

              <View style={styles.noCircleActionRow}>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    hapticService.light();
                    setShowCreateModal(true);
                  }}
                  style={[styles.noCircleBtnPrimary, { backgroundColor: colors.primary }]}
                >
                  <Feather name="plus" size={17} color="#FFFFFF" />
                  <Text style={styles.noCircleBtnPrimaryText}>Create Circle</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    hapticService.light();
                    setShowJoinModal(true);
                  }}
                  style={[
                    styles.noCircleBtnSecondary,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.cardBorder,
                    },
                  ]}
                >
                  <Ionicons name="key-outline" size={16} color={colors.textMain} />
                  <Text style={[styles.noCircleBtnSecondaryText, { color: colors.textMain }]}>
                    Join with Code
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* TAB 1: LOCATION -> Member List Drawer */}
          {(selectedCircle || isLoadingCircles) && (
            <BottomDraggableSheet
              selectedCircle={selectedCircle}
              members={membersList}
              savedPlaces={placesList}
              isLoadingMembers={isLoadingMembers || isLoadingCircles}
              selectedMember={effectiveSelectedMember}
              currentUserId={currentUserId}
              myPosition={myPosition}
              favoriteMemberIds={favoriteMemberIds}
              onToggleFavorite={handleToggleFavorite}
              nicknames={nicknames}
              onUpdateNickname={handleUpdateNickname}
              onSelectMember={handleSelectMember}
              onDeselectMember={handleDeselectMember}
              onRefreshMember={() => {
                if (selectedCircle) {
                  fetchCircleMembers(selectedCircle.id);
                }
                showToast('Location refreshed');
              }}
              onCenterAll={handleCenterAll}
              onGoToMyLocation={handleGoToMyLocation}
              onToggleMapLayers={() => setShowMapStylePicker(true)}
              onOpenMapStylePicker={() => setShowMapStylePicker(true)}
              mapBearing={mapBearing}
              onRotateMap={handleRotateMap}
              onResetBearing={handleResetBearing}
              onCheckInTapped={handleCheckIn}
              onSOSTapped={handleTriggerSOS}
              onAddPersonTapped={handleAddPerson}
              onSavePlaceTapped={handleSavePlaceTapped}
              onCreateBubbleTapped={handleCreateBubbleTapped}
              onPopBubble={handlePopBubble}
              onSendLiveReaction={handleSendLiveReaction}
              onViewWeeklyReport={handleOpenWeeklyReport}
              onViewSpeeding={handleViewSpeeding}
              onViewTimeline={handleViewTimeline}
              onOpenChat={handleOpenChat}
              onOpenDirectChat={handleOpenDirectChat}
              onExpandChange={setIsSheetExpanded}
              onRecenterMember={handleRecenterMember}
              memberCollapseToPeekTrigger={memberCollapseToPeekKey}
              memberRestoreHalfTrigger={memberRestoreHalfKey}
              collapseTrigger={sheetCollapseKey}
              pullUpTrigger={tabPullUpTriggers.location}
              onCirclePress={() => setShowManageCircles(true)}
            />
          )}

          {/* Top Floating Header */}
          <TopFloatingHeader
            selectedCircle={selectedCircle}
            selectedMember={effectiveSelectedMember}
            isSheetExpanded={isSheetExpanded}
            circleMemberCount={membersList.length}
            isLoading={isLoadingCircles}
            unreadAlertCount={unreadAlertCount}
            onCirclePress={() => setShowManageCircles(true)}
            onChatTapped={() => {
              setShowChatModal(true);
              if (selectedCircle) loadMessages(selectedCircle.id);
            }}
            onAlertsTapped={() => setShowAlertsInbox(true)}
            onBackFromMember={handleMapDeselect}
            onRefreshMember={() => {
              if (selectedCircle) {
                fetchCircleMembers(selectedCircle.id);
              }
              showToast('Location refreshed');
            }}
            onBackFromMemberList={handleCollapseMemberList}
            onRefreshMemberList={() => {
              if (selectedCircle) {
                fetchCircleMembers(selectedCircle.id);
              }
              showToast('Circle members refreshed');
            }}
          />

          {/* Dynamic Member Edge Radar (Shown on main map and half-screen profile details; only hidden when expanded to top or adding place) */}
          {selectedCircle && !showSavePlace && (
            <DynamicMemberRadar
              members={membersList}
              currentUserId={currentUserId}
              viewport={mapViewport}
              userLocation={myPosition}
              favoriteMemberIds={favoriteMemberIds}
              nicknames={nicknames}
              selectedMemberId={effectiveSelectedMember?.id || focusedMemberId || null}
              isSheetExpanded={isSheetExpanded}
              onSelectMember={handleRadarMemberPress}
            />
          )}
        </View>
      )}

      {/* ======================================================== */}
      {/* TAB 2: DRIVING & VEHICLE SAFETY (Full Page Screen)       */}
      {/* ======================================================== */}
      {activeNavTab === 'driving' && (
        <DrivingTabScreen
          members={membersList}
          currentUserId={currentUserId}
          selectedCircleId={selectedCircle?.id}
          backendUrl={backendWsUrl}
          onReplayTripOnMap={(trip) => {
            setActiveNavTab('location');
            mapRef.current?.showRouteReplay(trip.routeCoordinates, '#4F46E5');
            showToast(`Replaying route: ${trip.startAddress || 'Drive'} ➔ ${trip.endAddress || 'Destination'}`);
          }}
          onViewTimeline={(member, filter) => {
            const target =
              member ||
              membersList.find((m) => m.id === currentUserId) ||
              membersList[0] || {
                id: currentUserId,
                fullName: displayName || 'You',
                batteryLevel: 100,
                isMoving: false,
              };
            handleViewTimeline(target as MemberData, filter || 'all');
          }}
        />
      )}

      {/* ======================================================== */}
      {/* TAB 3: SAFETY CENTER & PLACES (Full Page Screen)         */}
      {/* ======================================================== */}
      {activeNavTab === 'safety' && (
        <SafetyTabScreen
          places={placesList}
          placesLoading={isLoadingPlaces}
          members={membersList}
          currentUserId={currentUserId}
          onTriggerSOS={handleTriggerSOS}
          onOpenAlertsHistory={() => setShowAlertsInbox(true)}
          unreadAlertCount={unreadAlertCount}
          onOpenSavePlace={() => {
            setSavePlaceMember(null);
            setEditingPlace(null);
            setShowSavePlace(true);
          }}
          onDeletePlace={handleDeletePlace}
          onEditPlace={handleEditPlace}
          onViewTimeline={(filter) => {
            const selfOrFirst =
              membersList.find((m) => m.id === currentUserId) ||
              membersList[0] || {
                id: currentUserId,
                fullName: displayName || 'You',
                batteryLevel: 100,
                isMoving: false,
              };
            handleViewTimeline(selfOrFirst as MemberData, filter || 'all');
          }}
        />
      )}



      {/* ======================================================== */}
      {/* TAB 4: SETTINGS & USER PREFERENCES                        */}
      {/* ======================================================== */}
      {activeNavTab === 'settings' && (
        <SettingsTabScreen
          currentUserId={currentUserId}
          currentUserName={displayName}
          currentUserEmail={authService.getSession()?.email}
          currentUserPhone={authService.getUserPhone()}
          currentUserAvatar={currentUserAvatar}
          activeMapStyle={activeMapStyle}
          backendUrl={backendWsUrl}
          circles={circles}
          selectedCircle={selectedCircle}
          activeThemeId={themeId}
          onUpdateName={handleUpdateName}
          onSaveAvatar={handleSaveAvatar}
          onSelectMapStyle={handleSelectMapStyle}
          onSelectTheme={(id) => setTheme(id)}
          onSelectCircle={(c) => handleSelectCircle(c)}
          onCreateCirclePayload={handleCreateCircle}
          onJoinCircleCode={handleJoinCircle}
          onInviteMembers={handleAddPerson}
          onRenameCircle={(newName) => selectedCircle && handleRenameCircle(selectedCircle.id, newName)}
          onLeaveCircle={() => selectedCircle && handleLeaveCircle(selectedCircle.id)}
          onDeleteCircle={() => { if (selectedCircle) handleDeleteCircle(selectedCircle.id); }}
          onOpenCircleSettings={() => setShowCircleSettings(true)}
          members={membersList}
          isLoadingMembers={isLoadingMembers}
          nicknames={nicknames}
          places={placesList}
          currentLocation={myPosition}
          onUpdateNickname={handleUpdateNickname}
          onUpdateMemberRole={handleUpdateMemberRole}
          onRemoveMember={handleRemoveMember}
          onAddPlace={handleSavePlace}
          onDeletePlace={handleDeletePlace}
          onRegenerateInviteCode={(newCode) => {
            setSelectedCircle((prev) => (prev ? { ...prev, inviteCode: newCode } : prev));
            setCircles((prev) =>
              prev.map((c) => (c.id === selectedCircle?.id ? { ...c, inviteCode: newCode } : c))
            );
          }}
          onOpenFeaturesCatalog={() => setShowFeaturesCatalog(true)}
          onRequestPermissions={() => setShowPermissionsModal(true)}
          cacheStats={cacheStats}
          frequentLocations={frequentLocations}
          cacheProgress={cacheProgress}
          isCaching={isCachingTiles}
          onCacheAllFrequent={handleCacheAllFrequent}
          onCacheCurrentView={handleCacheCurrentView}
          onClearCache={handleClearTileCache}
          onTriggerFeature={handleTriggerFeature}
          onSignOut={onSignOut}
          onServerChanged={onServerChanged}
          onSubViewChange={setIsSettingsSubView}
          onDistancePreferencesChanged={(prefs) => {
            if (selectedCircle?.id) {
              const metaUnit = prefs.unit === 'imperial' ? 'miles' : 'km';
              circleCustomizationService.saveCircleMeta(selectedCircle.id, {
                distanceUnit: metaUnit,
              }).catch(() => {});
            }
          }}
        />
      )}
      </View>

      {/* Permanent Bottom Nav Bar (Location, Driving, Safety, Membership) */}
      {!hideBottomBar && !isAnySubViewOrModalOpen && !selectedMember && (
        <BottomNavBar
          activeTab={activeNavTab}
          onSelectTab={handleNavTabSelect}
        />
      )}

      {/* ======================================================== */}
      {/* ALL MODALS & DIALOGS                                     */}
      {/* ======================================================== */}

      {/* Circle Settings */}
      <CircleSettingsModal
        visible={showCircleSettings}
        circle={selectedCircle}
        currentUserId={currentUserId}
        members={membersList}
        isLoadingMembers={isLoadingMembers}
        nicknames={nicknames}
        places={placesList}
        currentLocation={myPosition}
        mapStyle={activeMapStyle}
        backendUrl={backendWsUrl}
        wsClient={wsClientRef.current}
        onClose={() => setShowCircleSettings(false)}
        onRenameCircle={(newName) => selectedCircle && handleRenameCircle(selectedCircle.id, newName)}
        onAddPeople={() => {
          setShowCircleSettings(false);
          handleAddPerson();
        }}
        onLeaveCircle={() => {
          setShowCircleSettings(false);
          if (selectedCircle) handleLeaveCircle(selectedCircle.id);
        }}
        onDeleteCircle={() => {
          setShowCircleSettings(false);
          if (selectedCircle) handleDeleteCircle(selectedCircle.id);
        }}
        onEditProfilePhoto={() => {
          setShowProfilePhotoModal(true);
        }}
        onUpdateNickname={handleUpdateNickname}
        onUpdateMemberRole={handleUpdateMemberRole}
        onRemoveMember={handleRemoveMember}
        onAddPlace={handleSavePlace}
        onDeletePlace={handleDeletePlace}
        onRegenerateInviteCode={(newCode) => {
          setSelectedCircle((prev) => (prev ? { ...prev, inviteCode: newCode } : prev));
          setCircles((prev) =>
            prev.map((c) => (c.id === selectedCircle?.id ? { ...c, inviteCode: newCode } : c))
          );
        }}
      />

      {/* Profile Photo Modal (Custom Upload / Camera Roll or Optional Initials) */}
      <ProfilePhotoModal
        visible={showProfilePhotoModal}
        currentName={displayName}
        currentAvatarUrl={currentUserAvatar}
        onClose={() => setShowProfilePhotoModal(false)}
        onSaveAvatar={handleSaveAvatar}
      />

      {/* Alerts Inbox Modal (Real circle events, geofence, SOS, check-in) */}
      <AlertsInboxModal
        visible={showAlertsInbox}
        circleName={selectedCircle?.name || 'Your Circle'}
        alerts={alertsList}
        loading={isLoadingAlerts}
        onClose={() => {
          setShowAlertsInbox(false);
          setUnreadAlertCount(0);
        }}
        onViewReport={() => {
          setShowAlertsInbox(false);
          if (membersList.length > 0) {
            handleOpenWeeklyReport(membersList[0]);
          }
        }}
      />

      {/* Weekly Drive Report Modal */}
      <WeeklyDriveReportModal
        visible={showWeeklyReport}
        onClose={() => setShowWeeklyReport(false)}
        memberName={reportMember?.fullName || displayName}
        reportData={driverReportData}
        loading={isLoadingDriverReport}
        onReplayTrip={(trip) => {
          setShowWeeklyReport(false);
          setActiveNavTab('location');
          mapRef.current?.showRouteReplay(trip.routeCoordinates, '#4F46E5');
          showToast(`Replaying drive route on map`);
        }}
      />


      {/* Check In Modal */}
      <CheckInModal
        visible={showCheckInModal}
        onClose={handleCloseCheckIn}
        myPosition={myPosition}
        savedPlaces={placesList}
        onConfirmCheckIn={handleConfirmCheckIn}
      />

      {/* Create Privacy Bubble Modal with Real-time Map Slider Preview */}
      <CreateBubbleModal
        visible={showCreateBubble}
        onClose={handleCloseBubble}
        onRadiusChange={handleBubbleRadiusChange}
        onConfirmBubble={handleConfirmBubble}
        currentUserId={currentUserId}
        targetMember={bubbleMember || membersList.find((m) => m.id === currentUserId) || null}
        myPosition={myPosition}
        mapStyle={activeMapStyle}
      />

      {/* Save Place Geofence Modal */}
      <SavePlaceModal
        visible={showSavePlace}
        onClose={() => {
          handleCloseSavePlace();
          setEditingPlace(null);
        }}
        initialAddress={editingPlace?.address || savePlaceMember?.resolvedAddress || ''}
        latitude={editingPlace?.latitude || savePlaceMember?.latitude || myPosition?.latitude || 12.9095}
        longitude={editingPlace?.longitude || savePlaceMember?.longitude || myPosition?.longitude || 77.6753}
        myPosition={myPosition}
        currentUserId={currentUserId}
        mapStyle={activeMapStyle}
        editingPlace={editingPlace}
        onSavePlace={editingPlace ? handleUpdatePlace : handleSavePlace}
      />

      {/* Manage Circles Modal */}
      <ManageCirclesModal
        visible={showManageCircles}
        circles={circles}
        isLoadingCircles={isLoadingCircles}
        selectedCircle={selectedCircle}
        currentUserId={currentUserId}
        onClose={() => setShowManageCircles(false)}
        onSelectCircle={handleSelectCircle}
        onCreateNewPress={() => setShowCreateModal(true)}
        onJoinPress={() => setShowJoinModal(true)}
        onRenameCircle={handleRenameCircle}
        onLeaveCircle={handleLeaveCircle}
        onDeleteCircle={handleDeleteCircle}
        onOpenCircleSettings={() => {
          setShowManageCircles(false);
          setShowCircleSettings(true);
        }}
      />

      <CreateCircleModal
        visible={showCreateModal}
        onClose={() => setShowCreateModal(false)}
        onCreate={handleCreateCircle}
      />

      <JoinCircleModal
        visible={showJoinModal}
        onClose={() => setShowJoinModal(false)}
        onJoin={handleJoinCircle}
      />

      {selectedCircle && (
        <InviteMemberModal
          visible={showInviteModal}
          circle={selectedCircle}
          onClose={() => setShowInviteModal(false)}
          isAdmin={isCurrentUserAdminOrOwner}
          invitePolicyAdminsOnly={selectedCircleMeta?.invitePolicyAdminsOnly}
        />
      )}


      <PermissionsModal
        visible={showPermissionsModal}
        onClose={() => {
          backgroundLocationService.dismissPermissionsPromptForSession();
          setShowPermissionsModal(false);
        }}
        onPermissionsGranted={async () => {
          backgroundLocationService.startTracking();
          try {
            const loc = await Location.getCurrentPositionAsync({
              accuracy: Location.Accuracy.Balanced,
            });
            const pos = {
              latitude: loc.coords.latitude,
              longitude: loc.coords.longitude,
              heading: loc.coords.heading || 0,
            };
            setMyPosition(pos);
            mapRef.current?.animateToPosition(pos.latitude, pos.longitude, 14.8);
          } catch (_) {}
          showToast('24/7 Family Protection & Timeline Active');
        }}
      />

      <FeaturesCatalogModal
        visible={showFeaturesCatalog}
        onClose={() => setShowFeaturesCatalog(false)}
        onTriggerFeature={handleTriggerFeature}
      />

      <TriggerSOSModal
        visible={showTriggerSOS}
        onCancel={() => setShowTriggerSOS(false)}
        onConfirm={handleConfirmSOS}
        circleMembers={membersList}
        nicknames={nicknames}
        currentUserId={currentUserId}
        placeName={currentSosPlaceName}
        address={currentSosAddress}
        latitude={myPosition?.latitude ?? membersMap[currentUserId]?.latitude ?? null}
        longitude={myPosition?.longitude ?? membersMap[currentUserId]?.longitude ?? null}
      />

      <CrashCountdownModal
        visible={showCrashCountdown}
        crashEvent={pendingCrashEvent}
        onCancel={() => {
          setShowCrashCountdown(false);
          setPendingCrashEvent(null);
          showToast('Crash alert cancelled — glad you are okay.');
        }}
        onConfirmSOS={(crashEvt) => {
          setShowCrashCountdown(false);
          setPendingCrashEvent(null);
          if (crashEvt) {
            safetyService.syncSafetyEvent(crashEvt, backendWsUrl).catch(() => {});
          }
          handleConfirmSOS();
        }}
      />

      <IncomingSOSAlertModal
        alert={incomingSOS}
        victimMember={incomingSOS ? (membersMap[incomingSOS.userId] || membersList.find((m) => m.id === incomingSOS.userId) || null) : null}
        nicknames={nicknames}
        onDismiss={() => {
          sirenService.stopSiren();
          setIncomingSOS(null);
        }}
        onTrackNow={(lat, lng) => {
          sirenService.stopSiren();
          setIncomingSOS(null);
          setActiveNavTab('location');
          mapRef.current?.animateToPosition(lat, lng, 17);
        }}
      />

      <GroupChatModal
        visible={showChatModal}
        circle={selectedCircle}
        currentUserId={currentUserId}
        messages={chatMessages}
        loadingMessages={isLoadingMessages}
        typingUsers={Object.values(groupTypingUsers)}
        speed={membersMap[currentUserId]?.speed ?? 0}
        movementState={
          (membersMap[currentUserId]?.speed ?? 0) > 15
            ? 'driving'
            : membersMap[currentUserId]?.isStationary
            ? 'stationary'
            : 'walking'
        }
        onClose={() => {
          setShowChatModal(false);
          handleGroupTypingStatus(false);
        }}
        onSendMessage={handleSendChatMessage}
        onTypingStatus={handleGroupTypingStatus}
      />

      <DirectChatModal
        visible={showDirectChat}
        peer={directChatPeer}
        currentUserId={currentUserId}
        messages={directMessages}
        loadingMessages={isLoadingDirectMessages}
        isPeerTyping={isDirectPeerTyping}
        speed={membersMap[currentUserId]?.speed ?? 0}
        movementState={
          (membersMap[currentUserId]?.speed ?? 0) > 15
            ? 'driving'
            : membersMap[currentUserId]?.isStationary
            ? 'stationary'
            : 'walking'
        }
        onClose={() => {
          handleDirectTypingStatus(false);
          setShowDirectChat(false);
          setDirectChatPeer(null);
          directChatPeerRef.current = null;
          setIsDirectPeerTyping(false);
          if (directTypingTimerRef.current) {
            clearTimeout(directTypingTimerRef.current);
            directTypingTimerRef.current = null;
          }
        }}
        onSendMessage={handleSendDirectMessage}
        onTypingStatus={handleDirectTypingStatus}
      />

      <MemberTimelineModal
        visible={showTimelineModal}
        member={timelineMember}
        circleId={selectedCircle?.id || null}
        currentUserId={currentUserId}
        backendUrl={backendWsUrl}
        initialFilter={timelineInitialFilter}
        onClose={() => {
          setShowTimelineModal(false);
          setTimelineMember(null);
        }}
        onShowOnMap={(lat, lng) => {
          setShowTimelineModal(false);
          setActiveNavTab('location');
          mapRef.current?.animateToPosition(lat, lng, 17);
        }}
        onShowFullTimelineOnMap={(data) => {
          setShowTimelineModal(false);
          setActiveTimelineRouteUser(timelineMember?.fullName || 'Member');
          setActiveNavTab('location');
          mapRef.current?.showTimelineRoute(data);
        }}
      />

      {/* Floating In-App Push Notification Banner */}
      <InAppPushBanner
        onNotificationPress={(notif) => {
          handleOpenNotificationTarget({
            type: notif.type,
            userId: notif.userId,
            userName: notif.userName,
            actionPayload: notif.actionPayload,
          });
        }}
      />

      {/* Active Outgoing Emergency SOS Floating Banner (Sender View) */}
      {myActiveSOS && (
        <View style={[styles.activeSOSBanner, { top: Math.max(insets.top + 8, 20) }]}>
          <View style={styles.activeSOSPulseDot} />
          <View style={{ flex: 1, marginRight: 8 }}>
            <Text style={styles.activeSOSTitle}>EMERGENCY SOS ACTIVE</Text>
            <Text style={styles.activeSOSSub} numberOfLines={1}>
              Transmitting live GPS coordinates to family circle
            </Text>
          </View>
          <TouchableOpacity
            activeOpacity={0.8}
            style={styles.activeSOSCallBtn}
            onPress={() => {
              Linking.openURL('tel:112').catch(() => {
                Alert.alert('Emergency Dispatch', 'Dialing 112 / 911...');
              });
            }}
          >
            <Ionicons name="call" size={13} color="#FFFFFF" />
            <Text style={styles.activeSOSCallText}>112</Text>
          </TouchableOpacity>
          <TouchableOpacity
            activeOpacity={0.8}
            style={styles.activeSOSResolveBtn}
            onPress={handleResolveSOS}
          >
            <Ionicons name="checkmark-circle" size={15} color="#15803D" />
            <Text style={styles.activeSOSResolveText}>I'M SAFE</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>

      {/* Google Maps-style Floating App Update Banner — shown only when proper conditions are matched */}
      <AppUpdateBanner
        screenConditionMatched={
          activeNavTab === 'location' &&
          !isSheetExpanded &&
          !effectiveSelectedMember &&
          !showChatModal &&
          !showManageCircles &&
          !showFeaturesCatalog &&
          !showMapStylePicker &&
          !showSavePlace &&
          !showCheckInModal &&
          !showCreateModal &&
          !showJoinModal &&
          !showInviteModal &&
          !showCircleSettings &&
          !showAlertsInbox &&
          !showWeeklyReport &&
          !showCreateBubble &&
          !showProfilePhotoModal &&
          !showTriggerSOS &&
          !showCrashCountdown &&
          !myActiveSOS &&
          !incomingSOS
        }
      />

      {/* Google Maps-style Map Type Picker */}
      <MapStylePickerModal
        visible={showMapStylePicker}
        activeStyle={activeMapStyle}
        onSelectStyle={handleSelectMapStyle}
        onClose={() => setShowMapStylePicker(false)}
      />

      {/* Modern In-App Update Modal */}
      <AppUpdateModal />
    </>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  tabContentContainer: {
    flex: 1,
    position: 'relative',
    overflow: 'hidden',
  },
  globalSyncPill: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 7,
    paddingHorizontal: 16,
    borderRadius: 22,
    zIndex: 9999,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
  },
  globalSyncText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.2,
  },
  alertBanner: {
    position: 'absolute',
    top: 0,
    left: 20,
    right: 20,
    backgroundColor: '#0F172A',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    zIndex: 200,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 10,
    elevation: 10,
  },
  alertBannerText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
  },
  googleMapsTopRightControls: {
    position: 'absolute',
    right: 16,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 10,
    zIndex: 9999,
  },
  googleMapsCtrlBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
    borderWidth: 1,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
  },
  soloMapControlsGroup: {
    position: 'absolute',
    right: 16,
    bottom: 256,
    flexDirection: 'column',
    gap: 10,
    zIndex: 96,
  },
  circularSoloMapCtrlBtn: {
    width: 44,
    height: 44,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#0B1220',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
    borderWidth: 1,
  },
  lightGlassShadow: {
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.1,
    shadowRadius: 10,
  },
  darkGlassShadow: {
    shadowColor: '#38BDF8',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.35,
    shadowRadius: 12,
  },
  locateMyPositionPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#F0F7FF',
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 18,
    marginBottom: 14,
    borderWidth: 1.5,
    borderColor: '#BAE6FD',
    gap: 8,
    width: '100%',
    shadowColor: '#007AFF',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 6,
    elevation: 2,
  },
  locatePulseRing: {
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: 'rgba(0, 122, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  locatePulseCenter: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#007AFF',
  },
  locateMyPositionText: {
    fontSize: 13,
    fontWeight: '700',
    color: '#007AFF',
    flex: 1,
    textAlign: 'center',
  },
  noCircleCard: {
    position: 'absolute',
    bottom: 18,
    left: 16,
    right: 16,
    borderRadius: 24,
    padding: 18,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.12,
    shadowRadius: 20,
    elevation: 8,
    zIndex: 95,
    borderWidth: 1,
  },
  noCircleHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    width: '100%',
    marginBottom: 10,
  },
  noCircleIconBadge: {
    width: 42,
    height: 42,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  noCircleTitle: {
    fontSize: 17,
    fontWeight: '800',
    letterSpacing: -0.3,
  },
  noCircleTagline: {
    fontSize: 12,
    fontWeight: '500',
    marginTop: 1,
  },
  noCircleGpsChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  noCircleGpsDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
  },
  noCircleGpsText: {
    fontSize: 11,
    fontWeight: '700',
  },
  noCircleSubtitle: {
    fontSize: 13,
    lineHeight: 19,
    marginBottom: 16,
  },
  noCircleActionRow: {
    flexDirection: 'row',
    gap: 10,
    width: '100%',
  },
  noCircleBtnPrimary: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 15,
  },
  noCircleBtnPrimaryText: {
    fontSize: 14,
    fontWeight: '700',
    color: '#FFFFFF',
  },
  noCircleBtnSecondary: {
    flex: 1,
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 7,
    borderRadius: 15,
    borderWidth: 1,
  },
  noCircleBtnSecondaryText: {
    fontSize: 14,
    fontWeight: '700',
  },
  activeTimelineRouteBanner: {
    position: 'absolute',
    top: 110,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#4F46E5',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 22,
    gap: 8,
    shadowColor: '#4F46E5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 6,
    zIndex: 90,
  },
  activeTimelineRouteBadge: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeTimelineRouteText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    maxWidth: 180,
  },
  activeTimelineRouteClose: {
    padding: 2,
    marginLeft: 4,
  },
  activeBubbleFloatingBanner: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#8B5CF6',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 22,
    gap: 8,
    shadowColor: '#8B5CF6',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 8,
    elevation: 8,
    zIndex: 92,
  },
  activeBubbleFloatingBadge: {
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(255, 255, 255, 0.25)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  activeBubbleFloatingText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  activeBubbleFloatingBurstBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(239, 68, 68, 0.9)',
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: 12,
    marginLeft: 4,
  },
  activeBubbleFloatingBurstText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '800',
  },
  activeSOSBanner: {
    position: 'absolute',
    left: 16,
    right: 16,
    zIndex: 9999,
    backgroundColor: '#7F1D1D',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.5,
    shadowRadius: 10,
    elevation: 10,
    borderWidth: 1.5,
    borderColor: '#F87171',
  },
  activeSOSPulseDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#EF4444',
    marginRight: 10,
  },
  activeSOSTitle: {
    color: '#FFFFFF',
    fontWeight: '900',
    fontSize: 12,
    letterSpacing: 0.5,
  },
  activeSOSSub: {
    color: '#FECACA',
    fontSize: 10,
    fontWeight: '600',
  },
  activeSOSCallBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#DC2626',
    paddingHorizontal: 10,
    paddingVertical: 7,
    borderRadius: 12,
    marginRight: 6,
    borderWidth: 1,
    borderColor: '#B91C1C',
  },
  activeSOSCallText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '900',
  },
  activeSOSResolveBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  activeSOSResolveText: {
    color: '#15803D',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
  },
});
