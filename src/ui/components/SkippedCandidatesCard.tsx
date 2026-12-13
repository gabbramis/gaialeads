import { useLiveQuery } from 'dexie-react-hooks';
import { ExternalLink } from 'lucide-react';
import { useMemo, useState } from 'react';
import { db } from '@/db';
import { Badge } from '@/ui/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';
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
import { formatDateTime, instagramUrl } from '@/ui/lib/format';
import { SKIP_LABEL } from '@/ui/lib/labels';
import {
  candidateOrigin,
  countSkippedByReason,
  EMPTY_SKIPPED_FILTERS,
  filterSkipped,
  REVIEWABLE_SKIP_REASONS,
  type SkippedFilters,
} from '@/ui/lib/skippedCandidates';

/** Rows rendered at once; the rest stay reachable through the filters. */
const MAX_ROWS = 200;

/**
 * Accounts that showed up in searches or similar-account lists but were never opened because
 * triage skipped them. Meant for spotting leads the triage rules are missing.
 */
export function SkippedCandidatesCard({ tz }: { tz: string }) {
  const [filters, setFilters] = useState<SkippedFilters>(EMPTY_SKIPPED_FILTERS);
  const data = useLiveQuery(async () => {
    const skipped = await db.candidates.where('triage').equals('skipped').toArray();
    const fromPks = [
      ...new Set(skipped.flatMap((c) => (c.source.fromPk ? [c.source.fromPk] : []))),
    ];
    const [leads, candidates] = await Promise.all([
      db.leads.bulkGet(fromPks),
      db.candidates.bulkGet(fromPks),
    ]);
    const usernameByPk = new Map<string, string>();
    fromPks.forEach((pk, i) => {
      const username = leads[i]?.username ?? candidates[i]?.username;
      if (username) usernameByPk.set(pk, username);
    });
    return { skipped, usernameByPk };
  }, []);

  const counts = useMemo(() => countSkippedByReason(data?.skipped ?? []), [data]);
  const rows = useMemo(() => filterSkipped(data?.skipped ?? [], filters), [data, filters]);
  const reviewable = REVIEWABLE_SKIP_REASONS.reduce((sum, r) => sum + counts[r], 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Candidatas descartadas sin abrir</CardTitle>
        <CardDescription>
          Cuentas que aparecieron en búsquedas o en cuentas similares y el filtro previo descartó
          sin abrir el perfil. Revisalas para ver si se están perdiendo leads. No se muestran las{' '}
          {counts.already_known} que ya estaban en la base.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="skipped-reason">Motivo</Label>
            <Select
              value={filters.reason}
              onValueChange={(v) =>
                setFilters((f) => ({ ...f, reason: v as SkippedFilters['reason'] }))
              }
            >
              <SelectTrigger id="skipped-reason" className="w-64">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todos ({reviewable})</SelectItem>
                {REVIEWABLE_SKIP_REASONS.map((r) => (
                  <SelectItem key={r} value={r}>
                    {SKIP_LABEL[r]} ({counts[r]})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="skipped-text">Buscar</Label>
            <Input
              id="skipped-text"
              className="w-64"
              placeholder="Usuario, nombre o búsqueda"
              value={filters.text}
              onChange={(e) => setFilters((f) => ({ ...f, text: e.target.value }))}
            />
          </div>
          <div className="text-muted-foreground pb-2 text-sm">
            {rows.length > MAX_ROWS
              ? `Mostrando ${MAX_ROWS} de ${rows.length}`
              : `${rows.length} resultados`}
          </div>
        </div>

        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Cuenta</TableHead>
              <TableHead>Motivo</TableHead>
              <TableHead>Contexto</TableHead>
              <TableHead>Origen</TableHead>
              <TableHead>Vista</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.slice(0, MAX_ROWS).map((c) => (
              <TableRow key={c.pk}>
                <TableCell>
                  <a
                    href={instagramUrl(c.username)}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="inline-flex items-center gap-1 font-medium hover:underline"
                  >
                    @{c.username}
                    <ExternalLink className="size-3" />
                  </a>
                  {c.fullName && (
                    <div className="text-muted-foreground max-w-64 truncate text-xs">
                      {c.fullName}
                    </div>
                  )}
                </TableCell>
                <TableCell>
                  <Badge variant="outline">{c.skipReason ? SKIP_LABEL[c.skipReason] : '—'}</Badge>
                </TableCell>
                <TableCell className="text-muted-foreground max-w-48 truncate text-xs">
                  {c.socialContext ?? '—'}
                </TableCell>
                <TableCell className="max-w-56 truncate text-xs">
                  {candidateOrigin(c.source, data?.usernameByPk ?? new Map())}
                </TableCell>
                <TableCell className="tabular-nums">{formatDateTime(c.seenAt, tz)}</TableCell>
              </TableRow>
            ))}
            {data && rows.length === 0 && (
              <TableRow>
                <TableCell colSpan={5} className="text-muted-foreground text-center">
                  No hay candidatas descartadas con estos filtros.
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  );
}
