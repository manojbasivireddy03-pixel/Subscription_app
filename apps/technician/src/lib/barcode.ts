/**
 * Minimal typing for the Shape Detection API's BarcodeDetector, which TypeScript's DOM
 * library does not include. Available in Chrome on Android; absent in most desktop browsers.
 */
interface DetectedBarcode {
  rawValue: string;
}

export interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}

interface BarcodeDetectorCtor {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
}

const LABEL_FORMATS = [
  'code_128',
  'code_39',
  'code_93',
  'codabar',
  'ean_13',
  'itf',
  'qr_code',
  'data_matrix',
];

function detectorCtor(): BarcodeDetectorCtor | undefined {
  return (globalThis as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
}

/** Scanning needs both the detector and a camera stream. */
export function scannerSupported(): boolean {
  return detectorCtor() !== undefined && Boolean(navigator.mediaDevices?.getUserMedia);
}

export function createBarcodeDetector(): BarcodeDetectorLike | null {
  const Ctor = detectorCtor();
  if (!Ctor) return null;
  try {
    return new Ctor({ formats: LABEL_FORMATS });
  } catch {
    try {
      return new Ctor();
    } catch {
      return null;
    }
  }
}
