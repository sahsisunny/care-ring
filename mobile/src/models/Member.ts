import { getMovementActivity, MovementActivityInfo, MovementActivityType } from './MovementActivity';
import { isToday, isYesterday, isThisYear, formatLocalTime, safeParseDate } from '../utils/dateUtils';
import { formatSpeed } from '../utils/geoMath';

export interface MemberData {
  id: string;
  fullName: string;
  nickname?: string | null;
  avatarUrl?: string | null;
  phone?: string | null;
  role: string;
  latitude: number;
  longitude: number;
  speed: number; // km/h
  heading: number; // degrees 0-360
  batteryLevel: number; // 0-100
  isCharging: boolean;
  resolvedAddress?: string | null;
  lastOnlineAt: Date;
  lastLocationTime?: Date | null;
  stationarySince?: Date | null;
  isStationary: boolean;
  isMoving: boolean;
  isOnline: boolean;
  joinedAt?: Date | null;
  createdAt?: Date | null;
  bubbleUntil?: Date | null;
  bubbleRadius?: number;
  inBubble?: boolean;
  activityType?: MovementActivityType;
  activityConfidence?: number;
  activityStartedAt?: Date | null;
  recentSafetyEvent?: string;
  safetySeverity?: string;
  safetyScore?: number;
}

export function isMemberMoving(member: {
  speed?: number;
  isStationary?: boolean;
  activityType?: string;
  lastLocationTime?: any;
  lastOnlineAt?: any;
}): boolean {
  const speed = typeof member.speed === 'number' && !isNaN(member.speed) ? member.speed : 0;
  if (speed < 1.8) return false;
  if (speed > 5.0) return true;
  if (member.activityType) {
    const act = member.activityType.toLowerCase();
    if (act === 'stationary' || act === 'still') return false;
    if (['walking', 'running', 'cycling', 'driving', 'riding', 'high_speed'].includes(act)) return true;
    if (act === 'unknown' || act === 'moving') return speed >= 1.8;
  }
  return speed >= 1.8 && !member.isStationary;
}

export function parseMember(json: Record<string, any>): MemberData {
  const parseDate = (val: any): Date | null => {
    if (!val) return null;
    if (val instanceof Date) return val;
    if (typeof val === 'number') return new Date(val);
    const parsed = new Date(val);
    return isNaN(parsed.getTime()) ? null : parsed;
  };

  const lastOnline = parseDate(json.last_online_at || json.lastOnlineAt) || new Date();
  const diffMinutes = (Date.now() - lastOnline.getTime()) / (1000 * 60);

  const speed = typeof json.speed === 'number' ? json.speed : 0;
  const isStationary = json.is_stationary !== undefined ? Boolean(json.is_stationary) : (speed < 1.8);
  const bubbleUntil = parseDate(json.bubble_until || json.bubbleUntil);
  const bubbleRadius = typeof json.bubble_radius === 'number'
    ? json.bubble_radius
    : (typeof json.bubbleRadius === 'number' ? json.bubbleRadius : 0);
  const inBubble = json.in_bubble !== undefined
    ? Boolean(json.in_bubble)
    : (json.inBubble !== undefined ? Boolean(json.inBubble) : Boolean(bubbleUntil && bubbleUntil.getTime() > Date.now()));

  const rawAct = json.activity_type || json.activityType || json.activity || json.last_activity;
  const activityType = rawAct ? String(rawAct).toLowerCase() as MovementActivityType : undefined;
  const activityConfidence = typeof json.activity_confidence === 'number'
    ? json.activity_confidence
    : (typeof json.activityConfidence === 'number' ? json.activityConfidence : undefined);
  const activityStartedAt = parseDate(json.activity_started_at || json.activityStartedAt);

  const isMoving = isMemberMoving({ speed, isStationary, activityType });

  return {
    id: String(json.id),
    fullName: String(json.full_name || json.fullName || json.name || 'Family Member'),
    nickname: json.nickname ? String(json.nickname) : null,
    avatarUrl: json.avatar_url || json.avatarUrl || null,
    phone: json.phone || null,
    role: String(json.role || 'member'),
    latitude: (() => {
      const v = json.latitude ?? json.last_latitude;
      return (v != null && v !== '' && !isNaN(Number(v))) ? Number(v) : (null as any);
    })(),
    longitude: (() => {
      const v = json.longitude ?? json.last_longitude;
      return (v != null && v !== '' && !isNaN(Number(v))) ? Number(v) : (null as any);
    })(),
    speed,
    heading: typeof json.heading === 'number' ? json.heading : 0,
    batteryLevel: typeof json.battery_level === 'number' ? json.battery_level : (typeof json.batteryLevel === 'number' ? json.batteryLevel : 100),
    isCharging: Boolean(json.is_charging ?? json.isCharging ?? json.is_battery_charging ?? false),
    resolvedAddress: json.resolved_address || json.resolvedAddress || json.address || json.last_address || null,
    lastOnlineAt: lastOnline,
    lastLocationTime: parseDate(json.last_location_time || json.lastLocationTime),
    stationarySince: parseDate(json.stationary_since || json.stationarySince),
    isStationary,
    isMoving,
    isOnline: json.is_online !== undefined
      ? Boolean(json.is_online)
      : (json.isOnline !== undefined ? Boolean(json.isOnline) : diffMinutes < 4),
    joinedAt: parseDate(json.joined_at || json.joinedAt),
    createdAt: parseDate(json.created_at || json.createdAt || json.user_created_at || json.userCreatedAt),
    bubbleUntil,
    bubbleRadius,
    inBubble,
    activityType,
    activityConfidence,
    activityStartedAt,
    recentSafetyEvent: json.recent_safety_event || json.recentSafetyEvent || undefined,
    safetySeverity: json.safety_severity || json.safetySeverity || undefined,
    safetyScore: typeof json.safety_score === 'number' ? json.safety_score : (typeof json.safetyScore === 'number' ? json.safetyScore : undefined),
  };
}

export function formatJoinedDate(date?: Date | string | null): string {
  if (!date) return 'Recently';
  const d = date instanceof Date ? date : new Date(date);
  if (isNaN(d.getTime())) return 'Recently';
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function getMemberInitials(name: string): string {
  if (!name || !name.trim()) return 'U';
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return parts[0][0].toUpperCase();
}

export function formatLastSeenTime(date?: any): string {
  const d = safeParseDate(date);
  if (!d) return 'recently';
  const diffMs = Date.now() - d.getTime();
  if (diffMs <= 0) return 'just now';
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  if (diffMinutes < 1) return 'just now';
  if (diffMinutes < 60) return `${diffMinutes}m ago`;
  const diffHours = Math.floor(diffMinutes / 60);

  if (diffHours < 24 && isToday(d)) {
    return `${diffHours}h ago`;
  }
  const timeStr = formatLocalTime(d);
  if (isYesterday(d)) {
    return `Yesterday, ${timeStr}`;
  }
  const dateOptions: Intl.DateTimeFormatOptions = isThisYear(d)
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' };
  return `${d.toLocaleDateString([], dateOptions)}, ${timeStr}`;
}

export function formatSinceTime(member: MemberData): string {
  const lastActiveDate = safeParseDate(member.lastLocationTime) || safeParseDate(member.lastOnlineAt);
  const now = Date.now();
  const isStale = Boolean(lastActiveDate && (now - lastActiveDate.getTime() > 120000));
  if (isStale) {
    return `Last seen ${formatLastSeenTime(lastActiveDate)}`;
  }

  const isMoving = isMemberMoving(member);
  if (isMoving && (member.speed || 0) >= 1.8) {
    const act = getMovementActivity(member.speed, member.isStationary, member.activityType);
    return `${act.label} • ${Math.round(member.speed)} km/h`;
  }

  const sinceTime = safeParseDate(member.stationarySince) ||
                    safeParseDate(member.lastLocationTime) ||
                    safeParseDate(member.lastOnlineAt) ||
                    new Date();
  const diffMs = now - sinceTime.getTime();
  const diffMinutes = Math.floor(diffMs / (1000 * 60));
  const diffHours = Math.floor(diffMinutes / 60);
  const diffDays = Math.floor(diffHours / 24);

  // Time format e.g. 10:15 AM in local device timezone
  const timeStr = formatLocalTime(sinceTime);

  if (diffMinutes < 1) {
    return 'Just arrived';
  } else if (diffMinutes < 60) {
    return `Since ${timeStr} (${diffMinutes}m)`;
  } else if (diffHours < 24 && isToday(sinceTime)) {
    const remMins = diffMinutes % 60;
    const durStr = remMins > 0 ? `${diffHours}h ${remMins}m` : `${diffHours}h`;
    return `Since ${timeStr} (${durStr})`;
  } else if (isYesterday(sinceTime)) {
    const remMins = diffMinutes % 60;
    const durStr = diffHours < 24
      ? (remMins > 0 ? `${diffHours}h ${remMins}m` : `${diffHours}h`)
      : `${Math.max(1, diffDays)}d`;
    return `Since Yesterday, ${timeStr} (${durStr})`;
  } else {
    const dateOptions: Intl.DateTimeFormatOptions = isThisYear(sinceTime)
      ? { month: 'short', day: 'numeric' }
      : { month: 'short', day: 'numeric', year: 'numeric' };
    const dateStr = sinceTime.toLocaleDateString([], dateOptions);
    const durStr = `${Math.max(1, diffDays)}d`;
    return `Since ${dateStr}, ${timeStr} (${durStr})`;
  }
}

export interface UnifiedMemberStatus {
  isMoving: boolean;
  isGhostMode: boolean;
  isOnline: boolean;
  activity: MovementActivityInfo | null;
  /** Canonical label shown identically across all screens: e.g. "Driving • 35 km/h", "Walking • 5 km/h", "Ghost Mode", "Stationary", "Offline" */
  label: string;
  /** Compact label for tight pills/radar: e.g. "35 km/h", "5 km/h", "Ghost", "Stationary", "Offline" */
  shortLabel: string;
  /** Consistent duration/activity context: e.g. "Driving • 35 km/h" or "Since 9:14 PM (9m)" or "Last seen 4m ago" */
  sinceText: string;
  tone: 'moving' | 'ghost' | 'stationary' | 'offline';
}

export function getUnifiedMemberStatus(
  member: Partial<MemberData>,
  options?: { isSelf?: boolean; unit?: 'metric' | 'imperial' }
): UnifiedMemberStatus {
  const isSelf = Boolean(options?.isSelf);
  const unit = options?.unit || 'metric';
  const rawSpeed = typeof member.speed === 'number' && !isNaN(member.speed) ? Math.max(0, member.speed) : 0;
  const isGhostMode = Boolean(isSelf && member.inBubble);
  const isOnline = member.isOnline !== false;
  const isMoving = isMemberMoving({
    speed: rawSpeed,
    isStationary: member.isStationary,
    activityType: member.activityType,
  });

  if (isGhostMode) {
    return {
      isMoving: false,
      isGhostMode: true,
      isOnline,
      activity: null,
      label: 'Ghost Mode',
      shortLabel: 'Ghost',
      sinceText: 'Ghost Mode',
      tone: 'ghost',
    };
  }

  if (isMoving) {
    const activity = getMovementActivity(rawSpeed, false, member.activityType);
    const spdStr = formatSpeed(rawSpeed, unit);
    const label = rawSpeed >= 1.8 ? `${activity.label} • ${spdStr}` : activity.label;
    return {
      isMoving: true,
      isGhostMode: false,
      isOnline: true,
      activity,
      label,
      shortLabel: rawSpeed >= 1.8 ? spdStr : activity.label,
      sinceText: label,
      tone: 'moving',
    };
  }

  const sinceText = formatSinceTime(member as MemberData);
  if (!isOnline) {
    return {
      isMoving: false,
      isGhostMode: false,
      isOnline: false,
      activity: null,
      label: 'Offline',
      shortLabel: 'Offline',
      sinceText,
      tone: 'offline',
    };
  }

  return {
    isMoving: false,
    isGhostMode: false,
    isOnline: true,
    activity: null,
    label: 'Stationary',
    shortLabel: 'Stationary',
    sinceText,
    tone: 'stationary',
  };
}



