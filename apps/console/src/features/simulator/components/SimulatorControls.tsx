import { type DeviceHealth, RULES, SimulatorPatch } from '@fsm/contract';
import { type FormEvent, type ReactNode, useState } from 'react';
import { Button } from '@/components/ui/Button';
import { SwitchField, TextField } from '@/components/ui/Field';
import { toast } from '@/components/ui/Toast';
import { errorMessage } from '@/lib/errors';
import type { FieldErrors } from '@/lib/forms';
import { usePatchSimulatedDevice } from '../queries';

type ToggleKey =
  | 'online'
  | 'simVerified'
  | 'powerConnected'
  | 'ignition'
  | 'hasGpsFix'
  | 'cameraRoadOk'
  | 'cameraCabinOk'
  | 'sdCardOk';

type Send = (patch: SimulatorPatch, done?: string) => void;

function Group({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0">
      <legend className="text-sm font-bold text-ink">{title}</legend>
      {hint ? <p className="mt-0.5 text-[13px] text-muted">{hint}</p> : null}
      <div className="mt-2.5 space-y-2">{children}</div>
    </fieldset>
  );
}

function coordinate(raw: string, limit: number): number | null {
  if (raw.trim() === '') return null;
  const value = Number(raw);
  return Number.isFinite(value) && Math.abs(value) <= limit ? value : null;
}

function LocationForm({
  health,
  send,
  pending,
}: {
  health: DeviceHealth;
  send: Send;
  pending: boolean;
}) {
  const [lat, setLat] = useState(health.location ? String(health.location.lat) : '');
  const [lng, setLng] = useState(health.location ? String(health.location.lng) : '');
  const [label, setLabel] = useState(health.location?.label ?? '');
  const [errors, setErrors] = useState<FieldErrors>({});

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const latValue = coordinate(lat, 90);
    const lngValue = coordinate(lng, 180);
    const next: FieldErrors = {};
    if (latValue === null) next.lat = 'Enter a latitude between -90 and 90';
    if (lngValue === null) next.lng = 'Enter a longitude between -180 and 180';
    setErrors(next);
    if (latValue === null || lngValue === null) return;
    const parsed = SimulatorPatch.safeParse({
      lat: latValue,
      lng: lngValue,
      ...(label.trim() ? { locationLabel: label.trim() } : {}),
    });
    if (parsed.success) send(parsed.data, 'Device moved.');
  };

  return (
    <form noValidate onSubmit={submit} className="space-y-2.5 pt-1">
      <div className="grid grid-cols-2 gap-2.5">
        <TextField
          label="Latitude"
          name="lat"
          inputMode="decimal"
          value={lat}
          onChange={(event) => setLat(event.target.value)}
          error={errors.lat}
          codeLike
          data-testid="sim-lat"
        />
        <TextField
          label="Longitude"
          name="lng"
          inputMode="decimal"
          value={lng}
          onChange={(event) => setLng(event.target.value)}
          error={errors.lng}
          codeLike
          data-testid="sim-lng"
        />
      </div>
      <TextField
        label="Place name"
        name="locationLabel"
        optional
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        hint={
          health.location
            ? undefined
            : 'The device has no GPS fix, so a new position shows once the fix is back.'
        }
        data-testid="sim-locationLabel"
      />
      <Button type="submit" loading={pending} data-testid="sim-location-apply">
        Move device here
      </Button>
    </form>
  );
}

function FuelForm({
  health,
  send,
  pending,
}: {
  health: DeviceHealth;
  send: Send;
  pending: boolean;
}) {
  const [raw, setRaw] = useState(health.fuel?.raw != null ? String(health.fuel.raw) : '');
  const [error, setError] = useState<string>();
  const supported = health.fuel !== null;

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const parsed = raw.trim() === '' ? null : SimulatorPatch.safeParse({ fuelRaw: Number(raw) });
    if (!parsed?.success) {
      setError('Enter a sensor value of 0 or more');
      return;
    }
    setError(undefined);
    send(parsed.data, 'Fuel sensor reading set.');
  };

  return (
    <form noValidate onSubmit={submit} className="flex items-start gap-2.5">
      <TextField
        label="Raw sensor value"
        name="fuelRaw"
        inputMode="decimal"
        value={raw}
        disabled={!supported}
        onChange={(event) => {
          setRaw(event.target.value);
          setError(undefined);
        }}
        error={error}
        codeLike
        wrapperClassName="flex-1"
        data-testid="sim-fuelRaw"
      />
      <Button
        type="submit"
        className="mt-[26px]"
        loading={pending}
        disabled={!supported}
        data-testid="sim-fuel-apply"
      >
        Set reading
      </Button>
    </form>
  );
}

/**
 * Knobs for one simulated device. A switch moves the moment it is flipped and stays
 * locked until the API answers; then it shows whatever the API reported, so a refused
 * change snaps back. The client never works out the resulting health itself.
 */
export function SimulatorControls({ health }: { health: DeviceHealth }) {
  const patch = usePatchSimulatedDevice(health.identifier);
  /** Switches waiting for the API, with the position the user asked for. */
  const [requested, setRequested] = useState<Partial<Record<ToggleKey, boolean>>>({});
  const [applying, setApplying] = useState<'location' | 'fuel' | null>(null);

  const send: Send = (body, done) => {
    setApplying('lat' in body ? 'location' : 'fuelRaw' in body ? 'fuel' : null);
    patch
      .mutateAsync(body)
      .then(() => {
        if (done) toast.success(done);
      })
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() => setApplying(null));
  };

  const flip = (key: ToggleKey, value: boolean) => {
    setRequested((previous) => ({ ...previous, [key]: value }));
    patch
      .mutateAsync({ [key]: value })
      .catch((error: unknown) => toast.error(errorMessage(error)))
      .finally(() =>
        setRequested((previous) => {
          const { [key]: _settled, ...rest } = previous;
          return rest;
        }),
      );
  };

  const toggle = (
    key: ToggleKey,
    label: string,
    reported: boolean,
    options: { description?: string; disabled?: boolean } = {},
  ) => (
    <SwitchField
      label={label}
      description={options.description}
      checked={requested[key] ?? reported}
      disabled={options.disabled || key in requested}
      aria-busy={key in requested || undefined}
      onChange={(event) => flip(key, event.target.checked)}
      data-testid={`sim-${key}`}
    />
  );

  const hasCameras = health.camera !== null;
  const fuelHint =
    health.fuel === null
      ? 'Fuel sensors pair with trackers. This device is not one.'
      : health.fuel.paired
        ? 'Litres are worked out from the calibration table once there is one.'
        : 'No sensor is paired yet. A value set now is what the sensor reads once it is paired.';

  return (
    <div className="grid gap-x-8 gap-y-7 md:grid-cols-2" data-testid="simulator-controls">
      <Group title="Connection">
        {toggle('online', 'Device online', health.online, {
          description: 'Sending fresh packets',
        })}
        {toggle('simVerified', 'SIM verified', health.simVerified)}
      </Group>

      <Group title="Power">
        {toggle('powerConnected', 'Main power connected', health.powerConnected)}
        {toggle('ignition', 'Ignition on', health.ignition)}
      </Group>

      <Group
        title="GPS"
        hint={`The location check wants a fix within ${RULES.locationToleranceMetres} m of the technician's phone.`}
      >
        {toggle('hasGpsFix', 'GPS fix', health.location !== null)}
        <LocationForm
          key={health.location ? 'fix' : 'no-fix'}
          health={health}
          send={send}
          pending={applying === 'location'}
        />
      </Group>

      <div className="space-y-7">
        <Group title="Fuel sensor" hint={fuelHint}>
          <FuelForm
            key={health.fuel?.paired ? 'paired' : 'unpaired'}
            health={health}
            send={send}
            pending={applying === 'fuel'}
          />
        </Group>

        <Group
          title="Dashcam"
          hint={hasCameras ? undefined : 'Only dashcams have cameras. This device is not one.'}
        >
          {toggle('cameraRoadOk', 'Road camera streaming', health.camera?.roadOk ?? false, {
            disabled: !hasCameras,
          })}
          {toggle('cameraCabinOk', 'Cabin camera streaming', health.camera?.cabinOk ?? false, {
            disabled: !hasCameras,
          })}
          {toggle('sdCardOk', 'Memory card healthy', health.camera?.sdCardOk ?? false, {
            disabled: !hasCameras,
          })}
        </Group>
      </div>
    </div>
  );
}
