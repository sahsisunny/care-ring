export interface TelemetryPing {
  type?: 'TELEMETRY_PING';
  userId: string;
  circleId: string;
  userName?: string;
  latitude: number;
  longitude: number;
  speed: number;        // in km/h
  heading: number;      // 0 - 360 degrees
  batteryLevel: number; // 0 - 100
  isCharging: boolean;
  timestamp: number;    // epoch ms
  accuracy?: number;    // meters
  altitude?: number;    // meters
  activity?: string;
  activityConfidence?: number;
  activityStartedAt?: number;
}

export interface TelemetryBroadcastData extends TelemetryPing {
  resolvedAddress?: string | null;
  isStationary: boolean;
  stationarySince?: string | null;
  avatarUrl?: string | null;
  inBubble?: boolean;
  bubbleRadius?: number;
  bubbleUntil?: string | null;
  activity?: string;
  activityConfidence?: number;
  activityStartedAt?: number;
}

export interface GeofenceAlertData {
  userId: string;
  userName: string;
  placeId: string;
  placeName: string;
  event: 'ENTER' | 'EXIT';
  timestamp: number;
}

export interface SOSAlertData {
  id?: string;
  userId: string;
  userName: string;
  phone?: string | null;
  circleId: string;
  latitude: number;
  longitude: number;
  placeName?: string | null;
  address?: string | null;
  timestamp: number;
}

export interface AddressResolvedData {
  userId: string;
  circleId: string;
  address: string;
  latitude: number;
  longitude: number;
}

export interface SpeedingAlertData {
  userId: string;
  userName: string;
  speed: number;
  latitude: number;
  longitude: number;
  timestamp: number;
}

export interface MovementAlertData {
  userId: string;
  userName: string;
  speed: number;
  latitude: number;
  longitude: number;
  timestamp: number;
}

export interface SafetyAlertData {
  userId: string;
  userName: string;
  circleId: string;
  eventType: string;
  severity: string;
  confidence: number;
  title: string;
  message: string;
  speed?: number;
  latitude?: number;
  longitude?: number;
  timestamp: number;
}

export interface MemberJoinedData {
  circleId: string;
  member: {
    id: string;
    fullName: string;
    email?: string;
    phone?: string | null;
    avatarUrl?: string | null;
    role: string;
    batteryLevel?: number;
    isBatteryCharging?: boolean;
    latitude?: number;
    longitude?: number;
    address?: string | null;
    isOnline: boolean;
    joinedAt: string;
  };
}

export interface MemberLeftData {
  circleId: string;
  userId: string;
  userName?: string;
}

export interface CircleUpdatedData {
  circleId: string;
  name?: string;
  circleType?: string;
  badgeEmoji?: string;
  imageUrl?: string | null;
  distanceUnit?: string;
}

export interface CircleMetaUpdatedData {
  circleId: string;
  circleType?: string;
  badgeEmoji?: string;
  imageUrl?: string | null;
  distanceUnit?: string;
}

export interface NicknameUpdatedData {
  circleId: string;
  userId: string;
  targetUserId: string;
  nickname: string;
}

export interface NicknameDeletedData {
  circleId: string;
  userId: string;
  targetUserId: string;
}

export interface FavoritesUpdatedData {
  circleId: string;
  userId: string;
  favoriteUserId: string;
  isFavorite: boolean;
}

export interface UserPreferencesUpdatedData {
  userId: string;
  preferences: any;
}

export interface CircleDeletedData {
  circleId: string;
}

export interface PlaceCreatedData {
  circleId: string;
  place: any;
}

export interface PlaceUpdatedData {
  circleId: string;
  place: any;
}

export interface PlaceDeletedData {
  circleId: string;
  placeId: string;
}

export interface BubbleStatusData {
  circleId: string;
  userId: string;
  bubbleUntil: string | null;
  bubbleRadius: number;
  latitude?: number;
  longitude?: number;
}

export interface ProfileUpdatedData {
  userId: string;
  fullName?: string;
  avatarUrl?: string | null;
  phone?: string | null;
}

export type OutgoingWSMessage =
  | { type: 'TELEMETRY_UPDATE'; data: TelemetryBroadcastData }
  | { type: 'DRIVE_TRIP_COMPLETED'; data: any }
  | { type: 'DRIVE_SCORE_UPDATED'; data: any }
  | { type: 'GEOFENCE_ALERT'; data: GeofenceAlertData }
  | { type: 'SOS_ALERT'; data: SOSAlertData }
  | {
      type: 'SOS_RESOLVED';
      data: {
        userId: string;
        userName?: string;
        circleId: string;
        timestamp: number;
      };
    }
  | { type: 'ADDRESS_RESOLVED'; data: AddressResolvedData }
  | { type: 'SPEEDING_ALERT'; data: SpeedingAlertData }
  | { type: 'MOVEMENT_ALERT'; data: MovementAlertData }
  | { type: 'SAFETY_ALERT'; data: SafetyAlertData }
  | { type: 'CHAT_MESSAGE'; data: any }
  | { type: 'DIRECT_MESSAGE'; data: any }
  | { type: 'TYPING_STATUS'; data: any }
  | { type: 'DIRECT_TYPING_STATUS'; data: any }
  | { type: 'LIVE_REACTION'; data: any }
  | { type: 'CHECK_IN'; data: any }
  | {
      type: 'PRESENCE_CHANGE';
      data: {
        userId: string;
        circleId: string;
        isOnline: boolean;
        lastOnlineAt: string;
      };
    }
  | { type: 'MEMBER_JOINED'; data: MemberJoinedData }
  | { type: 'MEMBER_LEFT'; data: MemberLeftData }
  | { type: 'CIRCLE_UPDATED'; data: CircleUpdatedData }
  | { type: 'CIRCLE_META_UPDATED'; data: CircleMetaUpdatedData }
  | { type: 'CIRCLE_DELETED'; data: CircleDeletedData }
  | { type: 'PLACE_CREATED'; data: PlaceCreatedData }
  | { type: 'PLACE_UPDATED'; data: PlaceUpdatedData }
  | { type: 'PLACE_DELETED'; data: PlaceDeletedData }
  | { type: 'NICKNAME_UPDATED'; data: NicknameUpdatedData }
  | { type: 'NICKNAME_DELETED'; data: NicknameDeletedData }
  | { type: 'FAVORITES_UPDATED'; data: FavoritesUpdatedData }
  | { type: 'USER_PREFERENCES_UPDATED'; data: UserPreferencesUpdatedData }
  | { type: 'BUBBLE_STATUS_CHANGED'; data: BubbleStatusData }
  | { type: 'PROFILE_UPDATED'; data: ProfileUpdatedData }
  | {
      type: 'MEMBER_ROLE_UPDATED';
      data: {
        circleId: string;
        userId: string;
        newRole: string;
        updatedBy?: string;
      };
    }
  | {
      type: 'MEMBER_REMOVED';
      data: {
        circleId: string;
        userId: string;
        userName?: string;
        removedBy?: string;
      };
    }
  | {
      type: 'INVITE_CODE_REGENERATED';
      data: {
        circleId: string;
        newInviteCode: string;
        regeneratedBy?: string;
      };
    }
  | {
      type: 'NOTIFICATION_CREATED';
      data: {
        id: string;
        circleId?: string;
        type: string;
        title: string;
        body: string;
        data?: any;
        createdAt: string;
      };
    }
  | { type: 'ERROR'; message: string }
  | { type: 'CONNECTED'; circleId: string; userId: string };
