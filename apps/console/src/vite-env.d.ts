/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** "true" makes the API client parse every response with its contract schema (dev aid). */
  readonly VITE_VALIDATE_RESPONSES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
