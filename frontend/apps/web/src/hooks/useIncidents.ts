import { useCallback, useEffect, useMemo, useState } from 'react';
import { computeZonePulse, type ZonePulse } from '@eventshield/core';
import {
  authorityClient,
  type AnalyticsSummary,
  type CloseReason,
  type CrowdLevel,
  type Department,
  type DispatchLabel,
  type NotificationRecord,
  type Priority,
  type TicketApiRecord,
  type VolunteerApiRecord,
  type VolunteerStatus,
} from '../lib/authorityClient';
import {
  backend,
  mapTicketToMergedIncident,
  type ZoneRecord,
} from '../lib/backend';
import { useEventShield } from './useEventShield';

export function useIncidents() {
  const { session } = useEventShield();
  const token = session?.accessToken ?? null;
  const role = session?.role ?? null;

  const [zones, setZones] = useState<ZoneRecord[]>([]);
  const [tickets, setTickets] = useState<TicketApiRecord[]>([]);
  const [volunteers, setVolunteers] = useState<VolunteerApiRecord[]>([]);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [analytics, setAnalytics] = useState<AnalyticsSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const z = await backend.listZones();
      setZones(z);

      if (
        token &&
        (role === 'COMMANDER' || role === 'VOLUNTEER' || role === 'INTERNAL_DEPT')
      ) {
        const [tks, notifs] = await Promise.all([
          authorityClient.listTickets(token),
          authorityClient.listNotifications(token, false),
        ]);
        setTickets(tks);
        setNotifications(notifs);

        if (role === 'COMMANDER' || role === 'VOLUNTEER') {
          const vols = await authorityClient.listVolunteers(token);
          setVolunteers(vols);
        } else {
          setVolunteers([]);
        }

        if (role === 'COMMANDER') {
          const summary = await authorityClient.getAnalyticsSummary(token);
          setAnalytics(summary);
        } else {
          setAnalytics(null);
        }
      } else {
        setTickets([]);
        setVolunteers([]);
        setNotifications([]);
        setAnalytics(null);
      }

      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load Authority Node data');
    } finally {
      setLoading(false);
    }
  }, [token, role]);

  useEffect(() => {
    void refresh();
    if (
      token &&
      (role === 'COMMANDER' || role === 'VOLUNTEER' || role === 'INTERNAL_DEPT')
    ) {
      return backend.subscribeDashboard(token, () => {
        void refresh();
      });
    }
    return undefined;
  }, [refresh, token, role]);

  const zonePulses: ZonePulse[] = useMemo(() => {
    const merged = tickets.map(mapTicketToMergedIncident);
    return computeZonePulse(
      zones.map((z) => z.id),
      merged
    );
  }, [zones, tickets]);

  const requireToken = useCallback(() => {
    if (!token) throw new Error('Staff authentication required');
    return token;
  }, [token]);

  const acceptTicket = useCallback(
    async (ticketId: string) => {
      await authorityClient.acceptTicket(ticketId, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const declineTicket = useCallback(
    async (ticketId: string, reason: string) => {
      await authorityClient.declineTicket(ticketId, reason, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const addOnsiteNote = useCallback(
    async (ticketId: string, notes: string) => {
      await authorityClient.addOnsiteNote(ticketId, notes, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const verifyTicket = useCallback(
    async (ticketId: string, departments?: Department[], notes?: string) => {
      await authorityClient.verifyTicket(ticketId, departments, notes, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const dispatchTicket = useCallback(
    async (ticketId: string, mode: DispatchLabel, notes?: string) => {
      await authorityClient.dispatchTicket(ticketId, mode, notes, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const confirmDepartment = useCallback(
    async (
      ticketId: string,
      department: Department,
      label: DispatchLabel = 'MANUAL',
      reference?: string,
      notes?: string
    ) => {
      await authorityClient.confirmDepartment(
        ticketId,
        department,
        label,
        reference,
        notes,
        requireToken()
      );
      await refresh();
    },
    [requireToken, refresh]
  );

  const logHandoff112 = useCallback(
    async (
      ticketId: string,
      body: {
        caller: string;
        reference_number?: string;
        outcome: string;
        confirm_departments: Department[];
      }
    ) => {
      await authorityClient.logHandoff112(ticketId, body, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const resolveTicket = useCallback(
    async (ticketId: string, notes: string) => {
      await authorityClient.resolveTicket(ticketId, notes, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const closeTicket = useCallback(
    async (ticketId: string, closeReason: CloseReason, reason?: string) => {
      await authorityClient.closeTicket(ticketId, closeReason, reason, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const reopenTicket = useCallback(
    async (ticketId: string, reason: string) => {
      await authorityClient.reopenTicket(ticketId, reason, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const overridePriority = useCallback(
    async (ticketId: string, priority: Priority, reason: string) => {
      await authorityClient.overridePriority(ticketId, priority, reason, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const mergeDuplicate = useCallback(
    async (childTicketId: string, parentTicketId: string, reason: string) => {
      await authorityClient.mergeDuplicate(childTicketId, parentTicketId, reason, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const updateMyVolunteerStatus = useCallback(
    async (status: VolunteerStatus, zone?: string) => {
      await authorityClient.updateMyVolunteerStatus(status, zone, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const updateZoneCrowd = useCallback(
    async (zoneId: string, crowdLevel: CrowdLevel) => {
      await backend.updateZoneCrowd(zoneId, crowdLevel, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  const ackNotification = useCallback(
    async (notificationId: string) => {
      await authorityClient.ackNotification(notificationId, requireToken());
      await refresh();
    },
    [requireToken, refresh]
  );

  return {
    zones,
    tickets,
    volunteers,
    notifications,
    analytics,
    zonePulses,
    loading,
    error,
    refresh,
    acceptTicket,
    declineTicket,
    addOnsiteNote,
    verifyTicket,
    dispatchTicket,
    confirmDepartment,
    logHandoff112,
    resolveTicket,
    closeTicket,
    reopenTicket,
    overridePriority,
    mergeDuplicate,
    updateMyVolunteerStatus,
    updateZoneCrowd,
    ackNotification,
  };
}
