import type { TicketDetail } from '@fsm/contract';
import { SatelliteDish } from 'lucide-react';
import { SectionHeading } from '@/components/ui/Card';
import { EmptyState } from '@/components/ui/States';
import { boundTracker } from '../lib/ticketText';
import { useTicketDeviceHealth } from '../queries';
import { DeviceHealthCard } from './DeviceHealthCard';

/** Live health of the tracker on a ticket. Skips the request while no tracker is known. */
export function TicketDeviceHealth({
  ticket,
  live = false,
  columns = 3,
}: {
  ticket: TicketDetail;
  /** Poll for changes (review page). */
  live?: boolean;
  columns?: 2 | 3 | 4;
}) {
  const tracker = boundTracker(ticket);
  const health = useTicketDeviceHealth(ticket.id, { enabled: tracker !== null, live });

  if (!tracker) {
    return (
      <div data-testid="device-health">
        <SectionHeading title="Device health" />
        <EmptyState
          icon={SatelliteDish}
          title="No tracker on this ticket yet"
          description="Readings appear once the technician enters the IMEI of the tracker."
          className="py-6"
        />
      </div>
    );
  }
  return (
    <DeviceHealthCard
      health={health.data}
      isPending={health.isPending}
      isFetching={health.isFetching}
      error={health.error}
      onRefresh={() => void health.refetch()}
      columns={columns}
    />
  );
}
