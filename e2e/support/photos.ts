import sharp from 'sharp';

/** What Playwright's `setInputFiles` takes for an in-memory file. */
export interface PhotoFile {
  name: string;
  mimeType: string;
  buffer: Buffer;
}

const cache = new Map<string, Promise<PhotoFile>>();

/** A stable hue per label, so each photo slot gets its own recognisable picture. */
function hueOf(label: string): number {
  let hash = 0;
  for (const char of label) hash = (hash * 31 + char.charCodeAt(0)) % 360;
  return hash;
}

async function render(label: string): Promise<PhotoFile> {
  const hue = hueOf(label);
  const caption = label.replace(/_/g, ' ').toLowerCase();
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
      <defs>
        <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stop-color="hsl(${hue}, 45%, 78%)"/>
          <stop offset="1" stop-color="hsl(${hue}, 40%, 58%)"/>
        </linearGradient>
      </defs>
      <rect width="800" height="600" fill="url(#sky)"/>
      <rect y="430" width="800" height="170" fill="hsl(${hue}, 18%, 30%)"/>
      <rect x="250" y="210" width="300" height="190" rx="18" fill="hsl(${hue}, 12%, 16%)"/>
      <rect x="275" y="235" width="250" height="60" rx="8" fill="hsl(${hue}, 30%, 88%)"/>
      <circle cx="300" cy="350" r="14" fill="hsl(140, 60%, 50%)"/>
      <circle cx="345" cy="350" r="14" fill="hsl(40, 85%, 55%)"/>
      <text x="400" y="520" text-anchor="middle" font-family="sans-serif" font-size="36"
        font-weight="700" fill="white">${caption}</text>
    </svg>`;
  const buffer = await sharp(Buffer.from(svg)).jpeg({ quality: 80 }).toBuffer();
  return { name: `${label.toLowerCase()}.jpg`, mimeType: 'image/jpeg', buffer };
}

/**
 * A small valid JPEG generated at runtime (no files in the repo, nothing downloaded):
 * a drawn "device on a vehicle" with the label as its caption.
 */
export function photoFixture(label: string): Promise<PhotoFile> {
  let photo = cache.get(label);
  if (!photo) {
    photo = render(label);
    cache.set(label, photo);
  }
  return photo;
}
