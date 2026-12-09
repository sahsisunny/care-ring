import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  FlatList,
  TouchableOpacity,
  ScrollView,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import {
  Icon,
  IconButton,
  Card,
  SegmentedControl,
  EmptyState,
  ErrorState,
  MemberCardSkeleton,
  Button,
} from '../ui';
import { useTranslation } from '../i18n';
import { MemberData } from '../models/Member';
import { authService } from '../services/AuthService';
import { formatLocalTime } from '../utils/dateUtils';
import { formatDistance } from '../utils/geoMath';

interface TimelineItem {
  id: string;
  type: 'stop' | 'trip';
  title: string;
  subtitle: string;
  startTime: string;
  endTime?: string;
  durationMinutes?: number;
  distanceMeters?: number;
  latitude?: number;
  longitude?: number;
  route?: Array<{ latitude: number; longitude: number }>;
  raw?: any;
}

interface TimelineScreenProps {
  visible: boolean;
  member: MemberData | null;
  circleId?: string;
  backendUrl?: string;
  initialFilter?: 'all' | 'places' | 'drives';
  onClose: () => void;
  onSelectLocation?: (lat: number, lng: number, label: string) => void;
  onReplayTrip?: (trip: any) => void;
}

export const TimelineScreen: React.FC<TimelineScreenProps> = ({
  visible,
  member,
  circleId,
  backendUrl,
  initialFilter = 'all',
  onClose,
  onSelectLocation,
  onReplayTrip,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();

  const [selectedDayOffset, setSelectedDayOffset] = useState(0);
  const [filter, setFilter] = useState<'all' | 'places' | 'drives'>(initialFilter);
  const [items, setItems] = useState<TimelineItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setFilter(initialFilter);
  }, [initialFilter]);

  const days = useMemo(() => {
    const list: Array<{ offset: number; label: string; dateStr: string }> = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const label =
        i === 0
          ? 'Today'
          : i === 1
          ? 'Yesterday'
          : d.toLocaleDateString([], { weekday: 'short', day: 'numeric' });
      list.push({
        offset: i,
        label,
        dateStr: d.toISOString().split('T')[0],
      });
    }
    return list;
  }, []);

  const loadTimeline = useCallback(async () => {
    if (!visible || !member || !circleId || !backendUrl) return;
    setLoading(true);
    setError(null);
    try {
      const httpUrl = backendUrl.replace(/^ws(s?):\/\//i, 'http$1://');
      const session = authService.getSession();
      const targetDate = days[selectedDayOffset]?.dateStr;
      const res = await fetch(
        `${httpUrl}/api/circles/${circleId}/members/${member.id}/timeline?date=${targetDate}`,
        {
          headers: session ? { 'x-user-id': session.userId } : {},
        }
      );
      if (!res.ok) throw new Error('Failed to load history');
      const data = await res.json();
      const events: TimelineItem[] = [];

      const rawTrips = Array.isArray(data?.trips) ? data.trips : [];
      const rawStops = Array.isArray(data?.stops) ? data.stops : [];

      for (const s of rawStops) {
        events.push({
          id: `stop_${s.id || s.arrivedAt}`,
          type: 'stop',
          title: s.placeName || s.address || 'Stopped',
          subtitle: s.durationMinutes ? `${Math.round(s.durationMinutes)} min stop` : 'Stop',
          startTime: s.arrivedAt || s.createdAt,
          endTime: s.leftAt,
          latitude: s.latitude,
          longitude: s.longitude,
          raw: s,
        });
      }

      for (const tr of rawTrips) {
        const dist = typeof tr.distanceMeters === 'number' ? formatDistance(tr.distanceMeters) : '';
        events.push({
          id: `trip_${tr.id || tr.startTime}`,
          type: 'trip',
          title: tr.endAddress || 'Drive',
          subtitle: [dist, tr.durationMinutes ? `${Math.round(tr.durationMinutes)} min` : '']
            .filter(Boolean)
            .join(' • '),
          startTime: tr.startTime || tr.createdAt,
          endTime: tr.endTime,
          distanceMeters: tr.distanceMeters,
          latitude: tr.endLatitude ?? tr.startLatitude,
          longitude: tr.endLongitude ?? tr.startLongitude,
          route: tr.route,
          raw: tr,
        });
      }

      events.sort(
        (a, b) => new Date(b.startTime).getTime() - new Date(a.startTime).getTime()
      );
      setItems(events);
    } catch {
      setError(t('common.genericErrorBody'));
    } finally {
      setLoading(false);
    }
  }, [visible, member, circleId, backendUrl, selectedDayOffset, days, t]);

  useEffect(() => {
    loadTimeline();
  }, [loadTimeline]);

  const filteredItems = useMemo(() => {
    if (filter === 'places') return items.filter((i) => i.type === 'stop');
    if (filter === 'drives') return items.filter((i) => i.type === 'trip');
    return items;
  }, [items, filter]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <View
        style={[
          styles.container,
          {
            backgroundColor: colors.background,
            paddingTop: Math.max(insets.top, StatusBar.currentHeight || 24),
            paddingBottom: Math.max(insets.bottom, Spacing.base),
          },
        ]}
      >
        {/* Header */}
        <View style={[styles.header, { borderBottomColor: colors.cardBorder }]}>
          <IconButton
            icon="arrow-left"
            accessibilityLabel={t('common.back')}
            onPress={onClose}
          />
          <View style={styles.headerText}>
            <Text
              maxFontSizeMultiplier={2}
              style={[styles.title, { color: colors.textMain, fontSize: simpleMode ? 22 : 19 }]}
            >
              {member?.fullName ? `${member.fullName} — ${t('timeline.title')}` : t('timeline.title')}
            </Text>
          </View>
        </View>

        {/* Day Scrubber */}
        <View style={styles.scrubberWrap}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.scrubberContent}
          >
            {days.map((day) => {
              const active = day.offset === selectedDayOffset;
              return (
                <TouchableOpacity
                  key={day.offset}
                  onPress={() => setSelectedDayOffset(day.offset)}
                  accessibilityRole="tab"
                  accessibilityLabel={day.label}
                  accessibilityState={{ selected: active }}
                  style={[
                    styles.dayPill,
                    {
                      backgroundColor: active ? colors.primary : colors.card,
                      borderColor: active ? colors.primary : colors.cardBorder,
                    },
                  ]}
                >
                  <Text
                    maxFontSizeMultiplier={1.6}
                    style={{
                      color: active ? '#FFFFFF' : colors.textMain,
                      fontWeight: '700',
                      fontSize: simpleMode ? 15 : 13,
                    }}
                  >
                    {day.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Filter */}
        <View style={styles.filterWrap}>
          <SegmentedControl
            value={filter}
            onChange={setFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'places', label: 'Stops' },
              { value: 'drives', label: 'Trips' },
            ]}
          />
        </View>

        {/* Content */}
        {loading ? (
          <View style={styles.padded}>
            <MemberCardSkeleton count={4} />
          </View>
        ) : error ? (
          <ErrorState
            title={t('common.genericErrorTitle')}
            body={error}
            retryLabel={t('common.retry')}
            onRetry={loadTimeline}
          />
        ) : (
          <FlatList
            data={filteredItems}
            keyExtractor={(item) => item.id}
            contentContainerStyle={styles.listContent}
            ListEmptyComponent={
              <EmptyState
                icon="clock"
                title={t('timeline.emptyTitle')}
                body={t('timeline.emptyBody')}
              />
            }
            renderItem={({ item }) => (
              <Card
                style={styles.timelineCard}
                onPress={
                  item.latitude && item.longitude && onSelectLocation
                    ? () => {
                        onSelectLocation(item.latitude!, item.longitude!, item.title);
                        onClose();
                      }
                    : undefined
                }
              >
                <View style={styles.itemRow}>
                  <View
                    style={[
                      styles.dotIcon,
                      {
                        backgroundColor:
                          item.type === 'trip' ? colors.primaryLight : colors.successSoft,
                      },
                    ]}
                  >
                    <Icon
                      name={item.type === 'trip' ? 'navigation' : 'map-pin'}
                      size={18}
                      color={item.type === 'trip' ? colors.primary : colors.success}
                    />
                  </View>

                  <View style={styles.itemBody}>
                    <Text
                      maxFontSizeMultiplier={2}
                      style={[styles.itemTitle, { color: colors.textMain }]}
                    >
                      {item.title}
                    </Text>
                    <Text
                      maxFontSizeMultiplier={2}
                      style={[styles.itemSub, { color: colors.textMuted }]}
                    >
                      {formatLocalTime(new Date(item.startTime))}
                      {item.subtitle ? ` • ${item.subtitle}` : ''}
                    </Text>
                  </View>

                  {item.type === 'trip' && onReplayTrip ? (
                    <Button
                      title={t('timeline.replay')}
                      icon="play"
                      variant="secondary"
                      onPress={() => {
                        onReplayTrip(item.raw);
                        onClose();
                      }}
                    />
                  ) : null}
                </View>
              </Card>
            )}
          />
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.base,
    paddingVertical: Spacing.md,
    borderBottomWidth: 1,
  },
  headerText: {
    flex: 1,
  },
  title: {
    fontWeight: '800',
  },
  scrubberWrap: {
    paddingVertical: Spacing.md,
  },
  scrubberContent: {
    paddingHorizontal: Spacing.base,
    gap: Spacing.sm,
  },
  dayPill: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.base,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  filterWrap: {
    paddingHorizontal: Spacing.base,
    marginBottom: Spacing.md,
  },
  padded: {
    paddingHorizontal: Spacing.base,
  },
  listContent: {
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.xxl,
    gap: Spacing.md,
  },
  timelineCard: {
    padding: Spacing.base,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  dotIcon: {
    width: 40,
    height: 40,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  itemBody: {
    flex: 1,
    gap: 2,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '700',
  },
  itemSub: {
    fontSize: 13,
  },
});
