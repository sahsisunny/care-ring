import React, { useState, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  Platform,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import {
  Button,
  Card,
  Icon,
  IconButton,
  SwitchRow,
  EmptyState,
  ErrorState,
  Banner,
  ConfirmDialog,
  PlaceCardSkeleton,
  IconName,
} from '../ui';
import { useTranslation } from '../i18n';
import { locationSearchService } from '../services/LocationSearchService';
import { MapView } from '../components/MapView';
import { MapStyleConfig, MAP_STYLES } from '../models/MapStyle';

export interface PlaceItem {
  id: string;
  name: string;
  category?: string;
  address?: string;
  latitude: number;
  longitude: number;
  radiusMeters?: number;
  notifyOnEnter?: boolean;
  notifyOnExit?: boolean;
}

export interface PlacesTabScreenProps {
  places: PlaceItem[];
  placesLoading?: boolean;
  placesError?: string | null;
  isOffline?: boolean;
  myPosition?: { latitude: number; longitude: number } | null;
  activeMapStyle?: MapStyleConfig;
  onRetryLoad?: () => void;
  onSavePlace: (place: {
    name: string;
    category: string;
    latitude: number;
    longitude: number;
    radiusMeters: number;
    notifyOnEnter: boolean;
    notifyOnExit: boolean;
  }) => Promise<void>;
  onUpdatePlace: (placeId: string, updates: Partial<PlaceItem>) => Promise<void>;
  onDeletePlace: (placeId: string) => Promise<void>;
}

const PRESET_CATEGORIES: Array<{ id: string; label: string; icon: IconName }> = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'school', label: 'School', icon: 'book' },
  { id: 'work', label: 'Work', icon: 'briefcase' },
  { id: 'other', label: 'Custom', icon: 'map-pin' },
];

const RADIUS_OPTIONS = [100, 200, 500, 1000, 2000];

export const PlacesTabScreen: React.FC<PlacesTabScreenProps> = React.memo(({
  places = [],
  placesLoading = false,
  placesError = null,
  isOffline = false,
  myPosition,
  activeMapStyle = MAP_STYLES.detailedOsm,
  onRetryLoad,
  onSavePlace,
  onUpdatePlace,
  onDeletePlace,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const headerTop =
    (Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28)
      : Math.max(insets.top, 44)) + Spacing.sm;

  // Guided 3-step creation state
  const [wizardOpen, setWizardOpen] = useState(false);
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);

  const [lat, setLat] = useState<number>(myPosition?.latitude ?? 37.7749);
  const [lng, setLng] = useState<number>(myPosition?.longitude ?? -122.4194);
  const [radius, setRadius] = useState<number>(200);
  const [placeName, setPlaceName] = useState('');
  const [category, setCategory] = useState('home');
  const [notifyArrive, setNotifyArrive] = useState(true);
  const [notifyLeave, setNotifyLeave] = useState(true);
  const [saving, setSaving] = useState(false);

  const [deletingPlace, setDeletingPlace] = useState<PlaceItem | null>(null);

  const openWizard = () => {
    setStep(1);
    setSearchQuery('');
    setSearchResults([]);
    setLat(myPosition?.latitude ?? 37.7749);
    setLng(myPosition?.longitude ?? -122.4194);
    setRadius(200);
    setPlaceName('');
    setCategory('home');
    setNotifyArrive(true);
    setNotifyLeave(true);
    setWizardOpen(true);
  };

  const handleSearch = async () => {
    if (!searchQuery.trim()) return;
    setSearching(true);
    try {
      const results = await locationSearchService.searchPlaces(searchQuery.trim());
      setSearchResults(Array.isArray(results) ? results.slice(0, 5) : []);
    } catch {
      setSearchResults([]);
    } finally {
      setSearching(false);
    }
  };

  const handleConfirmSave = async () => {
    const finalName = placeName.trim() || PRESET_CATEGORIES.find((c) => c.id === category)?.label || 'Saved Place';
    setSaving(true);
    try {
      await onSavePlace({
        name: finalName,
        category,
        latitude: lat,
        longitude: lng,
        radiusMeters: radius,
        notifyOnEnter: notifyArrive,
        notifyOnExit: notifyLeave,
      });
      setWizardOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const getCategoryIcon = (cat?: string): IconName => {
    const found = PRESET_CATEGORIES.find((c) => c.id === cat);
    return found?.icon || 'map-pin';
  };

  if (wizardOpen) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {/* Wizard Header */}
        <View
          style={[
            styles.header,
            {
              paddingTop: headerTop,
              backgroundColor: colors.card,
              borderBottomColor: colors.cardBorder,
            },
          ]}
        >
          <IconButton
            icon={step === 1 ? 'x' : 'arrow-left'}
            accessibilityLabel={step === 1 ? t('common.close') : t('common.back')}
            onPress={() => (step === 1 ? setWizardOpen(false) : setStep((s) => (s - 1) as 1 | 2))}
          />
          <View style={styles.headerText}>
            <Text maxFontSizeMultiplier={1.8} style={[styles.stepLabel, { color: colors.primary }]}>
              Step {step} of 3
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.headerTitle, { color: colors.textMain }]}>
              {step === 1
                ? t('places.step1Title')
                : step === 2
                ? t('places.step2Title')
                : t('places.step3Title')}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.wizardScroll}>
          {step === 1 ? (
            <View style={styles.stepSection}>
              <Text maxFontSizeMultiplier={2} style={[styles.stepSub, { color: colors.textMuted }]}>
                {t('places.step1Subtitle')}
              </Text>

              <View style={styles.searchRow}>
                <TextInput
                  value={searchQuery}
                  onChangeText={setSearchQuery}
                  placeholder="Search street, school, or address…"
                  placeholderTextColor={colors.textMuted}
                  onSubmitEditing={handleSearch}
                  style={[
                    styles.input,
                    {
                      flex: 1,
                      backgroundColor: colors.inputBg,
                      borderColor: colors.inputBorder,
                      color: colors.textMain,
                    },
                  ]}
                />
                <Button
                  title="Search"
                  loading={searching}
                  onPress={handleSearch}
                />
              </View>

              {myPosition ? (
                <Button
                  title="Use my current location"
                  icon="crosshair"
                  variant="secondary"
                  fullWidth
                  onPress={() => {
                    setLat(myPosition.latitude);
                    setLng(myPosition.longitude);
                  }}
                />
              ) : null}

              {searchResults.map((res, idx) => (
                <Card
                  key={`${res.lat || res.latitude}_${idx}`}
                  onPress={() => {
                    setLat(Number(res.lat ?? res.latitude));
                    setLng(Number(res.lon ?? res.lng ?? res.longitude));
                    if (!placeName && res.display_name) {
                      setPlaceName(String(res.display_name).split(',')[0]);
                    }
                    setStep(2);
                  }}
                >
                  <Text maxFontSizeMultiplier={2} style={[styles.resultTitle, { color: colors.textMain }]}>
                    {res.display_name || res.name || 'Selected location'}
                  </Text>
                </Card>
              ))}

              <View style={styles.mapPreviewWrap}>
                <MapView
                  members={[]}
                  currentUserId=""
                  myPosition={{ latitude: lat, longitude: lng, heading: 0 }}
                  mapStyle={activeMapStyle}
                  places={[{ id: 'preview', name: 'New Place', latitude: lat, longitude: lng, radiusMeters: radius }]}
                />
              </View>

              <Button
                title={t('common.next')}
                iconRight="arrow-right"
                size="lg"
                fullWidth
                onPress={() => setStep(2)}
              />
            </View>
          ) : step === 2 ? (
            <View style={styles.stepSection}>
              <Text maxFontSizeMultiplier={2} style={[styles.stepSub, { color: colors.textMuted }]}>
                {t('places.step2Subtitle')}
              </Text>

              <Card>
                <Text maxFontSizeMultiplier={2} style={[styles.radiusValue, { color: colors.primary }]}>
                  {t('places.radiusLabel', { meters: radius })}
                </Text>
                <View style={styles.radiusGrid}>
                  {RADIUS_OPTIONS.map((r) => {
                    const active = radius === r;
                    return (
                      <TouchableOpacity
                        key={r}
                        onPress={() => setRadius(r)}
                        accessibilityRole="button"
                        accessibilityLabel={`${r} meters`}
                        accessibilityState={{ selected: active }}
                        style={[
                          styles.radiusChip,
                          {
                            backgroundColor: active ? colors.primary : colors.surfaceSubtle,
                            borderColor: active ? colors.primary : colors.cardBorder,
                          },
                        ]}
                      >
                        <Text
                          maxFontSizeMultiplier={1.6}
                          style={{
                            color: active ? '#FFFFFF' : colors.textMain,
                            fontWeight: '700',
                          }}
                        >
                          {r >= 1000 ? `${r / 1000} km` : `${r} m`}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </Card>

              <View style={styles.mapPreviewWrap}>
                <MapView
                  members={[]}
                  currentUserId=""
                  myPosition={{ latitude: lat, longitude: lng, heading: 0 }}
                  mapStyle={activeMapStyle}
                  places={[{ id: 'preview', name: 'New Place', latitude: lat, longitude: lng, radiusMeters: radius }]}
                />
              </View>

              <Button
                title={t('common.next')}
                iconRight="arrow-right"
                size="lg"
                fullWidth
                onPress={() => setStep(3)}
              />
            </View>
          ) : (
            <View style={styles.stepSection}>
              <Text maxFontSizeMultiplier={2} style={[styles.stepSub, { color: colors.textMuted }]}>
                {t('places.step3Subtitle')}
              </Text>

              <View style={styles.categoryRow}>
                {PRESET_CATEGORIES.map((cat) => {
                  const active = category === cat.id;
                  return (
                    <TouchableOpacity
                      key={cat.id}
                      onPress={() => {
                        setCategory(cat.id);
                        if (!placeName && cat.id !== 'other') {
                          setPlaceName(cat.label);
                        }
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={cat.label}
                      accessibilityState={{ selected: active }}
                      style={[
                        styles.catChip,
                        {
                          backgroundColor: active ? colors.primaryLight : colors.card,
                          borderColor: active ? colors.primary : colors.cardBorder,
                        },
                      ]}
                    >
                      <Icon
                        name={cat.icon}
                        size={18}
                        color={active ? colors.primary : colors.textMuted}
                      />
                      <Text
                        maxFontSizeMultiplier={1.6}
                        style={{
                          color: active ? colors.primary : colors.textMain,
                          fontWeight: '700',
                        }}
                      >
                        {cat.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <Text maxFontSizeMultiplier={2} style={[styles.fieldLabel, { color: colors.textMain }]}>
                {t('places.placeNameLabel')}
              </Text>
              <TextInput
                value={placeName}
                onChangeText={setPlaceName}
                placeholder={t('places.placeNamePlaceholder')}
                placeholderTextColor={colors.textMuted}
                style={[
                  styles.input,
                  {
                    backgroundColor: colors.inputBg,
                    borderColor: colors.inputBorder,
                    color: colors.textMain,
                  },
                ]}
              />

              <Card>
                <SwitchRow
                  icon="log-in"
                  title={t('places.notifyArrive')}
                  value={notifyArrive}
                  onValueChange={setNotifyArrive}
                />
                <View style={[styles.divider, { backgroundColor: colors.divider }]} />
                <SwitchRow
                  icon="log-out"
                  title={t('places.notifyLeave')}
                  value={notifyLeave}
                  onValueChange={setNotifyLeave}
                />
              </Card>

              <Button
                title={t('places.savePlace')}
                icon="check"
                size="lg"
                fullWidth
                loading={saving}
                onPress={handleConfirmSave}
              />
            </View>
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View
        style={[
          styles.header,
          {
            paddingTop: headerTop,
            backgroundColor: colors.card,
            borderBottomColor: colors.cardBorder,
          },
        ]}
      >
        <View style={styles.headerText}>
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.headerTitle, { color: colors.textMain, fontSize: simpleMode ? 24 : 22 }]}
          >
            {t('places.title')}
          </Text>
          <Text maxFontSizeMultiplier={2} style={[styles.headerSub, { color: colors.textMuted }]}>
            {t('places.subtitle')}
          </Text>
        </View>
        <Button title={t('places.addPlace')} icon="plus" onPress={openWizard} />
      </View>

      <ScrollView contentContainerStyle={styles.listScroll}>
        {isOffline ? (
          <Banner message={t('common.offlineBanner')} tone="warning" />
        ) : null}

        {placesLoading ? (
          <PlaceCardSkeleton count={3} />
        ) : placesError ? (
          <ErrorState
            title={t('common.genericErrorTitle')}
            body={placesError}
            retryLabel={t('common.retry')}
            onRetry={onRetryLoad}
          />
        ) : places.length === 0 ? (
          <EmptyState
            icon="map-pin"
            title={t('places.emptyTitle')}
            body={t('places.emptyBody')}
            actionLabel={t('places.addPlace')}
            onAction={openWizard}
          />
        ) : (
          places.map((place) => {
            const alertsEnabled = place.notifyOnEnter !== false || place.notifyOnExit !== false;
            return (
              <Card key={place.id} style={styles.placeCard}>
                <View style={styles.placeTopRow}>
                  <View style={[styles.placeIcon, { backgroundColor: colors.primaryLight }]}>
                    <Icon name={getCategoryIcon(place.category)} size={20} color={colors.primary} />
                  </View>
                  <View style={styles.placeInfo}>
                    <Text
                      maxFontSizeMultiplier={2}
                      style={[styles.placeName, { color: colors.textMain, fontSize: simpleMode ? 18 : 16 }]}
                    >
                      {place.name}
                    </Text>
                    <Text maxFontSizeMultiplier={2} style={[styles.placeMeta, { color: colors.textMuted }]}>
                      {place.radiusMeters || 200}m • {alertsEnabled ? t('places.arrivalsOn') : t('places.arrivalsOff')}
                    </Text>
                  </View>
                  <IconButton
                    icon="trash-2"
                    color={colors.danger}
                    accessibilityLabel={`Delete ${place.name}`}
                    onPress={() => setDeletingPlace(place)}
                  />
                </View>

                <View style={[styles.divider, { backgroundColor: colors.divider }]} />

                <SwitchRow
                  title={t('places.notifyArrive')}
                  value={place.notifyOnEnter !== false}
                  onValueChange={(val) => onUpdatePlace(place.id, { notifyOnEnter: val })}
                />
                <SwitchRow
                  title={t('places.notifyLeave')}
                  value={place.notifyOnExit !== false}
                  onValueChange={(val) => onUpdatePlace(place.id, { notifyOnExit: val })}
                />
              </Card>
            );
          })
        )}
      </ScrollView>

      <ConfirmDialog
        visible={Boolean(deletingPlace)}
        title={t('places.deletePlaceTitle')}
        message={t('places.deletePlaceBody', { name: deletingPlace?.name || '' })}
        confirmLabel={t('common.delete')}
        cancelLabel={t('common.cancel')}
        destructive
        onCancel={() => setDeletingPlace(null)}
        onConfirm={async () => {
          if (deletingPlace) {
            await onDeletePlace(deletingPlace.id);
            setDeletingPlace(null);
          }
        }}
      />
    </View>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Spacing.md,
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontWeight: '800',
  },
  headerSub: {
    fontSize: 13,
  },
  stepLabel: {
    fontSize: 12,
    fontWeight: '700',
  },
  listScroll: {
    padding: Spacing.base,
    paddingBottom: 120,
    gap: Spacing.md,
  },
  placeCard: {
    gap: Spacing.xs,
  },
  placeTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
  },
  placeIcon: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeInfo: {
    flex: 1,
    gap: 2,
  },
  placeName: {
    fontWeight: '700',
  },
  placeMeta: {
    fontSize: 13,
  },
  divider: {
    height: 1,
    marginVertical: Spacing.xs,
  },
  wizardScroll: {
    padding: Spacing.base,
    paddingBottom: 120,
  },
  stepSection: {
    gap: Spacing.base,
  },
  stepSub: {
    fontSize: 14,
    lineHeight: 20,
  },
  searchRow: {
    flexDirection: 'row',
    gap: Spacing.sm,
    alignItems: 'center',
  },
  input: {
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: BorderRadius.input,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    fontSize: 15,
  },
  resultTitle: {
    fontSize: 14,
    fontWeight: '600',
  },
  mapPreviewWrap: {
    height: 220,
    borderRadius: BorderRadius.card,
    overflow: 'hidden',
  },
  radiusValue: {
    fontSize: 18,
    fontWeight: '800',
    marginBottom: Spacing.md,
  },
  radiusGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  radiusChip: {
    minHeight: MIN_TOUCH_TARGET,
    paddingHorizontal: Spacing.base,
    borderRadius: BorderRadius.pill,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  categoryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.sm,
  },
  catChip: {
    minHeight: MIN_TOUCH_TARGET,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.xs,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.pill,
    borderWidth: 1,
  },
  fieldLabel: {
    fontSize: 14,
    fontWeight: '700',
  },
});
