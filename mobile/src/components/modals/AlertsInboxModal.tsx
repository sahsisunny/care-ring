import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  ScrollView,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../../theme/ThemeContext';
import { AlertItemSkeleton } from '../common/Skeleton';
import { formatAlertDateTime } from '../../utils/dateUtils';
import { ModalSheetHeader } from '../common/UIPrimitives';
import { hapticService } from '../../services/HapticService';

export interface AlertItem {
  id: string;
  title: string;
  desc: string;
  time: string;
  timestamp?: string | number | Date;
  icon: string;
  color: string;
  action?: () => void;
  actionLabel?: string;
}

interface AlertsInboxModalProps {
  visible: boolean;
  onClose: () => void;
  circleName?: string;
  alerts?: AlertItem[];
  loading?: boolean;
  onViewReport?: () => void;
}

type AlertFilter = 'all' | 'safety' | 'places' | 'battery';

export const AlertsInboxModal: React.FC<AlertsInboxModalProps> = ({
  visible,
  onClose,
  circleName = 'Circle',
  alerts = [],
  loading = false,
}) => {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [filter, setFilter] = useState<AlertFilter>('all');

  const filteredAlerts = useMemo(() => {
    if (filter === 'all') return alerts;
    return alerts.filter((a) => {
      const text = `${a.title} ${a.desc} ${a.icon}`.toLowerCase();
      if (filter === 'battery') return text.includes('battery');
      if (filter === 'places') return text.includes('arrived') || text.includes('left') || text.includes('location') || text.includes('home');
      return text.includes('sos') || text.includes('speed') || text.includes('crash') || text.includes('brak') || text.includes('shield');
    });
  }, [alerts, filter]);

  const filterChips: Array<{ id: AlertFilter; label: string }> = [
    { id: 'all', label: `All (${alerts.length})` },
    { id: 'safety', label: 'Safety & SOS' },
    { id: 'places', label: 'Places' },
    { id: 'battery', label: 'Battery' },
  ];

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
        <View
          style={[
            styles.sheetContainer,
            {
              backgroundColor: colors.card,
              borderColor: colors.cardBorder,
              paddingBottom: Math.max(insets.bottom, 16),
            },
          ]}
        >
          <ModalSheetHeader
            title="Alerts & Activity"
            subtitle={`Notifications from ${circleName}`}
            onClose={onClose}
            leftIcon="notifications"
          />

          {/* Category Filter Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.filterRow}
            style={{ maxHeight: 44, marginBottom: 10 }}
          >
            {filterChips.map((chip) => {
              const active = filter === chip.id;
              return (
                <TouchableOpacity
                  key={chip.id}
                  activeOpacity={0.78}
                  onPress={() => {
                    hapticService.light();
                    setFilter(chip.id);
                  }}
                  style={[
                    styles.filterChip,
                    {
                      backgroundColor: active ? colors.primaryLight : colors.surfaceSubtle,
                      borderColor: active ? colors.primaryBorder : colors.cardBorder,
                    },
                  ]}
                >
                  <Text
                    style={[
                      styles.filterChipText,
                      { color: active ? colors.primary : colors.textSecondary },
                    ]}
                  >
                    {chip.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.content}>
            {loading ? (
              <AlertItemSkeleton count={4} />
            ) : filteredAlerts.length === 0 ? (
              <View style={styles.emptyWrap}>
                <View style={[styles.emptyIconBox, { backgroundColor: colors.surfaceSubtle }]}>
                  <Ionicons name="notifications-off-outline" size={32} color={colors.textMuted} />
                </View>
                <Text style={[styles.emptyTitle, { color: colors.textMain }]}>
                  {filter === 'all' ? 'All Caught Up' : 'No Matching Alerts'}
                </Text>
                <Text style={[styles.emptySub, { color: colors.textMuted }]}>
                  Place arrivals, low battery warnings, driving alerts, and SOS broadcasts will appear here.
                </Text>
              </View>
            ) : (
              filteredAlerts.map((alt) => (
                <View
                  key={alt.id}
                  style={[
                    styles.alertCard,
                    {
                      backgroundColor: colors.surfaceSubtle,
                      borderColor: colors.cardBorder,
                    },
                  ]}
                >
                  <View style={[styles.iconWrap, { backgroundColor: `${alt.color}1A` }]}>
                    <Ionicons name={alt.icon as any} size={20} color={alt.color} />
                  </View>
                  <View style={styles.infoWrap}>
                    <View style={styles.topRow}>
                      <Text style={[styles.alertTitle, { color: colors.textMain }]} numberOfLines={1}>
                        {alt.title}
                      </Text>
                      <Text style={[styles.timeText, { color: colors.textMuted }]}>
                        {formatAlertDateTime(alt.timestamp, alt.time)}
                      </Text>
                    </View>
                    <Text style={[styles.descText, { color: colors.textSecondary }]}>{alt.desc}</Text>
                    {alt.action && (
                      <TouchableOpacity
                        onPress={() => {
                          hapticService.light();
                          onClose();
                          alt.action?.();
                        }}
                        style={styles.actionBtn}
                      >
                        <Text style={[styles.actionBtnText, { color: colors.primary }]}>
                          {alt.actionLabel || 'View'}
                        </Text>
                        <Ionicons name="chevron-forward" size={14} color={colors.primary} />
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              ))
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheetContainer: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    paddingHorizontal: 18,
    paddingTop: 18,
    maxHeight: '85%',
    minHeight: 360,
  },
  filterRow: {
    gap: 8,
    paddingVertical: 2,
  },
  filterChip: {
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
    borderWidth: 1,
  },
  filterChipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  content: {
    paddingBottom: 20,
    gap: 10,
  },
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 44,
    paddingHorizontal: 24,
  },
  emptyIconBox: {
    width: 64,
    height: 64,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '800',
    marginBottom: 6,
  },
  emptySub: {
    fontSize: 13,
    textAlign: 'center',
    lineHeight: 19,
  },
  alertCard: {
    flexDirection: 'row',
    padding: 13,
    borderRadius: 18,
    borderWidth: 1,
    gap: 12,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoWrap: {
    flex: 1,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    marginBottom: 3,
  },
  alertTitle: {
    fontSize: 14,
    fontWeight: '700',
    flex: 1,
  },
  timeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  descText: {
    fontSize: 12.5,
    lineHeight: 17,
  },
  actionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 7,
    alignSelf: 'flex-start',
  },
  actionBtnText: {
    fontSize: 12.5,
    fontWeight: '700',
  },
});
