/// <reference types="vite/client" />
/// <reference types="vite-plugin-pwa/client" />

/** App version from package.json, injected by Vite. */
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  /** API origin when the app is not served from the same origin as the API. */
  readonly VITE_API_BASE_URL?: string;
  /** "true" parses every API response with its contract schema (slower; for development). */
  readonly VITE_VALIDATE_RESPONSES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
