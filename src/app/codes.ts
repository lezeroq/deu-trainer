// Every code the app returns, listed once (Decision 6 of docs/design/plans/2026-12-05-phase-4-app-layer.md): each is
// a key of the interface strings in src/i18n/, which ui turns into text in the learner's language. The app never
// returns text and never reads the interface language; the values a message needs travel with it as data
// (tools/app/codes.test.ts holds every code to the keys).
export const CODES = ["error.load"] as const;

export type Code = (typeof CODES)[number];

// A short message at the bottom of the screen (app.js's toast). One with a button (app.js's `action`) names what
// it undoes in `undo` and stays longer (shell.ts); the toasts with one come with "I know this" and "Learn again".
export type Toast = { code: "error.load"; undo?: undefined };
