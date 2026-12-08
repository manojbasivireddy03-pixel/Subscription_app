import type { Readable } from 'node:stream';

/** Where photo bytes live. Local disk today; an S3-style bucket later. */
export interface FileStorage {
  put(key: string, bytes: Buffer): Promise<void>;
  /** Null when nothing is stored under the key. */
  read(key: string): Promise<Readable | null>;
  delete(key: string): Promise<void>;
}
