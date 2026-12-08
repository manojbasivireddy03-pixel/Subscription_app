/** Where the suite's server listens. Ports 4000, 5173 and 5174 belong to `npm run dev`. */
export const PORT = Number(process.env.E2E_PORT ?? 4300);
export const BASE_URL = `http://localhost:${PORT}`;
export const API_URL = `${BASE_URL}/api/v1`;
export const CONSOLE_URL = `${BASE_URL}/console`;

/** Seeded staff accounts (apps/api/README.md). */
export const STAFF_PASSWORD = 'demo1234';
export const STAFF = {
  sales: { email: 'sales@example.com', name: 'Meera Krishnan', role: 'Sales' },
  admin: { email: 'admin@example.com', name: 'Anjali Menon', role: 'Admin' },
} as const;
export type StaffKey = keyof typeof STAFF;

/** Seeded technicians. `imran` starts offline; `naveen` is the only one in Bengaluru. */
export const TECHNICIANS = {
  arun: { phone: '9000000001', name: 'Arun Kumar', city: 'Chennai' },
  karthik: { phone: '9000000002', name: 'Karthik Raja', city: 'Chennai' },
  imran: { phone: '9000000003', name: 'Imran Sheikh', city: 'Chennai' },
  naveen: { phone: '9000000004', name: 'Naveen Gowda', city: 'Bengaluru' },
} as const;
export type TechnicianKey = keyof typeof TECHNICIANS;

/** City centres the simulator places a device at; a phone here passes the location check. */
export const CITY_CENTRE = {
  Chennai: { latitude: 13.0827, longitude: 80.2707 },
  Bengaluru: { latitude: 12.9716, longitude: 77.5946 },
} as const;

/** Seeded tickets the specs work on. Each is changed by exactly one spec. */
export const SEEDED = {
  /** IN_PROGRESS, fuel-sensor plan, GPS steps 1 and 2 done. Arun. */
  fuelInstall: { id: 1000008, vehicle: 'TN18CF3409', tracker: '359990100001519' },
  /** ASSIGNED, stale service ticket whose tracker is offline. Arun. */
  staleService: { id: 1000003, vehicle: 'TN11BX6606', tracker: '359990200003506' },
  /** ASSIGNED, Non-AIS installation, nothing started. Arun. */
  untouchedInstall: { id: 1000009, vehicle: 'TN14DP2710' },
  /** IN_REVIEW, AIS-4G + relay installation. Karthik. */
  inReview: { id: 1000012, vehicle: 'TN21AK6612', tracker: '359990300002515' },
  /** IN_REVIEW, service with the tracker replaced. Karthik. Read by 07, decided by 09. */
  inReviewService: {
    id: 1000014,
    vehicle: 'TN09CA4101',
    removedTracker: '359990100001501',
    fittedTracker: '359990100002509',
  },
  /** OPEN, dashcam, Bengaluru, live offer for Naveen. */
  dashcamOffer: { id: 1000017, vehicle: 'KA03HX7714' },
} as const;

/** Devices from the seed that the specs fit or move. */
export const DEVICES = {
  arunAis: '359990100001014',
  arunNonAis: '359990200001013',
  arunFuelSensor: 'FS-000101',
  naveenDashcam: '359990400004015',
  warehouseAis: '359990100000016',
} as const;

/** Append the Luhn check digit to a 14-digit IMEI body, for devices the specs add themselves. */
export function completeImei(body14: string): string {
  let sum = 0;
  // The check digit will sit at the rightmost position, so the body's last digit is doubled.
  for (let index = 0; index < body14.length; index += 1) {
    let digit = Number(body14[body14.length - 1 - index]);
    if (index % 2 === 0) {
      digit *= 2;
      if (digit > 9) digit -= 9;
    }
    sum += digit;
  }
  return `${body14}${(10 - (sum % 10)) % 10}`;
}
