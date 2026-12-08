import clsx from 'clsx';
import { formatNumber } from '@/lib/format';
import type { StepEvidence } from '../lib/evidence';
import { Readings } from './Readings';

/** Captured inputs, the telemetry snapshot and the calibration table of one step. */
export function StepEvidenceView({
  evidence,
  columns = 3,
}: {
  evidence: StepEvidence;
  /** Reading columns: 3 in the drawer, 4 on the wider review page. */
  columns?: 3 | 4;
}) {
  return (
    <div className="space-y-3.5">
      {evidence.items.length > 0 ? (
        <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-x-5 gap-y-3">
          {evidence.items.map((item) => (
            <div key={item.label} className={clsx('min-w-0', item.wide && 'col-span-full')}>
              <dt className="text-[13px] text-muted">{item.label}</dt>
              <dd
                className={clsx(
                  'mt-0.5 text-sm font-semibold break-words text-ink',
                  item.codeLike && 'code-like',
                )}
              >
                {item.value}
              </dd>
            </div>
          ))}
        </dl>
      ) : null}

      {evidence.readings.length > 0 ? (
        <div>
          {evidence.items.length > 0 ? (
            <p className="mb-2 text-[13px] font-semibold text-ink-soft">Device reported</p>
          ) : null}
          <Readings readings={evidence.readings} columns={columns} />
        </div>
      ) : null}

      {evidence.calibration ? (
        <div className="overflow-hidden rounded-control border border-line">
          <table className="w-full text-sm">
            <caption className="sr-only">Fuel calibration table</caption>
            <thead>
              <tr className="bg-surface text-[13px] text-muted">
                <th scope="col" className="w-14 px-3 py-1.5 text-left font-semibold">
                  Point
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-semibold">
                  Fuel in tank (L)
                </th>
                <th scope="col" className="px-3 py-1.5 text-right font-semibold">
                  Sensor reading
                </th>
              </tr>
            </thead>
            <tbody>
              {evidence.calibration.map((point, index) => (
                <tr key={`${point.litres}-${point.raw}`} className="border-t border-line">
                  <td className="px-3 py-1.5 text-muted tabular-nums">{index + 1}</td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                    {formatNumber(point.litres)}
                  </td>
                  <td className="px-3 py-1.5 text-right font-semibold tabular-nums">
                    {formatNumber(point.raw)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
