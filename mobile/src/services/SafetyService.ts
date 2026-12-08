/**
 * SafetyService: Client-side Safety Network & Event Dispatcher
 * Dispatches confirmed on-device safety events to the backend REST API
 * and coordinates safety settings and push notifications.
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import { SafetyConfig, SafetyEvent } from '../safety';
import { getBackendWsUrl } from './backendUrl';

const PENDING_SAFETY_EVENTS_KEY = '@carering_pending_safety_events';
const MAX_PENDING_SAFETY_EVENTS = 25;

class SafetyService {
  private static instance: SafetyService;
  private isFlushing = false;

  public static getInstance(): SafetyService {
    if (!SafetyService.instance) {
      SafetyService.instance = new SafetyService();
    }
    return SafetyService.instance;
  }

  /**
   * Transmits a confirmed safety event to the backend server,
   * queueing locally if offline for automatic retry.
   */
  public async syncSafetyEvent(
    event: SafetyEvent,
    backendUrlOverride?: string
  ): Promise<boolean> {
    try {
      // Check privacy consent
      const isEnabled = await this.isSafetyDetectionEnabled();
      if (!isEnabled) return false;

      const wsUrl = backendUrlOverride || getBackendWsUrl();
      const httpBase = wsUrl.replace(/^ws:\/\//i, 'http://').replace(/^wss:\/\//i, 'https://');

      const response = await fetch(`${httpBase}/api/safety/events`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(event),
      });

      if (response.ok) {
        this.flushPendingEvents(backendUrlOverride).catch(() => {});
        return true;
      }

      if (response.status >= 500) {
        await this.enqueuePendingEvent(event);
      }
      return false;
    } catch (err) {
      console.warn('[SafetyService] Failed to sync safety event to server, queueing for retry:', err);
      await this.enqueuePendingEvent(event);
      return false;
    }
  }

  public async flushPendingEvents(backendUrlOverride?: string): Promise<number> {
    if (this.isFlushing) return 0;
    this.isFlushing = true;
    let flushedCount = 0;

    try {
      const raw = await AsyncStorage.getItem(PENDING_SAFETY_EVENTS_KEY);
      if (!raw) return 0;

      const queue: SafetyEvent[] = JSON.parse(raw);
      if (!Array.isArray(queue) || queue.length === 0) return 0;

      const wsUrl = backendUrlOverride || getBackendWsUrl();
      const httpBase = wsUrl.replace(/^ws:\/\//i, 'http://').replace(/^wss:\/\//i, 'https://');

      const remaining: SafetyEvent[] = [];
      for (let i = 0; i < queue.length; i++) {
        const evt = queue[i];
        try {
          const res = await fetch(`${httpBase}/api/safety/events`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(evt),
          });
          if (res.ok) {
            flushedCount++;
          } else if (res.status >= 500) {
            remaining.push(...queue.slice(i));
            break;
          }
        } catch {
          remaining.push(...queue.slice(i));
          break;
        }
      }

      if (remaining.length === 0) {
        await AsyncStorage.removeItem(PENDING_SAFETY_EVENTS_KEY);
      } else {
        await AsyncStorage.setItem(PENDING_SAFETY_EVENTS_KEY, JSON.stringify(remaining));
      }
    } catch (_) {
    } finally {
      this.isFlushing = false;
    }

    return flushedCount;
  }

  private async enqueuePendingEvent(event: SafetyEvent): Promise<void> {
    try {
      const raw = await AsyncStorage.getItem(PENDING_SAFETY_EVENTS_KEY);
      const queue: SafetyEvent[] = raw ? JSON.parse(raw) : [];
      const next = Array.isArray(queue) ? queue.filter((e) => e.id !== event.id) : [];
      next.push(event);
      if (next.length > MAX_PENDING_SAFETY_EVENTS) {
        next.splice(0, next.length - MAX_PENDING_SAFETY_EVENTS);
      }
      await AsyncStorage.setItem(PENDING_SAFETY_EVENTS_KEY, JSON.stringify(next));
    } catch (_) {}
  }

  public async isSafetyDetectionEnabled(): Promise<boolean> {
    try {
      const val = await AsyncStorage.getItem(SafetyConfig.STORAGE_KEY_SAFETY_ENABLED);
      return val !== 'false'; // Default enabled
    } catch {
      return true;
    }
  }

  public async setSafetyDetectionEnabled(enabled: boolean): Promise<void> {
    try {
      await AsyncStorage.setItem(
        SafetyConfig.STORAGE_KEY_SAFETY_ENABLED,
        enabled ? 'true' : 'false'
      );
    } catch (_) {}
  }

  public async areSafetyNotificationsEnabled(): Promise<boolean> {
    try {
      const val = await AsyncStorage.getItem(SafetyConfig.STORAGE_KEY_NOTIFICATIONS_ENABLED);
      return val !== 'false';
    } catch {
      return true;
    }
  }

  public async setSafetyNotificationsEnabled(enabled: boolean): Promise<void> {
    try {
      await AsyncStorage.setItem(
        SafetyConfig.STORAGE_KEY_NOTIFICATIONS_ENABLED,
        enabled ? 'true' : 'false'
      );
    } catch (_) {}
  }

  public async isCrashDetectionEnabled(): Promise<boolean> {
    try {
      const val = await AsyncStorage.getItem(SafetyConfig.STORAGE_KEY_CRASH_ENABLED);
      return val !== 'false'; // Default enabled
    } catch {
      return true;
    }
  }

  public async setCrashDetectionEnabled(enabled: boolean): Promise<void> {
    try {
      await AsyncStorage.setItem(
        SafetyConfig.STORAGE_KEY_CRASH_ENABLED,
        enabled ? 'true' : 'false'
      );
    } catch (_) {}
  }
}

export const safetyService = SafetyService.getInstance();
