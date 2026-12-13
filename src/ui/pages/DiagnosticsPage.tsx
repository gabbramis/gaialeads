import { useLiveQuery } from 'dexie-react-hooks';
import { rampDay } from '@/core/scheduler';
import { CAPTURE_OPERATIONS } from '@/core/types';
import { db } from '@/db';
import { Badge } from '@/ui/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/components/ui/table';
import { SkippedCandidatesCard } from '@/ui/components/SkippedCandidatesCard';
import type { AppData } from '@/ui/hooks/useAppData';
import { formatDateTime, formatDuration, formatRelative } from '@/ui/lib/format';
import { label, OPERATION_LABEL, SESSION_STATUS_LABEL, STOP_REASON_LABEL } from '@/ui/lib/labels';

export function DiagnosticsPage({ data, now }: { data: AppData; now: number }) {
  const tz = data.settings.schedule.timezone;
  const stats = useLiveQuery(() => db.opStats.toArray(), []);
  const parseErrors = useLiveQuery(
    () => db.parseErrors.orderBy('ts').reverse().limit(50).toArray(),
    [],
  );
  const byOp = new Map((stats ?? []).map((s) => [s.operation, s]));
  const ks = data.state?.killSwitch;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Operaciones observadas</CardTitle>
          <CardDescription>
            Solo se guardan contadores y rutas de campos faltantes, nunca el contenido de las
            respuestas.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Operación</TableHead>
                <TableHead>Última captura</TableHead>
                <TableHead className="text-right">Éxitos</TableHead>
                <TableHead className="text-right">Errores de lectura</TableHead>
                <TableHead className="text-right">Errores HTTP</TableHead>
                <TableHead>Campos faltantes (último error)</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {CAPTURE_OPERATIONS.map((op) => {
                const s = byOp.get(op);
                const total = (s?.successes ?? 0) + (s?.parseFailures ?? 0);
                const failRate = total ? (s?.parseFailures ?? 0) / total : 0;
                return (
                  <TableRow key={op}>
                    <TableCell className="font-medium">{OPERATION_LABEL[op]}</TableCell>
                    <TableCell>
                      {s?.lastCapturedAt ? formatRelative(s.lastCapturedAt, now) : 'Nunca'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s?.successes ?? 0}</TableCell>
                    <TableCell className="text-right tabular-nums">
                      {s?.parseFailures ?? 0}
                      {failRate > 0.2 && (
                        <Badge variant="destructive" className="ml-2">
                          {Math.round(failRate * 100)}%
                        </Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{s?.httpErrors ?? 0}</TableCell>
                    <TableCell className="max-w-72 font-mono text-xs break-all whitespace-normal">
                      {s?.lastMissingPaths.length ? s.lastMissingPaths.join(', ') : '—'}
                    </TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Freno de seguridad</CardTitle>
            <CardDescription>
              1.º evento: pausa 6 h · 2.º: pausa 24 h · 3.º: se desactiva hasta reanudar a mano.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            <div>
              Nivel actual: <span className="font-medium">{ks?.level ?? 0}</span>
              {ks?.disabled && (
                <Badge variant="destructive" className="ml-2">
                  Desactivado
                </Badge>
              )}
              {ks?.pausedUntil && ks.pausedUntil > now && (
                <span className="text-muted-foreground">
                  {' '}
                  · pausa hasta {formatDateTime(ks.pausedUntil, tz)}
                </span>
              )}
            </div>
            <ul className="space-y-1">
              {(ks?.history ?? [])
                .slice()
                .reverse()
                .slice(0, 10)
                .map((h) => (
                  <li key={h.at} className="flex justify-between">
                    <span>{label(STOP_REASON_LABEL, h.reason)}</span>
                    <span className="text-muted-foreground tabular-nums">
                      nivel {h.level} · {formatDateTime(h.at, tz)}
                    </span>
                  </li>
                ))}
              {!ks?.history.length && (
                <li className="text-muted-foreground">Sin eventos de bloqueo.</li>
              )}
            </ul>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Estado interno</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1 text-sm">
            <div>Instalada: {formatDateTime(data.state?.installedAt, tz)}</div>
            <div>
              Rampa desde {data.state?.rampStart ?? '—'} (día{' '}
              {data.state ? rampDay(data.state.rampStart, data.today) : 1})
            </div>
            <div>Pestaña de Instagram administrada: {data.state?.managedTabId ?? 'ninguna'}</div>
            <div>
              Modo de pestaña: {data.settings.tabMode === 'window' ? 'ventana dedicada' : 'pestaña'}
            </div>
            <div>
              Sesión activa:{' '}
              {data.state?.activeSession
                ? `${data.state.activeSession.doneActions}/${data.state.activeSession.plannedActions} acciones, termina ${formatRelative(data.state.activeSession.deadline, now)}`
                : 'ninguna'}
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Plan del día ({data.today})</CardTitle>
          <CardDescription>
            {data.plan
              ? `Creado ${formatDateTime(data.plan.createdAt, tz)} · ${data.plan.dayOff ? 'día libre' : `${data.plan.sessions.length} sesiones`} · cupo ${data.plan.quota.searches}/${data.plan.quota.profiles}`
              : 'Sin plan'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Id</TableHead>
                <TableHead>Inicio</TableHead>
                <TableHead>Duración</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
                <TableHead>Estado</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(data.plan?.sessions ?? []).map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-mono text-xs">{s.id}</TableCell>
                  <TableCell className="tabular-nums">{formatDateTime(s.start, tz)}</TableCell>
                  <TableCell>{formatDuration(s.durationMs)}</TableCell>
                  <TableCell className="text-right tabular-nums">{s.plannedActions}</TableCell>
                  <TableCell>{SESSION_STATUS_LABEL[s.status]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <SkippedCandidatesCard tz={tz} />

      <Card>
        <CardHeader>
          <CardTitle>Últimos errores de lectura</CardTitle>
        </CardHeader>
        <CardContent>
          <ul className="space-y-1 text-sm">
            {(parseErrors ?? []).map((e) => (
              <li key={e.id} className="flex gap-3">
                <span className="text-muted-foreground w-36 shrink-0 tabular-nums">
                  {formatDateTime(e.ts, tz)}
                </span>
                <span className="w-32 shrink-0">{OPERATION_LABEL[e.operation]}</span>
                <span className="font-mono text-xs">{e.missingPaths.join(', ')}</span>
              </li>
            ))}
            {parseErrors?.length === 0 && <li className="text-muted-foreground">Sin errores.</li>}
          </ul>
        </CardContent>
      </Card>
    </div>
  );
}
