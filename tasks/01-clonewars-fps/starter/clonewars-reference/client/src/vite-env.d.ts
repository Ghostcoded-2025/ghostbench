/// <reference types="vite/client" />

declare module '*.PNG' {
  const src: string;
  export default src;
}

interface ImportMetaEnv {
  readonly VITE_SERVER_URL: string;
  /** `auto` (default, websocket then polling), `websocket`, or `polling`. */
  readonly VITE_SOCKET_TRANSPORTS: string;
  readonly VITE_SUPABASE_URL: string;
  readonly VITE_SUPABASE_ANON_KEY: string;
  /** Canonical Clone Wars origin — used for auth email redirects (e.g. YOUR_CLONEWARS_APP_URL) */
  readonly VITE_CLONEWARS_APP_URL: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
