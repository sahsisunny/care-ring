import axios from 'axios';
import { GpsSample, SpeedLimitSegment, SpeedLimitSource } from '@carering/drive-core';
import { query } from '../db';

export interface SpeedLimitProvider {
  getSpeedLimitsForTrack(track: GpsSample[]): Promise<SpeedLimitSegment[]>;
}

const ROAD_CLASS_DEFAULTS_KPH: Record<string, Record<string, number>> = {
  GLOBAL: {
    motorway: 110,
    trunk: 90,
    primary: 70,
    secondary: 60,
    tertiary: 50,
    residential: 40,
    service: 25,
    unclassified: 50,
  },
  US: {
    motorway: 105, // ~65 mph
    trunk: 90,
    primary: 72, // ~45 mph
    secondary: 64, // ~40 mph
    tertiary: 56, // ~35 mph
    residential: 40, // ~25 mph
    service: 24,
    unclassified: 50,
  },
};

function quantizeSegmentId(lat: number, lng: number): string {
  // ~110m grid cell for fallback caching when Valhalla edge IDs are unavailable
  return `geo_${lat.toFixed(3)}_${lng.toFixed(3)}`;
}

/**
 * Pluggable SpeedLimitProvider:
 * 1) Valhalla / Stadia trace_attributes (when VALHALLA_URL or STADIA_API_KEY is set)
 * 2) Postgres speed_limit_cache
 * 3) Configurable road-class / heuristic fallback
 *
 * Privacy: only coordinates + timestamps are sent externally, never user identity.
 */
export class ValhallaOsmSpeedLimitProvider implements SpeedLimitProvider {
  private readonly valhallaUrl: string | null;
  private readonly region: string;

  constructor() {
    const stadiaKey = process.env.STADIA_API_KEY;
    this.valhallaUrl =
      process.env.VALHALLA_URL ||
      (stadiaKey ? `https://api.stadiamaps.com/valhalla/v1/trace_attributes?api_key=${stadiaKey}` : null);
    this.region = (process.env.DRIVE_REGION || 'GLOBAL').toUpperCase();
  }

  public async getSpeedLimitsForTrack(track: GpsSample[]): Promise<SpeedLimitSegment[]> {
    if (track.length === 0) return [];

    // Sample up to 120 points along track for map matching to keep payloads compact
    const step = Math.max(1, Math.floor(track.length / 120));
    const sampled: GpsSample[] = [];
    for (let i = 0; i < track.length; i += step) {
      sampled.push(track[i]);
    }
    if (sampled[sampled.length - 1] !== track[track.length - 1]) {
      sampled.push(track[track.length - 1]);
    }

    // 1. Try Valhalla trace_attributes if configured
    if (this.valhallaUrl) {
      try {
        const shape = sampled.map((p) => ({
          lat: p.lat,
          lon: p.lng,
          time: Math.round(p.timestampMs / 1000),
        }));
        const res = await axios.post(
          this.valhallaUrl,
          {
            shape,
            costing: 'auto',
            shape_match: 'map_snap',
            filters: {
              attributes: ['edge.speed_limit', 'edge.speed', 'edge.road_class', 'edge.id', 'matched.edge_index'],
              action: 'include',
            },
          },
          { timeout: 6000 }
        );

        const edges = res.data?.edges || [];
        const matched = res.data?.matched_points || [];
        if (Array.isArray(edges) && Array.isArray(matched) && matched.length > 0) {
          const segments: SpeedLimitSegment[] = [];
          const defaults = ROAD_CLASS_DEFAULTS_KPH[this.region] || ROAD_CLASS_DEFAULTS_KPH.GLOBAL;

          for (let i = 0; i < sampled.length; i++) {
            const mp = matched[i];
            const edge = mp && typeof mp.edge_index === 'number' ? edges[mp.edge_index] : null;
            let limitKph: number | null = null;
            let source: SpeedLimitSource = 'none';
            const segId = edge?.id ? `valhalla_${edge.id}` : quantizeSegmentId(sampled[i].lat, sampled[i].lng);

            if (edge?.speed_limit && Number.isFinite(Number(edge.speed_limit))) {
              limitKph = Math.round(Number(edge.speed_limit));
              source = 'posted';
            } else if (edge?.road_class && defaults[edge.road_class]) {
              limitKph = defaults[edge.road_class];
              source = 'inferred';
            } else if (edge?.speed && Number.isFinite(Number(edge.speed))) {
              limitKph = Math.round(Number(edge.speed));
              source = 'inferred';
            }

            if (limitKph !== null) {
              this.upsertCache(segId, limitKph, source).catch(() => {});
            }

            segments.push({
              timestampMs: sampled[i].timestampMs,
              limitKph,
              source,
              segmentId: segId,
            });
          }
          return segments;
        }
      } catch (err: any) {
        console.warn('[SpeedLimitProvider] Valhalla lookup failed, falling back to cache:', err?.message || err);
      }
    }

    // 2. Fallback: check speed_limit_cache for quantized segments
    const segIds = Array.from(new Set(sampled.map((p) => quantizeSegmentId(p.lat, p.lng))));
    const cachedMap = new Map<string, { limitKph: number | null; source: SpeedLimitSource }>();
    try {
      const rows = await query<{ segment_id: string; limit_kph: number | null; source: string }>(
        `SELECT segment_id, limit_kph, source FROM speed_limit_cache WHERE segment_id = ANY($1::text[])`,
        [segIds]
      );
      for (const r of rows) {
        const src: SpeedLimitSource =
          r.source === 'posted' || r.source === 'inferred' ? r.source : 'none';
        cachedMap.set(r.segment_id, { limitKph: r.limit_kph, source: src });
      }
    } catch {
      // Cache table might not be available in unit test mode
    }

    return sampled.map((p) => {
      const segId = quantizeSegmentId(p.lat, p.lng);
      const cached = cachedMap.get(segId);
      if (cached) {
        return {
          timestampMs: p.timestampMs,
          limitKph: cached.limitKph,
          source: cached.source,
          segmentId: segId,
        };
      }
      // No reliable limit -> 'none' (detector will only flag > 120 km/h with low confidence)
      return {
        timestampMs: p.timestampMs,
        limitKph: null,
        source: 'none',
        segmentId: segId,
      };
    });
  }

  private async upsertCache(segmentId: string, limitKph: number, source: SpeedLimitSource): Promise<void> {
    await query(
      `
      INSERT INTO speed_limit_cache (segment_id, limit_kph, source, fetched_at)
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT (segment_id) DO UPDATE SET
        limit_kph = EXCLUDED.limit_kph,
        source = EXCLUDED.source,
        fetched_at = NOW()
      `,
      [segmentId, limitKph, source]
    );
  }
}

export const speedLimitProvider: SpeedLimitProvider = new ValhallaOsmSpeedLimitProvider();

