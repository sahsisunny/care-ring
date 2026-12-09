-- ==============================================================================
-- CARERING: POSTGRESQL + POSTGIS SCHEMA DEFINITION
-- ==============================================================================

-- 1. Enable Required Extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";
CREATE EXTENSION IF NOT EXISTS "postgis";

-- 2. Users Table
CREATE TABLE IF NOT EXISTS users (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    email VARCHAR(255) UNIQUE,
    google_id VARCHAR(255) UNIQUE,
    apple_id VARCHAR(255) UNIQUE,
    phone VARCHAR(50) UNIQUE,
    password_hash TEXT,
    full_name VARCHAR(100) NOT NULL,
    avatar_url TEXT,
    battery_level INT CHECK (battery_level >= 0 AND battery_level <= 100),
    is_charging BOOLEAN DEFAULT FALSE,
    fcm_token TEXT,
    last_latitude DOUBLE PRECISION,
    last_longitude DOUBLE PRECISION,
    last_address TEXT,
    last_speed NUMERIC(6, 2) DEFAULT 0.0,
    last_heading NUMERIC(5, 2) DEFAULT 0.0,
    last_location_time TIMESTAMPTZ DEFAULT NOW(),
    stationary_since TIMESTAMPTZ DEFAULT NOW(),
    is_stationary BOOLEAN DEFAULT TRUE,
    last_activity VARCHAR(50),
    activity_confidence NUMERIC(3, 2),
    activity_started_at TIMESTAMPTZ,
    last_online_at TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 3. Circles (Family / Groups)
CREATE TABLE IF NOT EXISTS circles (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    name VARCHAR(100) NOT NULL,
    invite_code VARCHAR(16) UNIQUE NOT NULL,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    circle_type VARCHAR(50) DEFAULT 'family',
    badge_emoji VARCHAR(10) DEFAULT '👨‍👩‍👧‍👦',
    image_url TEXT,
    distance_unit VARCHAR(10) DEFAULT 'km',
    invite_policy VARCHAR(20) DEFAULT 'all' CHECK (invite_policy IN ('all', 'admins_only')),
    initials VARCHAR(10),
    color VARCHAR(30) DEFAULT '#4F46E5',
    bubbles_allowed BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 4. Circle Members (Many-to-Many with Role)
CREATE TABLE IF NOT EXISTS circle_members (
    circle_id UUID REFERENCES circles(id) ON DELETE CASCADE,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    role VARCHAR(20) DEFAULT 'member' CHECK (role IN ('owner', 'admin', 'member')),
    joined_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (circle_id, user_id)
);

-- 5. Places (Geofence Circular Zones)
CREATE TABLE IF NOT EXISTS places (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    circle_id UUID REFERENCES circles(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) DEFAULT 'other', -- 'home', 'school', 'work', 'gym'
    -- Using WGS84 Point (SRID 4326): Longitude first, Latitude second
    location GEOMETRY(Point, 4326) NOT NULL,
    radius_meters NUMERIC(10, 2) NOT NULL DEFAULT 200.0,
    notify_on_enter BOOLEAN DEFAULT TRUE,
    notify_on_exit BOOLEAN DEFAULT TRUE,
    created_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 6. User Geofence Transition States
-- Keeps track of whether a user is currently inside or outside each geofence
CREATE TABLE IF NOT EXISTS user_geofence_states (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    place_id UUID REFERENCES places(id) ON DELETE CASCADE,
    is_inside BOOLEAN NOT NULL DEFAULT FALSE,
    last_transition_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, place_id)
);

-- 7. Geofence Event Audit Log
CREATE TABLE IF NOT EXISTS geofence_events (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    place_id UUID REFERENCES places(id) ON DELETE CASCADE,
    event_type VARCHAR(10) NOT NULL CHECK (event_type IN ('ENTER', 'EXIT')),
    location GEOMETRY(Point, 4326) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 8. Location History (Time-series Spatiotemporal Trajectory)
CREATE TABLE IF NOT EXISTS location_history (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE SET NULL,
    location GEOMETRY(Point, 4326) NOT NULL,
    speed NUMERIC(6, 2) DEFAULT 0.0,       -- in km/h
    heading NUMERIC(5, 2) DEFAULT 0.0,     -- 0 - 360 degrees
    altitude NUMERIC(7, 2),                -- meters
    accuracy NUMERIC(6, 2),               -- meters (GPS horizontal accuracy)
    battery_level INT,                     -- 0 - 100%
    is_charging BOOLEAN DEFAULT FALSE,
    resolved_address TEXT,                 -- Cached reverse-geocoded address
    stationary_duration_sec INT DEFAULT 0, -- How long stationary at this spot
    activity VARCHAR(50),                  -- Activity detected (walking, driving, etc.)
    activity_confidence NUMERIC(3, 2),     -- Confidence score (0.0 to 1.0)
    recorded_at TIMESTAMPTZ NOT NULL,      -- Device GPS timestamp
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- ==============================================================================
-- PERFORMANCE & SPATIAL INDEXES
-- ==============================================================================

-- Spatial GiST Index on Places geofence location
CREATE INDEX IF NOT EXISTS idx_places_location_gist 
ON places USING GIST (location);

-- Spatial GiST Index on Location History
CREATE INDEX IF NOT EXISTS idx_location_history_location_gist 
ON location_history USING GIST (location);

-- Composite B-Tree Index for user time-series querying (telemetry replay)
CREATE INDEX IF NOT EXISTS idx_location_history_user_time 
ON location_history (user_id, recorded_at DESC);

-- Index for circle member lookups
CREATE INDEX IF NOT EXISTS idx_circle_members_user 
ON circle_members (user_id);

-- Index for geofence event querying
CREATE INDEX IF NOT EXISTS idx_geofence_events_user_place 
ON geofence_events (user_id, place_id, created_at DESC);

-- ==============================================================================
-- HELPER SPATIAL PROCEDURES & FUNCTIONS
-- ==============================================================================

-- Function to check if a user coordinate is within a place geofence (in meters)
CREATE OR REPLACE FUNCTION is_within_place(
    p_user_lon DOUBLE PRECISION,
    p_user_lat DOUBLE PRECISION,
    p_place_location GEOMETRY,
    p_radius_meters DOUBLE PRECISION
) RETURNS BOOLEAN AS $$
BEGIN
    -- ST_DWithin on geography calculates real geodesic distance on Earth in meters
    RETURN ST_DWithin(
        ST_SetSRID(ST_MakePoint(p_user_lon, p_user_lat), 4326)::geography,
        p_place_location::geography,
        p_radius_meters
    );
END;
$$ LANGUAGE plpgsql IMMUTABLE;

-- 9. Circle Messages (Family Group Chat)
CREATE TABLE IF NOT EXISTS circle_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    circle_id UUID NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    message_type VARCHAR(20) DEFAULT 'text',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_circle_messages_circle_time 
ON circle_messages (circle_id, created_at ASC);

-- 10. Direct Messages (Personal 1-on-1 P2P Chat between Circle Members)
CREATE TABLE IF NOT EXISTS direct_messages (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    circle_id UUID NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
    sender_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    recipient_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content TEXT NOT NULL,
    message_type VARCHAR(20) DEFAULT 'text',
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_direct_messages_pair 
ON direct_messages (circle_id, sender_id, recipient_id, created_at ASC);

-- 11. Smart Trackers (Pets, Keys, Luggage, Wallets)
CREATE TABLE IF NOT EXISTS trackers (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    circle_id UUID NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
    name VARCHAR(100) NOT NULL,
    category VARCHAR(50) NOT NULL CHECK (category IN ('pet', 'key', 'luggage', 'wallet')),
    battery_level INT DEFAULT 100 CHECK (battery_level >= 0 AND battery_level <= 100),
    last_location_address TEXT,
    last_latitude DOUBLE PRECISION,
    last_longitude DOUBLE PRECISION,
    last_seen TIMESTAMPTZ DEFAULT NOW(),
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trackers_circle ON trackers (circle_id, created_at ASC);

-- 12. Privacy Bubbles (Temporary Blurred Location Zones)
CREATE TABLE IF NOT EXISTS member_bubbles (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
    radius_meters INT DEFAULT 2000,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

-- 13. Smart Activity Detection Events (Confirmed session state transitions)
CREATE TABLE IF NOT EXISTS activity_events (
    id BIGSERIAL PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE SET NULL,
    activity VARCHAR(50) NOT NULL,
    confidence NUMERIC(3, 2) NOT NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    average_speed NUMERIC(6, 2),
    max_speed NUMERIC(6, 2),
    source_signals TEXT[],
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_activity_events_user_time ON activity_events (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_activity_events_circle ON activity_events (circle_id, started_at DESC);

-- 14. Driving Safety Events (Confirmed safety detections)
CREATE TABLE IF NOT EXISTS safety_events (
    id VARCHAR(100) PRIMARY KEY,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE SET NULL,
    event_type VARCHAR(50) NOT NULL,
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('LOW', 'MEDIUM', 'HIGH', 'CRITICAL')),
    confidence NUMERIC(3, 2) NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    speed NUMERIC(6, 2),
    speed_before NUMERIC(6, 2),
    speed_after NUMERIC(6, 2),
    acceleration NUMERIC(6, 2),
    heading NUMERIC(5, 2),
    heading_change NUMERIC(5, 2),
    speed_limit NUMERIC(6, 2),
    excess_speed NUMERIC(6, 2),
    duration NUMERIC(6, 2),
    evidence TEXT[],
    source_signals TEXT[],
    address TEXT,
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_safety_events_user_time ON safety_events (user_id, timestamp DESC);
CREATE INDEX IF NOT EXISTS idx_safety_events_circle ON safety_events (circle_id, timestamp DESC);

-- 15. Reverse Geocoding Cache (Spatial Quantized Lookup)
CREATE TABLE IF NOT EXISTS geocode_cache (
    lat_round NUMERIC(7, 4) NOT NULL,
    lng_round NUMERIC(7, 4) NOT NULL,
    title TEXT NOT NULL,
    address TEXT NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (lat_round, lng_round)
);

-- 16. User Personal Nicknames (Private member nicknames synced across devices)
CREATE TABLE IF NOT EXISTS user_nicknames (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE CASCADE,
    target_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    nickname VARCHAR(100) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, circle_id, target_user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_nicknames_lookup ON user_nicknames(user_id, circle_id);

-- 17. User Favorite Members (Pinned / Starred circle members)
CREATE TABLE IF NOT EXISTS user_favorite_members (
    user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE CASCADE,
    favorite_user_id UUID REFERENCES users(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, circle_id, favorite_user_id)
);

CREATE INDEX IF NOT EXISTS idx_user_fav_members ON user_favorite_members(user_id, circle_id);

-- 18. User Preferences (Theme, Units, Safety Detection, Notifications)
CREATE TABLE IF NOT EXISTS user_preferences (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    theme VARCHAR(20) DEFAULT 'dark',
    distance_unit VARCHAR(10) DEFAULT 'metric',
    safety_detection_enabled BOOLEAN DEFAULT TRUE,
    safety_notifications_enabled BOOLEAN DEFAULT TRUE,
    speed_limit_override NUMERIC(6, 2),
    background_tracking_enabled BOOLEAN DEFAULT TRUE,
    notification_preferences JSONB DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 19. In-App Notifications & Audit Trail
CREATE TABLE IF NOT EXISTS notifications (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE CASCADE,
    actor_id UUID REFERENCES users(id) ON DELETE SET NULL,
    type VARCHAR(50) NOT NULL,
    title TEXT NOT NULL,
    body TEXT NOT NULL,
    data JSONB DEFAULT '{}'::jsonb,
    is_read BOOLEAN DEFAULT FALSE,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_notifications_user ON notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_circle ON notifications(circle_id, created_at DESC);

-- 20. Web Push Subscriptions (W3C Push API / RFC 8291 / RFC 8292 standard VAPID)
CREATE TABLE IF NOT EXISTS web_push_subscriptions (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    endpoint TEXT NOT NULL UNIQUE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL,
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_web_push_user ON web_push_subscriptions(user_id);

-- 21. Emergency SOS Alerts (Incident Log & Audit Records)
CREATE TABLE IF NOT EXISTS sos_alerts (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    circle_id UUID NOT NULL REFERENCES circles(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    user_name VARCHAR(100),
    user_phone VARCHAR(50),
    status VARCHAR(20) NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'resolved', 'cancelled')),
    latitude DOUBLE PRECISION NOT NULL,
    longitude DOUBLE PRECISION NOT NULL,
    location GEOMETRY(Point, 4326),
    place_name TEXT,
    address TEXT,
    battery_level INT,
    is_charging BOOLEAN,
    speed NUMERIC(6, 2),
    heading NUMERIC(5, 2),
    altitude NUMERIC(7, 2),
    accuracy NUMERIC(6, 2),
    triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ,
    resolved_by UUID REFERENCES users(id) ON DELETE SET NULL,
    metadata JSONB DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_sos_alerts_circle ON sos_alerts (circle_id, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_sos_alerts_user ON sos_alerts (user_id, triggered_at DESC);
CREATE INDEX IF NOT EXISTS idx_sos_alerts_status ON sos_alerts (circle_id, status);
CREATE INDEX IF NOT EXISTS idx_sos_alerts_location_gist ON sos_alerts USING GIST (location);



-- Driving Telematics & Scoring System

-- 22. Driving Trips
CREATE TABLE IF NOT EXISTS trips (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_trip_id TEXT UNIQUE NOT NULL,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    circle_id UUID REFERENCES circles(id) ON DELETE SET NULL,
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ,
    start_geom GEOMETRY(Point, 4326),
    end_geom GEOMETRY(Point, 4326),
    route GEOMETRY(LineString, 4326),
    distance_m DOUBLE PRECISION NOT NULL DEFAULT 0,
    duration_s INT NOT NULL DEFAULT 0,
    max_speed NUMERIC(6, 2) DEFAULT 0,
    avg_speed NUMERIC(6, 2) DEFAULT 0,
    mode VARCHAR(30) NOT NULL DEFAULT 'driving',
    vehicle_profile VARCHAR(20) NOT NULL DEFAULT 'car',
    role VARCHAR(20) NOT NULL DEFAULT 'unknown' CHECK (role IN ('driver', 'passenger', 'unknown')),
    role_confidence NUMERIC(3, 2) NOT NULL DEFAULT 0.50,
    status VARCHAR(30) NOT NULL DEFAULT 'recording' CHECK (status IN ('recording', 'processing', 'complete', 'discarded', 'needs_confirmation')),
    score INT,
    score_version VARCHAR(20),
    detector_version VARCHAR(20),
    data_quality JSONB DEFAULT '{}'::jsonb,
    score_breakdown JSONB DEFAULT '{}'::jsonb,
    phone_signals JSONB DEFAULT '[]'::jsonb,
    car_bluetooth_connected BOOLEAN DEFAULT FALSE,
    carplay_or_android_auto BOOLEAN DEFAULT FALSE,
    start_address TEXT,
    end_address TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_trips_user_started ON trips (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_trips_circle_started ON trips (circle_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_trips_start_geom_gist ON trips USING GIST (start_geom);
CREATE INDEX IF NOT EXISTS idx_trips_end_geom_gist ON trips USING GIST (end_geom);
CREATE INDEX IF NOT EXISTS idx_trips_route_gist ON trips USING GIST (route);

-- 23. Compressed 1 Hz Trip Tracks (90-day retention)
CREATE TABLE IF NOT EXISTS trip_tracks (
    trip_id UUID PRIMARY KEY REFERENCES trips(id) ON DELETE CASCADE,
    points_json JSONB NOT NULL DEFAULT '[]'::jsonb,
    point_count INT NOT NULL DEFAULT 0,
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '90 days'),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- 24. Authoritative Drive Events (30-day evidence window retention)
CREATE TABLE IF NOT EXISTS drive_events (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    client_event_id TEXT UNIQUE NOT NULL,
    trip_id UUID NOT NULL REFERENCES trips(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    type VARCHAR(30) NOT NULL CHECK (type IN ('rapid_acceleration', 'hard_braking', 'sharp_turn', 'speeding', 'phone_use')),
    severity VARCHAR(20) NOT NULL CHECK (severity IN ('mild', 'moderate', 'severe')),
    started_at TIMESTAMPTZ NOT NULL,
    ended_at TIMESTAMPTZ NOT NULL,
    peak_value NUMERIC(8, 2),
    mean_value NUMERIC(8, 2),
    speed_start NUMERIC(6, 2),
    speed_end NUMERIC(6, 2),
    geom GEOMETRY(Point, 4326),
    road_speed_limit INT,
    limit_source VARCHAR(20) DEFAULT 'none' CHECK (limit_source IN ('posted', 'inferred', 'none')),
    confidence NUMERIC(3, 2) NOT NULL,
    signals JSONB DEFAULT '{}'::jsonb,
    evidence JSONB,
    evidence_expires_at TIMESTAMPTZ DEFAULT (NOW() + INTERVAL '30 days'),
    status VARCHAR(20) NOT NULL DEFAULT 'confirmed' CHECK (status IN ('confirmed', 'uncertain', 'disputed')),
    detector_version VARCHAR(20) NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_drive_events_trip ON drive_events (trip_id);
CREATE INDEX IF NOT EXISTS idx_drive_events_user_started ON drive_events (user_id, started_at DESC);
CREATE INDEX IF NOT EXISTS idx_drive_events_geom_gist ON drive_events USING GIST (geom);

-- 25. Weekly Driver Score Aggregates (Monday-start weeks in user's timezone)
CREATE TABLE IF NOT EXISTS driver_scores_weekly (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    week_start DATE NOT NULL,
    distance_km NUMERIC(10, 2) NOT NULL DEFAULT 0,
    trip_count INT NOT NULL DEFAULT 0,
    penalty NUMERIC(10, 3) NOT NULL DEFAULT 0,
    score INT,
    score_version VARCHAR(20),
    event_counts JSONB DEFAULT '{}'::jsonb,
    updated_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (user_id, week_start)
);

CREATE INDEX IF NOT EXISTS idx_driver_scores_weekly_week ON driver_scores_weekly (week_start, user_id);

-- 26. Road Speed Limit Cache
CREATE TABLE IF NOT EXISTS speed_limit_cache (
    segment_id TEXT PRIMARY KEY,
    limit_kph INT,
    source VARCHAR(20) NOT NULL DEFAULT 'inferred',
    fetched_at TIMESTAMPTZ DEFAULT NOW()
);

-- 27. User Drive Settings & Consent
CREATE TABLE IF NOT EXISTS user_drive_settings (
    user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    analytics_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    consent_accepted_at TIMESTAMPTZ,
    vehicle_profile VARCHAR(20) NOT NULL DEFAULT 'car' CHECK (vehicle_profile IN ('car', 'two_wheeler')),
    score_visible_to_circle BOOLEAN NOT NULL DEFAULT TRUE,
    registered_bluetooth_ids TEXT[] DEFAULT '{}',
    timezone TEXT NOT NULL DEFAULT 'UTC',
    updated_at TIMESTAMPTZ DEFAULT NOW()
);
