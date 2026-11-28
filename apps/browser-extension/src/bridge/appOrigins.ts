declare const CINEROOM_PUBLIC_ORIGIN: string | null;

export const APP_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173"]);
if (CINEROOM_PUBLIC_ORIGIN) APP_ORIGINS.add(CINEROOM_PUBLIC_ORIGIN);
