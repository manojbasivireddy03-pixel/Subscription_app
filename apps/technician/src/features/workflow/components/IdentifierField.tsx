import { CircleCheck, ScanLine } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/Button';
import { TextField } from '@/components/ui/Field';
import { ScannerSheet } from '@/components/ui/ScannerSheet';
import { scannerSupported } from '@/lib/barcode';

interface IdentifierFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /**
   * `imei` is 15 digits on a numeric keypad; `serial` is letters, digits and dashes;
   * `any` takes either (inventory identifiers).
   */
  kind: 'imei' | 'serial' | 'any';
  hint?: ReactNode;
  error?: string | null;
  /** Shows a tick inside the field. */
  valid?: boolean;
  /** Pull a usable value out of a scanned barcode, or null to keep scanning. */
  acceptScan: (raw: string) => string | null;
  scanTitle: string;
  testId: string;
}

const PLACEHOLDER: Record<IdentifierFieldProps['kind'], string> = {
  imei: '15-digit IMEI',
  serial: 'Serial number',
  any: 'IMEI or serial number',
};

/** Type a device identifier, or scan it where the phone can. */
export function IdentifierField({
  label,
  value,
  onChange,
  kind,
  hint,
  error,
  valid,
  acceptScan,
  scanTitle,
  testId,
}: IdentifierFieldProps) {
  const [scanning, setScanning] = useState(false);
  const canScan = scannerSupported();

  return (
    <div className="flex flex-col gap-2.5">
      <TextField
        label={label}
        data-testid={testId}
        value={value}
        hint={hint}
        error={error}
        inputMode={kind === 'imei' ? 'numeric' : 'text'}
        autoCapitalize="characters"
        autoCorrect="off"
        autoComplete="off"
        spellCheck={false}
        maxLength={kind === 'imei' ? 15 : 24}
        placeholder={PLACEHOLDER[kind]}
        className="id-text text-lg font-semibold"
        trailing={
          valid ? (
            <CircleCheck size={22} strokeWidth={2} aria-hidden="true" className="text-success" />
          ) : undefined
        }
        onChange={(event) =>
          onChange(
            kind === 'imei'
              ? event.target.value.replace(/\D/g, '').slice(0, 15)
              : event.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, ''),
          )
        }
      />
      {canScan && (
        <>
          <Button
            variant="secondary"
            fullWidth
            data-testid={`${testId}-scan`}
            onClick={() => setScanning(true)}
            icon={<ScanLine size={20} strokeWidth={2} aria-hidden="true" />}
          >
            Scan the label
          </Button>
          <ScannerSheet
            open={scanning}
            title={scanTitle}
            accept={acceptScan}
            onClose={() => setScanning(false)}
            onDetected={(scanned) => {
              onChange(scanned);
              setScanning(false);
            }}
          />
        </>
      )}
    </div>
  );
}
