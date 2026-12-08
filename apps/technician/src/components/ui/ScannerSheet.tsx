import { CameraOff } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { createBarcodeDetector } from '@/lib/barcode';
import { Button } from './Button';
import { Sheet } from './Sheet';
import { Spinner } from './Spinner';

type ScanState = 'starting' | 'scanning' | 'denied' | 'failed';

interface ScannerViewProps {
  /** Pull a usable value out of whatever the label encodes, or null to keep looking. */
  accept: (raw: string) => string | null;
  onDetected: (value: string) => void;
  onGiveUp: () => void;
}

/** The camera preview and the detect loop. Mounted only while the sheet is open. */
function ScannerView({ accept, onDetected, onGiveUp }: ScannerViewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [state, setState] = useState<ScanState>('starting');
  const callbacks = useRef({ accept, onDetected });
  useEffect(() => {
    callbacks.current = { accept, onDetected };
  });

  useEffect(() => {
    let stopped = false;
    let stream: MediaStream | null = null;
    let timer = 0;
    const detector = createBarcodeDetector();

    const scan = async () => {
      if (stopped) return;
      const video = videoRef.current;
      try {
        if (detector && video && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
          for (const code of await detector.detect(video)) {
            const value = callbacks.current.accept(code.rawValue);
            if (value) {
              if ('vibrate' in navigator) navigator.vibrate(60);
              callbacks.current.onDetected(value);
              return;
            }
          }
        }
      } catch {
        /* a frame that cannot be read is not an error: try the next one */
      }
      timer = window.setTimeout(() => void scan(), 250);
    };

    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' } },
          audio: false,
        });
        const video = videoRef.current;
        if (stopped || !video) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        video.srcObject = stream;
        await video.play();
        setState('scanning');
        void scan();
      } catch (error) {
        if (stopped) return;
        const denied =
          error instanceof DOMException &&
          (error.name === 'NotAllowedError' || error.name === 'SecurityError');
        setState(denied ? 'denied' : 'failed');
      }
    };
    void start();

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  if (state === 'denied' || state === 'failed') {
    return (
      <div className="flex flex-col items-center gap-3 py-8 text-center" role="alert">
        <div
          aria-hidden="true"
          className="flex size-14 items-center justify-center rounded-full bg-sunken text-muted"
        >
          <CameraOff size={24} strokeWidth={2} />
        </div>
        <p className="text-body text-ink-soft">
          {state === 'denied'
            ? 'Camera permission is off for this app. Allow the camera in your browser settings, or type the number instead.'
            : 'We could not start the camera. Type the number instead.'}
        </p>
        <Button variant="secondary" onClick={onGiveUp}>
          Type it instead
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3 pb-2">
      <div className="relative aspect-[4/3] overflow-hidden rounded-card bg-ink">
        <video
          ref={videoRef}
          muted
          playsInline
          aria-label="Camera preview"
          className="size-full object-cover"
        />
        <div
          aria-hidden="true"
          className="absolute inset-x-8 top-1/2 h-24 -translate-y-1/2 rounded-xl border-2 border-white/90 shadow-[0_0_0_100vmax_color-mix(in_srgb,var(--color-ink)_45%,transparent)]"
        />
        {state === 'starting' && (
          <div className="absolute inset-0 flex items-center justify-center text-white">
            <Spinner size={28} />
          </div>
        )}
      </div>
      <p className="text-center text-body text-ink-soft" role="status">
        {state === 'starting'
          ? 'Starting the camera'
          : 'Hold the barcode on the label inside the frame'}
      </p>
    </div>
  );
}

interface ScannerSheetProps extends Omit<ScannerViewProps, 'onGiveUp'> {
  open: boolean;
  title: string;
  onClose: () => void;
}

/** Scan a device label with the camera. Offer it only when `scannerSupported()` is true. */
export function ScannerSheet({ open, title, onClose, accept, onDetected }: ScannerSheetProps) {
  return (
    <Sheet open={open} onClose={onClose} title={title} testId="scanner-sheet">
      {open && <ScannerView accept={accept} onDetected={onDetected} onGiveUp={onClose} />}
    </Sheet>
  );
}
