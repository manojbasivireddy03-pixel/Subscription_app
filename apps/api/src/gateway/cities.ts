export interface CityCentre {
  lat: number;
  lng: number;
  label: string;
}

export const DEFAULT_CITY = 'Chennai';

/** Where a simulated device reports its GPS fix until the demo controls move it. */
const CITY_CENTRES: Record<string, CityCentre> = {
  chennai: { lat: 13.0827, lng: 80.2707, label: 'Chennai, Tamil Nadu' },
  bengaluru: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru, Karnataka' },
  bangalore: { lat: 12.9716, lng: 77.5946, label: 'Bengaluru, Karnataka' },
  coimbatore: { lat: 11.0168, lng: 76.9558, label: 'Coimbatore, Tamil Nadu' },
  madurai: { lat: 9.9252, lng: 78.1198, label: 'Madurai, Tamil Nadu' },
  hyderabad: { lat: 17.385, lng: 78.4867, label: 'Hyderabad, Telangana' },
  mumbai: { lat: 19.076, lng: 72.8777, label: 'Mumbai, Maharashtra' },
  pune: { lat: 18.5204, lng: 73.8567, label: 'Pune, Maharashtra' },
  delhi: { lat: 28.6139, lng: 77.209, label: 'Delhi' },
  'new delhi': { lat: 28.6139, lng: 77.209, label: 'Delhi' },
  kolkata: { lat: 22.5726, lng: 88.3639, label: 'Kolkata, West Bengal' },
  ahmedabad: { lat: 23.0225, lng: 72.5714, label: 'Ahmedabad, Gujarat' },
  kochi: { lat: 9.9312, lng: 76.2673, label: 'Kochi, Kerala' },
};

export function cityCentre(city: string | null | undefined): CityCentre {
  const known = CITY_CENTRES[(city ?? '').trim().toLowerCase()];
  return known ?? CITY_CENTRES.chennai!;
}
