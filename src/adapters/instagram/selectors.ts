/**
 * Every selector and UI text matcher for Instagram lives here. Roles, aria-labels and visible text
 * only (English and Spanish UIs), never hashed class names.
 * ASSUMPTION (2026-12-13): observed labels; verify with the manual QA checklist.
 */
export const SELECTORS = {
  /** aria-label of the Search icon in the left navigation. */
  searchNavLabels: ['Search', 'Buscar', 'Búsqueda'],
  /** aria-label or placeholder of the search box. */
  searchInputLabels: ['Search input', 'Search', 'Buscar', 'Busca', 'Entrada de búsqueda'],
  /** aria-label of the "similar accounts" toggle on a profile header. */
  similarAccountsLabels: [
    'Similar accounts',
    'Suggested for you',
    'Cuentas similares',
    'Sugerencias para ti',
    'Sugerencias',
    'Cuentas sugeridas',
  ],
  /** Markers that only exist when logged in (left nav). */
  loggedInNavLabels: ['Home', 'Inicio', 'Search', 'Buscar'],
  dialogSelector: '[role="dialog"], [role="alertdialog"]',
} as const;

export const URL_PATTERNS = {
  login: [/^\/accounts\/login/i, /^\/accounts\/emailsignup/i],
  challenge: [
    /^\/challenge\//i,
    /^\/accounts\/suspended/i,
    /^\/checkpoint/i,
    /^\/accounts\/disabled/i,
  ],
} as const;

/** Lower-case, accent-insensitive fragments of "action blocked" / "try again later" dialogs. */
export const BLOCKED_DIALOG_TEXTS = [
  'action blocked',
  'try again later',
  'we restrict certain activity',
  'we limit how often',
  'accion bloqueada',
  'vuelve a intentarlo mas tarde',
  'intentalo de nuevo mas tarde',
  'restringimos determinadas actividades',
  'limitamos la frecuencia',
] as const;

export const INSTAGRAM_EXPLORE_URL = 'https://www.instagram.com/explore/';
