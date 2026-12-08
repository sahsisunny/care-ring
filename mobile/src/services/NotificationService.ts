import { Platform, AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafeNotifications } from './SafeNotifications';
import { getMovementActivity } from '../models/MovementActivity';
import { distancePreferencesService } from './DistancePreferencesService';
import { formatSpeed } from '../utils/geoMath';

const PREFS_STORAGE_KEY = '@carering_notification_preferences_v1';

export interface NotificationPreferences {
  enabled: boolean;
  speedingAlerts: boolean;
  speedThresholdKmH: number;
  movementAlerts: boolean;
  chatAlerts: boolean;
  geofenceAlerts: boolean;
  sosAlerts: boolean;
  soundEnabled: boolean;
  lowBatteryAlerts?: boolean;
}

export const DEFAULT_PREFERENCES: NotificationPreferences = {
  enabled: true,
  speedingAlerts: true,
  speedThresholdKmH: 80,
  movementAlerts: true,
  chatAlerts: true,
  geofenceAlerts: true,
  sosAlerts: true,
  soundEnabled: true,
  lowBatteryAlerts: true,
};

export interface InAppNotification {
  id: string;
  type: 'speeding' | 'movement' | 'chat' | 'geofence' | 'sos' | 'info' | 'battery';
  title: string;
  message: string;
  timestamp: number;
  avatarUrl?: string | null;
  userName?: string;
  userId?: string;
  actionPayload?: any;
}

type NotificationListener = (notification: InAppNotification) => void;

class NotificationService {
  private preferences: NotificationPreferences = { ...DEFAULT_PREFERENCES };
  private listeners: Set<NotificationListener> = new Set();
  private prefsListeners: Set<(prefs: NotificationPreferences) => void> = new Set();
  private initialized = false;
  private hasNativePermission = false;
  private lastAlertTimestamps: Map<string, number> = new Map();
  private currentUserId: string | null = null;

  constructor() {
    this.init();
  }

  public setCurrentUserId(userId: string | null): void {
    this.currentUserId = userId;
  }

  public isSelfUser(userId?: string | null): boolean {
    if (!userId || !this.currentUserId) return false;
    const cleanA = userId.replace(/-/g, '').toLowerCase();
    const cleanB = this.currentUserId.replace(/-/g, '').toLowerCase();
    return cleanA === cleanB;
  }

  public async init(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    try {
      // 1. Load preferences from AsyncStorage
      const stored = await AsyncStorage.getItem(PREFS_STORAGE_KEY);
      if (stored) {
        this.preferences = { ...DEFAULT_PREFERENCES, ...JSON.parse(stored) };
        this.prefsListeners.forEach((fn) => {
          try {
            fn({ ...this.preferences });
          } catch {}
        });
      }
    } catch (e) {
      console.warn('[NotificationService] Error loading preferences:', e);
    }

    try {
      // 2. Configure expo-notifications handler (native standalone builds only)
      if (Platform.OS !== 'web' && !SafeNotifications.isExpoGo) {
        SafeNotifications.setNotificationHandler({
          handleNotification: async () => ({
            // While the app is active in foreground, custom InAppPushBanner is displayed.
            // Suppress system shade banner to eliminate duplicate alerts and double chimes.
            shouldShowAlert: false,
            shouldPlaySound: false,
            shouldSetBadge: false,
            shouldPresentAlert: false,
            shouldShowBanner: false,
            shouldShowList: false,
          }),
        });

        // Setup production-grade Android notification channels (Android 8+ O+)
        if (Platform.OS === 'android') {
          await SafeNotifications.setNotificationChannelAsync('emergency_sos', {
            name: 'Emergency SOS & Crash Alerts',
            description: 'Critical life-safety SOS broadcasts and crash detection countdowns',
            importance: 5, // MAX
            vibrationPattern: [0, 500, 200, 500, 200, 500],
            lightColor: '#E11D48',
            bypassDnd: true,
            lockscreenVisibility: 1, // PUBLIC
          });

          await SafeNotifications.setNotificationChannelAsync('safety_alerts', {
            name: 'Driving & Safety Alerts',
            description: 'Speeding, hard braking, and driving safety notifications',
            importance: 4, // HIGH
            vibrationPattern: [0, 250, 150, 250],
            lightColor: '#2563EB',
          });

          await SafeNotifications.setNotificationChannelAsync('geofence_places', {
            name: 'Place Arrival & Departure Alerts',
            description: 'Alerts when circle members arrive at or leave saved places',
            importance: 4, // HIGH
            vibrationPattern: [0, 200, 100, 200],
            lightColor: '#10B981',
          });

          await SafeNotifications.setNotificationChannelAsync('chat_messages', {
            name: 'Family & Direct Chat',
            description: 'Messages and quick check-ins from your family circle',
            importance: 4, // HIGH
            vibrationPattern: [0, 150, 100],
            lightColor: '#2563EB',
          });

          await SafeNotifications.setNotificationChannelAsync('battery_alerts', {
            name: 'Low Battery Warnings',
            description: 'Alerts when a circle member phone battery drops below 20%',
            importance: 3, // DEFAULT
            lightColor: '#F59E0B',
          });
        }
      }
    } catch (err) {
      console.warn('[NotificationService] SafeNotifications setup notice:', err);
    }
  }

  public async requestPermissions(): Promise<boolean> {
    if (Platform.OS === 'web' || SafeNotifications.isExpoGo) return true;
    try {
      const { status: existingStatus } = await SafeNotifications.getPermissionsAsync();
      let finalStatus = existingStatus;
      if (existingStatus !== 'granted') {
        const { status } = await SafeNotifications.requestPermissionsAsync();
        finalStatus = status;
      }
      this.hasNativePermission = finalStatus === 'granted';
      return this.hasNativePermission;
    } catch (err) {
      console.warn('[NotificationService] requestPermissions error:', err);
      return false;
    }
  }

  public getPreferences(): NotificationPreferences {
    return { ...this.preferences };
  }

  public isSOSAlertsEnabled(): boolean {
    return Boolean(this.preferences.enabled && this.preferences.sosAlerts);
  }

  public isSoundEnabled(): boolean {
    return Boolean(this.preferences.enabled && this.preferences.soundEnabled);
  }

  public subscribePreferences(listener: (prefs: NotificationPreferences) => void): () => void {
    this.prefsListeners.add(listener);
    return () => {
      this.prefsListeners.delete(listener);
    };
  }

  public async updatePreferences(nextPrefs: Partial<NotificationPreferences>): Promise<NotificationPreferences> {
    this.preferences = { ...this.preferences, ...nextPrefs };
    try {
      await AsyncStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(this.preferences));
    } catch (e) {
      console.warn('[NotificationService] Error saving preferences:', e);
    }
    this.prefsListeners.forEach((fn) => {
      try {
        fn({ ...this.preferences });
      } catch (err) {
        console.warn('[NotificationService] prefsListener error:', err);
      }
    });
    return { ...this.preferences };
  }

  public subscribe(listener: NotificationListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private dispatchToListeners(notification: InAppNotification): void {
    this.listeners.forEach((listener) => {
      try {
        listener(notification);
      } catch (err) {
        console.warn('[NotificationService] Listener error:', err);
      }
    });
  }

  public async triggerNotification(notification: InAppNotification): Promise<void> {
    if (!this.preferences.enabled) return;

    // Absolute Rule: NEVER alert a user about their own actions (e.g. "You left Home" or "You are speeding")
    if (notification.userId && this.isSelfUser(notification.userId)) {
      return;
    }

    // Check specific category toggles
    if (notification.type === 'speeding' && !this.preferences.speedingAlerts) return;
    if (notification.type === 'movement' && !this.preferences.movementAlerts) return;
    if (notification.type === 'chat' && !this.preferences.chatAlerts) return;
    if (notification.type === 'geofence' && !this.preferences.geofenceAlerts) return;
    if (notification.type === 'sos' && !this.preferences.sosAlerts) return;
    if (notification.type === 'battery' && this.preferences.lowBatteryAlerts === false) return;

    const isForeground = AppState.currentState === 'active';

    if (isForeground) {
      // Local in-app banner broadcast only when active in foreground
      this.dispatchToListeners(notification);
    } else {
      // Background / Phone locked: Schedule native system push notification
      if (Platform.OS !== 'web' && !SafeNotifications.isExpoGo) {
        try {
          let channelId = 'safety_alerts';
          if (notification.type === 'chat') channelId = 'chat_messages';
          else if (notification.type === 'geofence') channelId = 'geofence_places';
          else if (notification.type === 'battery') channelId = 'battery_alerts';
          else if (notification.type === 'sos') channelId = 'emergency_sos';

          await SafeNotifications.scheduleNotificationAsync({
            content: {
              title: notification.title,
              body: notification.message,
              sound: this.preferences.soundEnabled,
              priority: notification.type === 'sos' ? 'max' : 'high',
              ...(Platform.OS === 'android' ? { channelId } : {}),
              data: {
                id: notification.id,
                type: notification.type,
                userId: notification.userId,
                userName: notification.userName,
                avatarUrl: notification.avatarUrl,
                actionPayload: notification.actionPayload,
              },
            },
            trigger: null, // deliver immediately
          });
        } catch (err) {
          console.warn('[NotificationService] scheduleNotificationAsync error:', err);
        }
      }
    }
  }

  // 1. High Speeding Notification
  public notifySpeeding(userName: string, speedKmH: number, userId?: string, avatarUrl?: string | null): void {
    if (!this.preferences.enabled || !this.preferences.speedingAlerts) return;
    if (this.isSelfUser(userId)) return;
    const threshold = this.preferences.speedThresholdKmH || 80;
    if (speedKmH < threshold) return;

    const key = `speeding_${userId || userName}`;
    const now = Date.now();
    const last = this.lastAlertTimestamps.get(key) || 0;
    // Debounce 3 minutes per member to eliminate repetitive speed alerts
    if (now - last < 180000) return;
    this.lastAlertTimestamps.set(key, now);

    const unit = distancePreferencesService.getPreferencesSync().unit;
    const formattedSpeed = formatSpeed(speedKmH, unit);

    this.triggerNotification({
      id: `speed_${Date.now()}_${Math.random()}`,
      type: 'speeding',
      title: '🚨 High Speed Warning',
      message: `${userName} is driving at ${formattedSpeed}.`,
      timestamp: now,
      userName,
      userId,
      avatarUrl,
      actionPayload: { speedKmH, memberId: userId },
    });
  }

  // 1b. Low Battery Notification
  public notifyLowBattery(userName: string, batteryLevel: number, userId?: string, avatarUrl?: string | null): void {
    if (!this.preferences.enabled || this.preferences.lowBatteryAlerts === false) return;
    if (this.isSelfUser(userId)) return;
    const key = `battery_${userId || userName}`;
    const now = Date.now();
    const last = this.lastAlertTimestamps.get(key) || 0;
    // Debounce 30 minutes per member (low battery is not rapidly actionable)
    if (now - last < 1800000) return;
    this.lastAlertTimestamps.set(key, now);

    this.triggerNotification({
      id: `battery_${Date.now()}_${Math.random()}`,
      type: 'battery',
      title: '🪫 Low Battery Alert',
      message: `${userName}'s phone battery has dropped to ${batteryLevel}%.`,
      timestamp: now,
      userName,
      userId,
      avatarUrl,
      actionPayload: { batteryLevel, memberId: userId },
    });
  }

  // 2. Movement / Activity Notification
  public notifyMovement(userName: string, speedKmH: number, userId?: string, avatarUrl?: string | null, activityType?: string): void {
    if (!this.preferences.enabled || !this.preferences.movementAlerts) return;
    if (this.isSelfUser(userId)) return;
    const key = `movement_${userId || userName}`;
    const now = Date.now();
    const last = this.lastAlertTimestamps.get(key) || 0;
    // Debounce 5 minutes per member
    if (now - last < 300000) return;
    this.lastAlertTimestamps.set(key, now);

    const activity = getMovementActivity(speedKmH, false, activityType);
    this.triggerNotification({
      id: `move_${Date.now()}_${Math.random()}`,
      type: 'movement',
      title: `${activity.emoji} ${activity.label} Detected`,
      message: `${userName} is ${activity.verb} (${Math.round(speedKmH)} km/h).`,
      timestamp: now,
      userName,
      userId,
      avatarUrl,
      actionPayload: { speedKmH, memberId: userId },
    });
  }

  // 2b. Driving Safety Event Notification
  public notifySafetyAlert(
    title: string,
    message: string,
    userId?: string,
    avatarUrl?: string | null
  ): void {
    if (!this.preferences.enabled || !this.preferences.speedingAlerts) return;
    if (this.isSelfUser(userId)) return;
    this.triggerNotification({
      id: `safety_${Date.now()}_${Math.random()}`,
      type: 'speeding',
      title,
      message,
      timestamp: Date.now(),
      userId,
      avatarUrl,
    });
  }

  // 3. Chat Message Notification
  public notifyChat(
    senderName: string,
    messageText: string,
    senderId?: string,
    avatarUrl?: string | null,
    isDirect?: boolean
  ): void {
    if (!this.preferences.enabled || !this.preferences.chatAlerts) return;
    if (this.isSelfUser(senderId)) return;
    this.triggerNotification({
      id: `chat_${Date.now()}_${Math.random()}`,
      type: 'chat',
      title: isDirect ? `💬 Direct message from ${senderName}` : `💬 ${senderName} in Family Chat`,
      message: messageText.length > 80 ? `${messageText.substring(0, 77)}...` : messageText,
      timestamp: Date.now(),
      userName: senderName,
      userId: senderId,
      avatarUrl,
      actionPayload: { isDirect, senderId },
    });
  }

  // 4. Geofence Place Arrival / Departure
  public notifyGeofence(
    userName: string,
    placeName: string,
    eventType: 'ENTER' | 'EXIT',
    userId?: string
  ): void {
    if (!this.preferences.enabled || !this.preferences.geofenceAlerts) return;
    if (this.isSelfUser(userId)) return;

    // Debounce 5 minutes per member per place per event to eliminate jitter/double alerts
    const key = `geofence_${userId || userName}_${placeName}_${eventType}`;
    const now = Date.now();
    const last = this.lastAlertTimestamps.get(key) || 0;
    if (now - last < 300000) return;
    this.lastAlertTimestamps.set(key, now);

    const action = eventType === 'ENTER' ? 'arrived at' : 'left';
    this.triggerNotification({
      id: `geofence_${Date.now()}_${Math.random()}`,
      type: 'geofence',
      title: `📍 ${placeName} Update`,
      message: `${userName} has ${action} ${placeName}.`,
      timestamp: Date.now(),
      userName,
      userId,
      actionPayload: { placeName, eventType, memberId: userId },
    });
  }

  // 5. Emergency SOS Broadcast
  public notifySOS(userName: string, phone?: string | null, userId?: string): void {
    if (!this.preferences.enabled || !this.preferences.sosAlerts) return;
    if (this.isSelfUser(userId)) return;
    this.triggerNotification({
      id: `sos_${Date.now()}_${Math.random()}`,
      type: 'sos',
      title: '🆘 CRITICAL SOS ALERT',
      message: `${userName} triggered an Emergency SOS! Tap to locate immediately.`,
      timestamp: Date.now(),
      userName,
      userId,
      actionPayload: { phone, memberId: userId },
    });
  }

  // 5b. New Member Joined Alert
  public notifyMemberJoined(userName: string, userId?: string): void {
    this.triggerNotification({
      id: `join_${Date.now()}_${Math.random()}`,
      type: 'info',
      title: '🎉 New Member Joined',
      message: `${userName} has joined your family circle!`,
      timestamp: Date.now(),
      userName,
      userId,
    });
  }

  // 6. Test Push Notification
  public sendTestNotification(): void {
    this.triggerNotification({
      id: `test_${Date.now()}`,
      type: 'info',
      title: '🔔 Push Notifications Active',
      message: 'CareRing notification engine is active and ready to deliver real-time driving & safety alerts.',
      timestamp: Date.now(),
      userName: 'CareRing Safety',
    });
  }
}

export const notificationService = new NotificationService();
