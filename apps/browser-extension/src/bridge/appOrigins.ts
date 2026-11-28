declare const CINEROOM_PUBLIC_ORIGINS: string[];

export const APP_ORIGINS = new Set(["http://localhost:5173", "http://127.0.0.1:5173", ...CINEROOM_PUBLIC_ORIGINS]);
