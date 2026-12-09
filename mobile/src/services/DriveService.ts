import type {
  DriveEventType,
  EventSeverity,
  EventStatus,
  TripMode,
  TripRole,
  TripStatus,
  TripUploadPayload,
  VehicleProfile,
} from '@carering/drive-core';
import { getBackendWsUrl } from './backendUrl';

function toHttpBase(backendUrl?: string): string {
  const raw = backendUrl || getBackendWsUrl();
  return raw.replace(/^ws:\/\//i, 'http://').replace(/^wss:\/\//i, 'https://').replace(/\/$/, '');
}

export interface UserDriveSettings {
  userId: string;
  analyticsEnabled: boolean;
  consentAcceptedAt: string | null;
  vehicleProfile: VehicleProfile;
  scoreVisibleToCircle: boolean;
  registeredBluetoothIds: string[];
  timezone: string;
}

export interface CircleLeaderboardEntry {
  userId: string;
  fullName: string;
  avatarUrl: string | null;
  rank: number | null;
  score: number | null;
  prevScore: number | null;
  trend: number | null;
  distanceKm: number;
  tripCount: number;
  penalty: number;
  eventCounts: Record<DriveEventType, number> | null;
  scoreVisible: boolean;
}

export interface CircleDriveSummaryResponse {
  success: boolean;
  weekStart: string;
  prevWeekStart: string;
  minDistanceKm: number;
  scoreVersion: string;
  leaderboard: CircleLeaderboardEntry[];
}

export interface TripListItem {
  id: string;
  client_trip_id: string;
  user_id: string;
  circle_id: string | null;
  started_at: string;
  ended_at: string | null;
  distance_m: number;
  duration_s: number;
  max_speed: number;
  avg_speed: number;
  mode: TripMode;
  vehicle_profile: VehicleProfile;
  role: TripRole;
  role_confidence: number;
  status: TripStatus;
  score: number | null;
  start_address: string | null;
  end_address: string | null;
  event_count: number;
}

export interface DriveEventRecord {
  id: string;
  client_event_id: string;
  trip_id: string;
  type: DriveEventType;
  severity: EventSeverity;
  started_at: string;
  ended_at: string;
  peak_value: number;
  mean_value: number;
  speed_start: number;
  speed_end: number;
  lat: number | null;
  lng: number | null;
  road_speed_limit: number | null;
  limit_source: string;
  confidence: number;
  signals: Record<string, unknown>;
  status: EventStatus;
}

class DriveService {
  public async uploadTripChunk(payload: TripUploadPayload, backendUrl?: string): Promise<string | null> {
    const http = toHttpBase(backendUrl);
    const res = await fetch(`${http}/api/trips`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': payload.userId,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return data.tripId || null;
  }

  public async completeTrip(
    tripId: string,
    userId: string,
    endedAtMs: number,
    backendUrl?: string
  ): Promise<boolean> {
    const http = toHttpBase(backendUrl);
    const res = await fetch(`${http}/api/trips/${tripId}/complete`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-user-id': userId,
      },
      body: JSON.stringify({ endedAtMs }),
    });
    return res.ok;
  }

  public async fetchCircleDriveSummary(
    circleId: string,
    userId: string,
    weekStart?: string,
    backendUrl?: string
  ): Promise<CircleDriveSummaryResponse | null> {
    const http = toHttpBase(backendUrl);
    const q = weekStart ? `?week=${encodeURIComponent(weekStart)}` : '';
    try {
      const res = await fetch(`${http}/api/circles/${circleId}/drive-summary${q}`, {
        headers: { 'x-user-id': userId },
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  public async fetchTrips(
    userId: string,
    options?: { from?: string; to?: string; limit?: number; offset?: number; backendUrl?: string }
  ): Promise<TripListItem[]> {
    const http = toHttpBase(options?.backendUrl);
    const params = new URLSearchParams({ userId });
    if (options?.from) params.set('from', options.from);
    if (options?.to) params.set('to', options.to);
    if (options?.limit) params.set('limit', String(options.limit));
    if (options?.offset) params.set('offset', String(options.offset));
    try {
      const res = await fetch(`${http}/api/trips?${params.toString()}`, {
        headers: { 'x-user-id': userId },
      });
      if (!res.ok) return [];
      const data = await res.json();
      return Array.isArray(data.trips) ? data.trips : [];
    } catch {
      return [];
    }
  }

  public async fetchTripDetail(
    tripId: string,
    userId: string,
    backendUrl?: string
  ): Promise<{ trip: any; track: any[]; events: DriveEventRecord[] } | null> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/trips/${tripId}`, {
        headers: { 'x-user-id': userId },
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  public async updateTripRoleOrProfile(
    tripId: string,
    userId: string,
    patch: { role?: TripRole; vehicleProfile?: VehicleProfile; confirmDriver?: boolean },
    backendUrl?: string
  ): Promise<boolean> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/trips/${tripId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId,
        },
        body: JSON.stringify(patch),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async disputeDriveEvent(
    eventId: string,
    userId: string,
    reason?: string,
    backendUrl?: string
  ): Promise<boolean> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/drive-events/${eventId}`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId,
        },
        body: JSON.stringify({ status: 'disputed', reason }),
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async fetchDriveSettings(userId: string, backendUrl?: string): Promise<UserDriveSettings | null> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/users/me/drive-settings`, {
        headers: { 'x-user-id': userId },
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.settings || null;
    } catch {
      return null;
    }
  }

  public async updateDriveSettings(
    userId: string,
    patch: Partial<{
      analyticsEnabled: boolean;
      consentAccepted: boolean;
      vehicleProfile: VehicleProfile;
      scoreVisibleToCircle: boolean;
      registeredBluetoothIds: string[];
      timezone: string;
    }>,
    backendUrl?: string
  ): Promise<UserDriveSettings | null> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/users/me/drive-settings`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user-id': userId,
        },
        body: JSON.stringify(patch),
      });
      if (!res.ok) return null;
      const data = await res.json();
      return data.settings || null;
    } catch {
      return null;
    }
  }

  public async deleteTrip(tripId: string, userId: string, backendUrl?: string): Promise<boolean> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/trips/${tripId}`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId },
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  public async deleteAllTrips(userId: string, backendUrl?: string): Promise<boolean> {
    const http = toHttpBase(backendUrl);
    try {
      const res = await fetch(`${http}/api/trips`, {
        method: 'DELETE',
        headers: { 'x-user-id': userId },
      });
      return res.ok;
    } catch {
      return false;
    }
  }
}

export const driveService = new DriveService();

