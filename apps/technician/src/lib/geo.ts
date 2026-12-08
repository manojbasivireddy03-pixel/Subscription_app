export interface PhonePosition {
  lat: number;
  lng: number;
  accuracyMetres: number;
}

export type PositionResult =
  | { ok: true; position: PhonePosition }
  | { ok: false; reason: 'unsupported' | 'denied' | 'unavailable' };

/**
 * One reading of the phone's position. Never rejects: a refusal is a normal outcome
 * (the location check then runs on the device's own fix).
 */
export function getPhonePosition(timeoutMs: number = 12_000): Promise<PositionResult> {
  return new Promise((resolve) => {
    if (!('geolocation' in navigator)) {
      resolve({ ok: false, reason: 'unsupported' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve({
          ok: true,
          position: {
            lat: pos.coords.latitude,
            lng: pos.coords.longitude,
            accuracyMetres: Math.max(0, pos.coords.accuracy),
          },
        }),
      (err) =>
        resolve({
          ok: false,
          reason: err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable',
        }),
      { enableHighAccuracy: true, timeout: timeoutMs, maximumAge: 15_000 },
    );
  });
}
