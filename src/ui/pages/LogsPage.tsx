import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { db } from '@/db';
import type { EventLevel } from '@/db/schema';
import { Badge } from '@/ui/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/ui/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/components/ui/select';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/components/ui/table';
import { formatDateTime } from '@/ui/lib/format';
import { label, STOP_REASON_LABEL } from '@/ui/lib/labels';

const LEVEL_LABEL: Record<EventLevel, string> = { info: 'Info', warn: 'Aviso', error: 'Error' };

export function LogsPage({ timezone }: { timezone: string }) {
  const [level, setLevel] = useState<EventLevel | 'all'>('all');
  const events = useLiveQuery(async () => {
    const recent = await db.events.orderBy('ts').reverse().limit(500).toArray();
    return level === 'all' ? recent : recent.filter((e) => e.level === level);
  }, [level]);
  const sessions = useLiveQuery(
    () => db.sessions.orderBy('plannedStart').reverse().limit(100).toArray(),
    [],
  );

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle className="text-base">Registro de eventos</CardTitle>
          <Select value={level} onValueChange={(v) => setLevel(v as EventLevel | 'all')}>
            <SelectTrigger className="w-36" aria-label="Nivel">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              <SelectItem value="info">Info</SelectItem>
              <SelectItem value="warn">Avisos</SelectItem>
              <SelectItem value="error">Errores</SelectItem>
            </SelectContent>
          </Select>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-40">Fecha</TableHead>
                <TableHead className="w-20">Nivel</TableHead>
                <TableHead className="w-48">Código</TableHead>
                <TableHead>Mensaje</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(events ?? []).map((e) => (
                <TableRow key={e.id}>
                  <TableCell className="tabular-nums">{formatDateTime(e.ts, timezone)}</TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        e.level === 'error'
                          ? 'destructive'
                          : e.level === 'warn'
                            ? 'secondary'
                            : 'outline'
                      }
                    >
                      {LEVEL_LABEL[e.level]}
                    </Badge>
                  </TableCell>
                  <TableCell className="font-mono text-xs">{e.code}</TableCell>
                  <TableCell className="whitespace-normal">{e.message}</TableCell>
                </TableRow>
              ))}
              {events?.length === 0 && (
                <TableRow>
                  <TableCell colSpan={4} className="text-muted-foreground">
                    Sin eventos.
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Historial de sesiones</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Planificada</TableHead>
                <TableHead>Inicio / fin</TableHead>
                <TableHead>Tipo</TableHead>
                <TableHead className="text-right">Acciones</TableHead>
                <TableHead className="text-right">Búsq. / perfiles</TableHead>
                <TableHead>Resultado</TableHead>
                <TableHead>Motivo</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(sessions ?? []).map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="tabular-nums">
                    {formatDateTime(s.plannedStart, timezone)}
                  </TableCell>
                  <TableCell className="tabular-nums">
                    {formatDateTime(s.startedAt, timezone)} – {formatDateTime(s.endedAt, timezone)}
                  </TableCell>
                  <TableCell>{s.kind === 'manual' ? 'Manual' : 'Programada'}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.doneActions}/{s.plannedActions}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {s.searches} / {s.profiles}
                  </TableCell>
                  <TableCell>{s.outcome}</TableCell>
                  <TableCell>{label(STOP_REASON_LABEL, s.stopReason)}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
