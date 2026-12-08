import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { isApiPath } from './core/error-handler';
import { REPO_ROOT } from './paths';

const CONSOLE_PREFIX = '/console/';

export interface StaticApps {
  /** Answer a GET that matched no route or file. Returns false to let the caller send a 404. */
  fallback(urlPath: string, reply: FastifyReply): Promise<boolean>;
}

interface BuiltApp {
  name: string;
  dist: string;
}

/** Where the built frontends live. Overridable so tests can point at a temporary folder. */
export interface StaticRoots {
  technician: string;
  console: string;
}

export const DEFAULT_STATIC_ROOTS: StaticRoots = {
  technician: path.join(REPO_ROOT, 'apps', 'technician', 'dist'),
  console: path.join(REPO_ROOT, 'apps', 'console', 'dist'),
};

function builtApp(name: string, dist: string): BuiltApp | null {
  return existsSync(path.join(dist, 'index.html')) ? { name, dist } : null;
}

/** Hashed build assets never change; everything else (index.html, service worker) is revalidated. */
function setCacheHeaders(reply: FastifyReply, filePath: string): void {
  const hashed = filePath.includes(`${path.sep}assets${path.sep}`);
  reply.header('Cache-Control', hashed ? 'public, max-age=31536000, immutable' : 'no-cache');
}

async function sendIndex(app: BuiltApp, reply: FastifyReply): Promise<true> {
  const html = await readFile(path.join(app.dist, 'index.html'));
  await reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').send(html);
  return true;
}

/** Nothing under `/api` is a file, and source maps are for developers, not for the public. */
const isServable = (urlPath: string): boolean => !isApiPath(urlPath) && !urlPath.endsWith('.map');

/** A path whose last segment has an extension is a missing file, not a client-side route. */
const looksLikeFile = (urlPath: string): boolean => /\.[a-z0-9]+$/i.test(urlPath);

/**
 * Serve the built frontends from this process: the technician PWA at `/` and the console at
 * `/console/`, each falling back to its index.html for client-side routes. A missing dist
 * folder is skipped with a warning, and nothing here ever answers for `/api`.
 */
export async function registerStaticApps(
  app: FastifyInstance,
  roots: StaticRoots = DEFAULT_STATIC_ROOTS,
): Promise<StaticApps> {
  const technician = builtApp('technician', roots.technician);
  const console_ = builtApp('console', roots.console);
  for (const [name, found] of [
    ['technician', technician],
    ['console', console_],
  ] as const) {
    if (!found) app.log.warn(`SERVE_STATIC is on but the ${name} build is missing; skipping it`);
  }

  const shared = { setHeaders: setCacheHeaders, allowedPath: isServable };
  if (console_) {
    await app.register(fastifyStatic, {
      ...shared,
      root: console_.dist,
      prefix: CONSOLE_PREFIX,
      decorateReply: false,
    });
  }
  if (technician) {
    await app.register(fastifyStatic, {
      ...shared,
      root: technician.dist,
      prefix: '/',
      decorateReply: false,
    });
  }

  return {
    async fallback(urlPath, reply) {
      if (isApiPath(urlPath) || looksLikeFile(urlPath)) return false;
      if (urlPath === CONSOLE_PREFIX.slice(0, -1)) {
        await reply.redirect(CONSOLE_PREFIX);
        return true;
      }
      if (urlPath.startsWith(CONSOLE_PREFIX)) {
        return console_ ? sendIndex(console_, reply) : false;
      }
      return technician ? sendIndex(technician, reply) : false;
    },
  };
}
