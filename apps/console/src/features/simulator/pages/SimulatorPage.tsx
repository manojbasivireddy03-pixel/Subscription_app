import { DeviceIdentifier } from '@fsm/contract';
import { Search, SearchX, SlidersHorizontal } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { TextField } from '@/components/ui/Field';
import { Page } from '@/components/ui/Page';
import { SkeletonLines } from '@/components/ui/Skeleton';
import { EmptyState, ErrorState } from '@/components/ui/States';
import { DeviceHealthCard } from '@/features/tickets/components/DeviceHealthCard';
import { isNotFound } from '@/lib/errors';
import { useDocumentTitle } from '@/lib/useDocumentTitle';
import { SimulatorControls } from '../components/SimulatorControls';
import { TrackerPicker } from '../components/TrackerPicker';
import { useSimulatedDevice } from '../queries';

export function SimulatorPage() {
  useDocumentTitle('Simulator');
  const [params, setParams] = useSearchParams();
  const identifier = params.get('device');
  const [draft, setDraft] = useState(identifier ?? '');
  const [draftError, setDraftError] = useState<string>();
  const device = useSimulatedDevice(identifier);

  const pick = (value: string) => {
    setDraft(value);
    setDraftError(undefined);
    setParams({ device: value }, { replace: true });
  };

  const lookUp = (event: FormEvent) => {
    event.preventDefault();
    const parsed = DeviceIdentifier.safeParse(draft);
    if (!parsed.success) {
      setDraftError(
        draft.trim() ? 'Enter a valid IMEI or serial number' : 'Enter an IMEI or serial number',
      );
      return;
    }
    pick(parsed.data);
  };

  return (
    <Page
      testId="simulator-page"
      title="Simulator"
      description="Stand in for a real device: change what it reports and watch the checks respond. Demo environments only."
    >
      <div className="max-w-6xl space-y-4">
        <Card className="space-y-5 px-6 py-5">
          <form noValidate onSubmit={lookUp} className="flex items-start gap-2.5">
            <TextField
              label="Device identifier"
              name="identifier"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value.toUpperCase());
                setDraftError(undefined);
              }}
              error={draftError}
              placeholder="IMEI of a tracker or dashcam"
              autoComplete="off"
              spellCheck={false}
              codeLike
              leading={<Search size={16} strokeWidth={2} aria-hidden="true" />}
              wrapperClassName="w-80"
              data-testid="simulator-identifier"
            />
            <Button
              type="submit"
              variant="primary"
              className="mt-[26px]"
              data-testid="simulator-lookup"
            >
              Look up device
            </Button>
          </form>
          <TrackerPicker selected={identifier} onPick={pick} />
        </Card>

        {identifier === null ? (
          <Card>
            <EmptyState
              icon={SlidersHorizontal}
              title="Pick a device to simulate"
              description="Choose a tracker from a job in progress, or look one up by IMEI."
            />
          </Card>
        ) : device.data ? (
          // Controls and their effect side by side, so a flipped switch is seen to land.
          <div className="flex flex-col gap-4 xl:flex-row xl:items-start">
            <Card className="min-w-0 flex-1 px-6 py-5">
              <SimulatorControls key={device.data.identifier} health={device.data} />
            </Card>
            <Card
              className="px-5 py-5 xl:sticky xl:top-0 xl:order-last xl:w-[340px] xl:shrink-0"
              data-testid="sim-health"
            >
              <DeviceHealthCard
                title="Device reports"
                health={device.data}
                isPending={device.isPending}
                isFetching={device.isFetching}
                error={device.error}
                onRefresh={() => void device.refetch()}
                columns={2}
                showSimulateLink={false}
              />
            </Card>
          </div>
        ) : device.isPending ? (
          <Card className="px-6 py-5">
            <SkeletonLines lines={5} />
          </Card>
        ) : isNotFound(device.error) ? (
          <Card>
            <EmptyState
              icon={SearchX}
              title="No tracker or dashcam with this identifier"
              description={`${identifier} is not a tracker or dashcam in inventory. Check the number, or add the device on the Inventory page first. Fuel sensors and relays report through the tracker they are fitted to, so look up that tracker instead.`}
            />
          </Card>
        ) : (
          <Card>
            <ErrorState
              error={device.error}
              title="Could not load this device"
              onRetry={() => void device.refetch()}
            />
          </Card>
        )}
      </div>
    </Page>
  );
}
