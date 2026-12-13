import type { RunStatus } from '@/core/status';
import type { ExclusionReason, ScoreRule } from '@/core/scoring';
import type { StopReason } from '@/core/stopReasons';
import type { SkipReason } from '@/core/triage';
import type { CaptureOperation, LeadStatus, LeadTag } from '@/core/types';
import type { PlannedSessionStatus } from '@/core/scheduler';

export const LEAD_STATUS_LABEL: Record<LeadStatus, string> = {
  new: 'Nuevo',
  contacted: 'Contactado',
  replied: 'Respondió',
  discarded: 'Descartado',
  won: 'Ganado',
};

export const TAG_LABEL: Record<LeadTag, string> = {
  web: 'Sin web',
  redes: 'Redes flojas',
};

export const RUN_STATUS_LABEL: Record<RunStatus, string> = {
  running: 'En ejecución',
  idle: 'En espera',
  paused: 'En pausa',
  blocked: 'Bloqueado',
};

export const EXCLUSION_LABEL: Record<ExclusionReason, string> = {
  private: 'Cuenta privada',
  verified: 'Cuenta verificada',
  followers_below_min: 'Pocos seguidores',
  followers_above_max: 'Demasiados seguidores',
  exclude_keyword: 'Palabra excluida',
  no_uruguay_signal: 'Sin señal de Uruguay',
  inactive: 'Inactiva',
  not_business: 'No es comercio',
  below_min_score: 'Puntaje bajo',
};

export const SKIP_LABEL: Record<SkipReason, string> = {
  already_known: 'Ya conocida',
  verified: 'Verificada',
  private: 'Privada',
  exclude_keyword: 'Palabra excluida',
  followers_out_of_range: 'Seguidores fuera de rango',
  no_keyword_no_uruguay: 'Sin rubro ni Uruguay',
};

export const SCORE_RULE_LABEL: Record<ScoreRule, string> = {
  uruguaySignal: 'Señal de Uruguay',
  keywordMatch: 'Rubro coincide',
  followersInRange: 'Seguidores en rango',
  followersSweetSpot: 'Seguidores 500–5000',
  businessOrCategory: 'Cuenta comercial / categoría',
  activeWithin30Days: 'Activa (30 días)',
  activeWithin60Days: 'Activa (60 días)',
  contactFound: 'WhatsApp o teléfono',
  noRealWebsite: 'Sin sitio web propio',
  weakSocialPresence: 'Presencia en redes floja',
  chainPenalty: 'Cadena / franquicia',
};

export const STOP_REASON_LABEL: Record<StopReason, string> = {
  actions_done: 'Acciones completadas',
  session_time_up: 'Tiempo de sesión agotado',
  quota_reached: 'Cupo diario alcanzado',
  no_queries_available: 'Sin búsquedas disponibles',
  user_paused: 'Pausado por el usuario',
  user_stopped: 'Detenida por el usuario',
  outside_window: 'Fuera del horario',
  killswitch_active: 'Freno de seguridad activo',
  tab_unavailable: 'Pestaña de Instagram no disponible',
  driver_error: 'Errores repetidos al manejar la página',
  interrupted: 'Interrumpida',
  demo_mode: 'Modo demo',
  blocked_http: 'Respuesta HTTP de error',
  graphql_errors: 'Errores de GraphQL',
  login_required: 'Sesión de Instagram cerrada',
  challenge: 'Verificación de Instagram',
  action_blocked_dialog: 'Aviso de acción bloqueada',
  zero_results_streak: 'Búsquedas sin resultados seguidas',
  parse_failure_rate: 'Demasiados errores de lectura',
};

export const SESSION_STATUS_LABEL: Record<PlannedSessionStatus, string> = {
  planned: 'Planificada',
  running: 'En curso',
  done: 'Hecha',
  skipped: 'Salteada',
  interrupted: 'Interrumpida',
};

export const OPERATION_LABEL: Record<CaptureOperation, string> = {
  search: 'Búsqueda',
  profile: 'Perfil',
  chaining: 'Cuentas similares',
  timeline: 'Publicaciones',
};

export function label<K extends string>(
  map: Record<K, string>,
  key: string | null | undefined,
): string {
  if (key === null || key === undefined) return '—';
  return (map as Record<string, string>)[key] ?? key;
}
