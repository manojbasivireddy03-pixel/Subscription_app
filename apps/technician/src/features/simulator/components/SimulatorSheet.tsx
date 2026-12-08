import type { DeviceHealth, SimulatorPatch, TicketDetail } from '@fsm/contract';
import { LocateFixed } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { Notice } from '@/components/ui/Notice';
import { Sheet } from '@/components/ui/Sheet';
import { Skeleton } from '@/components/ui/Skeleton';
import { SwitchRow } from '@/components/ui/Toggles';
import { toast } from '@/components/ui/toast';
import { errorMessage } from '@/lib/errors';
import { formatCoords, groupDigits } from '@/lib/format';
import { getPhonePosition } from '@/lib/geo';
import { trackerIdentifier } from '@/lib/ticket';
import { usePatchSimulatedDevice, useSimulatedDevice } from '../queries';

/** Range of a typical 12-bit fuel probe. The number field accepts values beyond it. */
const FUEL_RAW_MAX = 4095;

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-t border-line py-3 first:border-t-0 first:pt-0">
      <h3 className="text-label font-semibold tracking-wide text-muted uppercase">{title}</h3>
      <div className="mt-1 flex flex-col">{children}</div>
    </section>
  );
}

interface FuelRawControlProps {
  value: number | null;
  disabled: boolean;
  onCommit: (raw: number) => void;
}

/** Slider for a rough level, number field for an exact one. Sent when you let go. */
function FuelRawControl({ value, disabled, onCommit }: FuelRawControlProps) {
  /** Non-null only while the technician is mid-edit; otherwise the device's value shows. */
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? String(value ?? 0);
  const numeric = Number(shown);

  const commit = () => {
    if (draft === null) return;
    const next = Number(draft);
    setDraft(null);
    if (draft.trim() !== '' && Number.isFinite(next) && next >= 0 && next !== value) onCommit(next);
  };

  return (
    <div className="flex flex-col gap-2 py-1.5">
      <label htmlFor="sim-fuel-raw-slider" className="text-body font-semibold text-ink">
        Fuel sensor raw value
      </label>
      <input
        id="sim-fuel-raw-slider"
        data-testid="sim-fuel-raw-slider"
        type="range"
        min={0}
        max={FUEL_RAW_MAX}
        step={5}
        disabled={disabled}
        value={Number.isFinite(numeric) ? Math.min(numeric, FUEL_RAW_MAX) : 0}
        onChange={(event) => setDraft(event.target.value)}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="h-12 w-full accent-brand-600"
      />
      <div className="flex gap-2.5">
        <input
          aria-label="Fuel sensor raw value, exact"
          data-testid="sim-fuel-raw"
          type="number"
          inputMode="numeric"
          min={0}
          disabled={disabled}
          value={shown}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') commit();
          }}
          className="id-text min-h-12 min-w-0 flex-1 rounded-control border border-line bg-card px-3.5 text-lg font-semibold text-ink"
        />
        <Button
          variant="secondary"
          data-testid="sim-fuel-raw-set"
          disabled={disabled || draft === null}
          onClick={commit}
        >
          Set value
        </Button>
      </div>
    </div>
  );
}

interface ControlsProps {
  identifier: string;
  ticketId: number;
  device: DeviceHealth;
}

function Controls({ identifier, ticketId, device }: ControlsProps) {
  const patch = usePatchSimulatedDevice(identifier, ticketId);
  const [locating, setLocating] = useState(false);
  const busy = patch.isPending;

  const send = (change: SimulatorPatch) =>
    patch.mutate(change, {
      onError: (error) =>
        toast.error(errorMessage(error, 'The simulator did not take that change.')),
    });

  const moveHere = async () => {
    setLocating(true);
    const result = await getPhonePosition();
    setLocating(false);
    if (!result.ok) {
      toast.error('We could not read your phone’s position. Allow location access and try again.');
      return;
    }
    send({
      hasGpsFix: true,
      lat: result.position.lat,
      lng: result.position.lng,
      locationLabel: 'Technician’s current location',
    });
  };

  return (
    <div data-testid="simulator-controls">
      <Group title="Device">
        <SwitchRow
          label="Online"
          description="Sending fresh data"
          checked={device.online}
          disabled={busy}
          testId="sim-online"
          onChange={(online) => send({ online })}
        />
        <SwitchRow
          label="SIM verified"
          checked={device.simVerified}
          disabled={busy}
          testId="sim-sim-verified"
          onChange={(simVerified) => send({ simVerified })}
        />
        <SwitchRow
          label="Main power connected"
          checked={device.powerConnected}
          disabled={busy}
          testId="sim-power"
          onChange={(powerConnected) => send({ powerConnected })}
        />
        <SwitchRow
          label="Ignition on"
          checked={device.ignition}
          disabled={busy}
          testId="sim-ignition"
          onChange={(ignition) => send({ ignition })}
        />
      </Group>

      <Group title="Location">
        <SwitchRow
          label="GPS fix"
          description={
            device.location
              ? (device.location.label ?? formatCoords(device.location))
              : 'The device has no position'
          }
          checked={device.location !== null}
          disabled={busy}
          testId="sim-gps-fix"
          onChange={(hasGpsFix) => send({ hasGpsFix })}
        />
        <Button
          variant="secondary"
          fullWidth
          className="mt-1.5"
          data-testid="sim-move-here"
          loading={locating}
          disabled={busy}
          onClick={() => void moveHere()}
          icon={<LocateFixed size={18} strokeWidth={2} aria-hidden="true" />}
        >
          Move device to my location
        </Button>
      </Group>

      <Group title="Fuel sensor">
        <FuelRawControl
          value={device.fuel?.raw ?? null}
          disabled={busy}
          onCommit={(fuelRaw) => send({ fuelRaw })}
        />
      </Group>

      {/* Only a dashcam reports cameras; on a tracker these switches would do nothing. */}
      {device.camera && (
        <Group title="Dashcam">
          <SwitchRow
            label="Road camera streaming"
            checked={device.camera.roadOk}
            disabled={busy}
            testId="sim-camera-road"
            onChange={(cameraRoadOk) => send({ cameraRoadOk })}
          />
          <SwitchRow
            label="Cabin camera streaming"
            checked={device.camera.cabinOk}
            disabled={busy}
            testId="sim-camera-cabin"
            onChange={(cameraCabinOk) => send({ cameraCabinOk })}
          />
          <SwitchRow
            label="Memory card healthy"
            checked={device.camera.sdCardOk}
            disabled={busy}
            testId="sim-sd-card"
            onChange={(sdCardOk) => send({ sdCardOk })}
          />
        </Group>
      )}
    </div>
  );
}

interface SimulatorSheetProps {
  open: boolean;
  ticket: TicketDetail;
  onClose: () => void;
}

/** Stand-in for the vehicle during a demo: flip what the ticket's tracker reports. */
export function SimulatorSheet({ open, ticket, onClose }: SimulatorSheetProps) {
  const identifier = trackerIdentifier(ticket);
  const device = useSimulatedDevice(identifier, open);

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Simulator"
      testId="simulator-sheet"
      description={
        identifier ? (
          <>
            Demo controls for device <span className="id-text">{groupDigits(identifier)}</span>
          </>
        ) : (
          'Demo controls for the device on this ticket'
        )
      }
    >
      {identifier === null ? (
        <Notice tone="info" title="No device to control yet" testId="simulator-no-device">
          <p className="mt-0.5">
            Complete the IMEI step first. The simulator then drives that device.
          </p>
        </Notice>
      ) : device.data ? (
        <Controls identifier={identifier} ticketId={ticket.id} device={device.data} />
      ) : device.isError ? (
        <Notice tone="danger" role="alert" title="The simulator is not answering">
          <p className="mt-0.5">{errorMessage(device.error)}</p>
          <Button variant="secondary" className="mt-3" onClick={() => void device.refetch()}>
            Try again
          </Button>
        </Notice>
      ) : (
        <div role="status" aria-label="Loading simulator" className="flex flex-col gap-3 pb-2">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      )}
    </Sheet>
  );
}
