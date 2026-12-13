import { useLiveQuery } from 'dexie-react-hooks';
import { CalendarClock, CirclePause, Play, Rocket, Square } from 'lucide-react';
import { rampDay } from '@/core/scheduler';
import { LEAD_STATUSES } from '@/core/types';
import { db } from '@/db';
import { HARD_CAPS } from '@/settings/schema';
import { QuotaBar } from '@/ui/components/QuotaBar';
import { StatusBanner } from '@/ui/components/StatusBanner';
import { StatusPill } from '@/ui/components/StatusPill';
import { useCommand } from '@/ui/components/useCommand';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/components/ui/table';
import type { AppData } from '@/ui/hooks/useAppData';
import {
  formatDateTime,
  formatDuration,
  formatNumber,
  formatRelative,
  formatTime,
} from '@/ui/lib/format';
import { LEAD_STATUS_LABEL, label, SESSION_STATUS_LABEL, STOP_REASON_LABEL } from '@/ui/lib/labels';

export function OverviewPage({ data, now }: { data: AppData; now: number }) {
  const { run, pending, error } = useCommand();
  const tz = data.settings.schedule.timezone;
  const stats = useLiveQuery(async () => {
    const leads = await db.leads.toArray();
    const qualified = leads.filter((l) => l.qualified);
    const byStatus = Object.fromEntries(
      LEAD_STATUSES.map((s) => [s, qualified.filter((l) => l.status === s).length]),
    );
    return {
      searches: await db.queries.count(),
      candidates: await db.candidates.count(),
      opened: leads.length,
      qualified: qualified.length,
      byStatus,
      recentSessions: await db.sessions.orderBy('plannedStart').reverse().limit(6).toArray(),
    };
  });
  const sessions = data.plan?.sessions ?? [];
  const next = sessions
    .filter((s) => s.status === 'planned' && s.start > now)
    .sort((a, b) => a.start - b.start)[0];
  const quota = data.quota;
  const plannedSearches = quota?.plannedSearches ?? data.plan?.quota.searches ?? 0;
  const plannedProfiles = quota?.plannedProfiles ?? data.plan?.quota.profiles ?? 0;
  const status = data.status.status;
  const day = data.state ? rampDay(data.state.rampStart, data.today) : 1;

  const funnel = stats
    ? [
        { label: 'Búsquedas', value: stats.searches },
        { label: 'Candidatas', value: stats.candidates },
        { label: 'Perfiles abiertos', value: stats.opened },
        { label: 'Calificadas', value: stats.qualified },
      ]
    : [];
  const funnelMax = Math.max(1, ...funnel.map((f) => f.value));

  return (
    <div className="space-y-6">
      <StatusBanner
        status={data.status}
        killSwitch={data.state?.killSwitch ?? null}
        onResume={() => void run({ type: 'resume' })}
      />
      {error && <p className="text-destructive text-sm">{error}</p>}

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardDescription>Estado</CardDescription>
            <CardTitle>
              <StatusPill status={status} />
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            {status === 'paused' || status === 'blocked' ? (
              <Button size="sm" disabled={pending} onClick={() => void run({ type: 'resume' })}>
                <Play /> Reanudar
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                disabled={pending}
                onClick={() => void run({ type: 'pause' })}
              >
                <CirclePause /> Pausar
              </Button>
            )}
            {status === 'running' ? (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending}
                onClick={() => void run({ type: 'stopSession' })}
              >
                <Square /> Detener la sesión
              </Button>
            ) : (
              <Button
                size="sm"
                variant="secondary"
                disabled={pending || status !== 'idle'}
                onClick={() => void run({ type: 'runNow' })}
              >
                <Rocket /> Ejecutar una sesión ahora
              </Button>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Cupo de hoy · día {day} de la rampa</CardDescription>
            <CardTitle className="text-base">
              {data.plan?.dayOff ? 'Hoy es día libre' : 'Uso del día'}
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <QuotaBar
              label="Búsquedas"
              used={quota?.searches ?? 0}
              planned={plannedSearches}
              cap={HARD_CAPS.searches}
            />
            <QuotaBar
              label="Perfiles"
              used={quota?.profiles ?? 0}
              planned={plannedProfiles}
              cap={HARD_CAPS.profiles}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardDescription>Próxima sesión</CardDescription>
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarClock className="size-4" />
              {next
                ? `${formatTime(next.start, tz)} (${formatRelative(next.start, now)})`
                : 'Ninguna más hoy'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-muted-foreground space-y-1 text-sm">
            <p>
              Horario permitido {data.settings.schedule.windowStart}–
              {data.settings.schedule.windowEnd} ({tz})
            </p>
            {next && (
              <p>
                {formatDuration(next.durationMs)} · hasta {next.plannedActions} acciones
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Embudo</CardTitle>
            <CardDescription>Desde la instalación</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {funnel.map((f) => (
              <div key={f.label} className="space-y-1">
                <div className="flex justify-between text-sm">
                  <span>{f.label}</span>
                  <span className="font-medium tabular-nums">{formatNumber(f.value)}</span>
                </div>
                <div className="bg-muted h-2 rounded-full">
                  <div
                    className="bg-primary h-2 rounded-full"
                    style={{ width: `${(f.value / funnelMax) * 100}%` }}
                  />
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Leads calificados por estado</CardTitle>
            <CardDescription>
              Los cambios de estado los hacés vos en la tabla de leads
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {LEAD_STATUSES.map((s) => (
              <a
                key={s}
                href={`#/leads?status=${s}`}
                className="hover:bg-accent rounded-lg border p-3 transition-colors"
              >
                <div className="text-muted-foreground text-xs">{LEAD_STATUS_LABEL[s]}</div>
                <div className="text-2xl font-semibold tabular-nums">{stats?.byStatus[s] ?? 0}</div>
              </a>
            ))}
          </CardContent>
        </Card>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Plan de hoy</CardTitle>
            <CardDescription>
              {data.plan
                ? `${data.plan.sessions.length} sesiones · cupo ${data.plan.quota.searches} búsquedas / ${data.plan.quota.profiles} perfiles`
                : 'Todavía no hay plan para hoy'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {sessions.length === 0 ? (
              <p className="text-muted-foreground text-sm">
                {data.plan?.dayOff ? 'Día libre: no hay sesiones.' : 'Sin sesiones planificadas.'}
              </p>
            ) : (
              <ul className="space-y-2">
                {sessions.map((s) => (
                  <li key={s.id} className="flex items-center justify-between text-sm">
                    <span className="tabular-nums">
                      {formatTime(s.start, tz)} · {formatDuration(s.durationMs)}
                      {s.kind === 'manual' && ' · manual'}
                    </span>
                    <Badge variant={s.status === 'planned' ? 'outline' : 'secondary'}>
                      {SESSION_STATUS_LABEL[s.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-base">Últimas sesiones</CardTitle>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Inicio</TableHead>
                  <TableHead className="text-right">Acciones</TableHead>
                  <TableHead>Motivo de fin</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(stats?.recentSessions ?? []).map((s) => (
                  <TableRow key={s.id}>
                    <TableCell className="tabular-nums">
                      {formatDateTime(s.startedAt ?? s.plannedStart, tz)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {s.doneActions}/{s.plannedActions}
                    </TableCell>
                    <TableCell>{label(STOP_REASON_LABEL, s.stopReason)}</TableCell>
                  </TableRow>
                ))}
                {stats?.recentSessions.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={3} className="text-muted-foreground">
                      Todavía no hubo sesiones.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
