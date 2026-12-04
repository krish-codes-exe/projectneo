-- EventShield v3 Supabase PostgreSQL Schema & Append-Only RLS
-- Matches Section 11 (Persistence rules) & Section 14 (War Room)

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- Enums
DO $$ BEGIN
    CREATE TYPE ticket_status AS ENUM (
        'DRAFT_LOCAL', 'REPORTED', 'TRIAGED', 'ASSIGNED', 'ACCEPTED',
        'VERIFIED', 'DISPATCHED', 'DEPT_CONFIRMED', 'RESOLVED',
        'AWAITING_REVIEW', 'REOPENED', 'CLOSED'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE problem_type AS ENUM (
        'MEDICAL', 'FIRE_SMOKE', 'SECURITY', 'FIGHT',
        'CROWD', 'STAMPEDE_RISK', 'LOST_PERSON', 'TECH_POWER_FAILURE'
    );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE severity_level AS ENUM ('LOW', 'MEDIUM', 'URGENT');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE priority_level AS ENUM ('P1', 'P2', 'P3');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE ticket_source AS ENUM ('QR', 'VOLUNTEER');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE close_reason AS ENUM ('RESOLVED', 'FALSE_ALARM', 'DUPLICATE_MERGED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
    CREATE TYPE volunteer_status AS ENUM ('FREE', 'BUSY', 'OFFLINE');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- Zones & Adjacency
CREATE TABLE IF NOT EXISTS public.zones (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    crowd_level TEXT NOT NULL DEFAULT 'GREEN' CHECK (crowd_level IN ('GREEN', 'AMBER', 'RED')),
    adjacent_zones TEXT[] NOT NULL DEFAULT '{}'
);

-- Volunteers
CREATE TABLE IF NOT EXISTS public.volunteers (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    zone TEXT NOT NULL REFERENCES public.zones(id),
    status volunteer_status NOT NULL DEFAULT 'FREE',
    phone TEXT,
    last_idle_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Tickets Projection Table (Section 11)
CREATE TABLE IF NOT EXISTS public.tickets (
    id TEXT PRIMARY KEY,
    status ticket_status NOT NULL DEFAULT 'REPORTED',
    priority priority_level NOT NULL DEFAULT 'P3',
    priority_score INTEGER NOT NULL DEFAULT 0,
    critical BOOLEAN NOT NULL DEFAULT FALSE,
    type problem_type NOT NULL,
    severity severity_level NOT NULL,
    zone TEXT NOT NULL REFERENCES public.zones(id),
    landmark TEXT NOT NULL DEFAULT '',
    description TEXT NOT NULL DEFAULT '',
    source ticket_source NOT NULL DEFAULT 'QR',
    assigned_to TEXT REFERENCES public.volunteers(id),
    solved_by TEXT,
    departments TEXT[] NOT NULL DEFAULT '{}',
    dept_status JSONB NOT NULL DEFAULT '{}'::jsonb,
    duplicate_of TEXT REFERENCES public.tickets(id),
    possible_duplicates TEXT[] NOT NULL DEFAULT '{}',
    level INTEGER NOT NULL DEFAULT 0 CHECK (level BETWEEN 0 AND 3),
    reopen_count INTEGER NOT NULL DEFAULT 0,
    ts_device TIMESTAMPTZ NOT NULL,
    ts_authority TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ts_closed TIMESTAMPTZ,
    close_reason close_reason,
    attachment_refs TEXT[] NOT NULL DEFAULT '{}',
    contact_ref TEXT,
    locked BOOLEAN NOT NULL DEFAULT FALSE,
    packet_id TEXT UNIQUE
);

CREATE INDEX IF NOT EXISTS idx_tickets_status ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_zone_type ON public.tickets(zone, type);

-- Strictly Append-Only Event Log (Section 11, Rule C1)
CREATE TABLE IF NOT EXISTS public.event_log (
    event_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    ticket_id TEXT NOT NULL REFERENCES public.tickets(id),
    seq INTEGER NOT NULL,
    ts_device TIMESTAMPTZ NOT NULL,
    ts_authority TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    from_state ticket_status,
    to_state ticket_status,
    level INTEGER NOT NULL DEFAULT 0,
    reason TEXT,
    channel TEXT NOT NULL DEFAULT 'AUTHORITY',
    packet_id TEXT,
    received_late BOOLEAN NOT NULL DEFAULT FALSE,
    payload JSONB NOT NULL DEFAULT '{}'::jsonb,
    UNIQUE(ticket_id, seq)
);

CREATE INDEX IF NOT EXISTS idx_event_log_ticket_seq ON public.event_log(ticket_id, seq);

CREATE OR REPLACE FUNCTION public.prevent_event_log_mutation()
RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'event_log is strictly append-only (C1): % is forbidden', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_event_log_immutable ON public.event_log;
CREATE TRIGGER trg_event_log_immutable
BEFORE UPDATE OR DELETE ON public.event_log
FOR EACH ROW EXECUTE FUNCTION public.prevent_event_log_mutation();

-- War Rooms (Section 14: Side Channel)
CREATE TABLE IF NOT EXISTS public.war_rooms (
    room_id TEXT PRIMARY KEY,
    ticket_id TEXT UNIQUE NOT NULL REFERENCES public.tickets(id),
    status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    opened_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    closed_at TIMESTAMPTZ,
    opened_by TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS public.war_room_messages (
    message_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    room_id TEXT NOT NULL REFERENCES public.war_rooms(room_id),
    ticket_id TEXT NOT NULL REFERENCES public.tickets(id),
    sender_id TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    ciphertext TEXT NOT NULL,
    iv TEXT,
    key_id TEXT NOT NULL,
    packet_id TEXT UNIQUE,
    ts_device TIMESTAMPTZ NOT NULL,
    ts_authority TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    received_late BOOLEAN NOT NULL DEFAULT FALSE
);

-- Row Level Security (RLS)
ALTER TABLE public.tickets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.event_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.war_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.war_room_messages ENABLE ROW LEVEL SECURITY;

-- Append-only RLS on event_log: INSERT & SELECT only, NO UPDATE/DELETE policies
CREATE POLICY event_log_select_authenticated ON public.event_log
    FOR SELECT TO authenticated USING (true);

CREATE POLICY event_log_insert_service ON public.event_log
    FOR INSERT TO service_role WITH CHECK (true);

-- Tickets read for authenticated responders/commanders (reporters use rate-limited RPC/API)
CREATE POLICY tickets_select_authenticated ON public.tickets
    FOR SELECT TO authenticated USING (true);

CREATE POLICY war_rooms_select_authenticated ON public.war_rooms
    FOR SELECT TO authenticated USING (true);

CREATE POLICY war_room_messages_select_authenticated ON public.war_room_messages
    FOR SELECT TO authenticated USING (true);

-- Realtime Publication
ALTER PUBLICATION supabase_realtime ADD TABLE public.tickets;
ALTER PUBLICATION supabase_realtime ADD TABLE public.event_log;
ALTER PUBLICATION supabase_realtime ADD TABLE public.war_rooms;
ALTER PUBLICATION supabase_realtime ADD TABLE public.war_room_messages;
