import {
  flexRender,
  getCoreRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type RowSelectionState,
  type SortingState,
} from '@tanstack/react-table';
import { useLiveQuery } from 'dexie-react-hooks';
import { ArrowUpDown, ChevronDown, ChevronRight, Copy, Download, ExternalLink } from 'lucide-react';
import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { LEAD_STATUSES, type LeadStatus, type LeadTag } from '@/core/types';
import { db } from '@/db';
import { leadArea } from '@/db/leadRecord';
import { setLeadStatus } from '@/db/repos/leads';
import type { LeadRecord } from '@/db/schema';
import { copyToClipboard, LeadDetails } from '@/ui/components/LeadDetails';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Checkbox } from '@/ui/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/ui/components/ui/dropdown-menu';
import { Input } from '@/ui/components/ui/input';
import { Label } from '@/ui/components/ui/label';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/ui/components/ui/select';
import { Switch } from '@/ui/components/ui/switch';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/ui/components/ui/table';
import { downloadText, timestampForFile } from '@/ui/lib/download';
import { formatCompact, formatPhone, formatRelative, instagramUrl } from '@/ui/lib/format';
import {
  distinctAreas,
  EMPTY_FILTERS,
  filterLeads,
  leadsToCsv,
  type LeadFilters,
} from '@/ui/lib/leadFilters';
import { LEAD_STATUS_LABEL, TAG_LABEL } from '@/ui/lib/labels';
import { cn } from '@/ui/lib/utils';

function scoreClass(score: number): string {
  if (score >= 75) return 'bg-success/15 text-success border-success/30';
  if (score >= 50) return 'bg-warning/15 border-warning/40';
  return '';
}

function SortHeader({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-brand -ml-2 h-8 text-[0.6875rem] tracking-[0.18em] uppercase"
      onClick={onClick}
    >
      {label} <ArrowUpDown className="size-3" />
    </Button>
  );
}

const numberOrNull = (v: string): number | null =>
  v.trim() === '' || Number.isNaN(Number(v)) ? null : Number(v);

export function LeadsPage({ initialStatus }: { initialStatus: LeadStatus | null }) {
  const leads = useLiveQuery(() => db.leads.toArray(), []);
  const [filters, setFilters] = useState<LeadFilters>({
    ...EMPTY_FILTERS,
    status: initialStatus ?? 'all',
  });
  const [sorting, setSorting] = useState<SortingState>([{ id: 'score', desc: true }]);
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({});
  const [expanded, setExpanded] = useState<ExpandedState>({});
  const update = (patch: Partial<LeadFilters>) => setFilters((f) => ({ ...f, ...patch }));
  // Width of the visible table area, so expanded details stay in view when the table scrolls.
  const tableBoxRef = useRef<HTMLDivElement>(null);
  const [boxWidth, setBoxWidth] = useState<number | undefined>(undefined);
  useEffect(() => {
    const el = tableBoxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBoxWidth(el.clientWidth));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const filtered = useMemo(() => filterLeads(leads ?? [], filters), [leads, filters]);
  const areas = useMemo(() => distinctAreas(leads ?? []), [leads]);

  const columns = useMemo<ColumnDef<LeadRecord>[]>(
    () => [
      {
        id: 'select',
        header: ({ table }) => (
          <Checkbox
            aria-label="Seleccionar página"
            checked={
              table.getIsAllPageRowsSelected() ||
              (table.getIsSomePageRowsSelected() && 'indeterminate')
            }
            onCheckedChange={(v) => table.toggleAllPageRowsSelected(Boolean(v))}
          />
        ),
        cell: ({ row }) => (
          <Checkbox
            aria-label="Seleccionar fila"
            checked={row.getIsSelected()}
            onCheckedChange={(v) => row.toggleSelected(Boolean(v))}
          />
        ),
        enableSorting: false,
      },
      {
        id: 'expand',
        header: () => null,
        cell: ({ row }) => (
          <Button
            variant="ghost"
            size="icon"
            className="size-7"
            aria-label={row.getIsExpanded() ? 'Contraer' : 'Expandir'}
            onClick={row.getToggleExpandedHandler()}
          >
            {row.getIsExpanded() ? <ChevronDown /> : <ChevronRight />}
          </Button>
        ),
      },
      {
        id: 'account',
        accessorFn: (l) => l.username,
        header: ({ column }) => (
          <SortHeader label="Cuenta" onClick={() => column.toggleSorting()} />
        ),
        cell: ({ row }) => (
          <div className="max-w-64">
            <div className="truncate font-medium">@{row.original.username}</div>
            <div className="text-muted-foreground truncate text-xs">{row.original.fullName}</div>
          </div>
        ),
      },
      {
        id: 'score',
        accessorFn: (l) => l.score,
        header: ({ column }) => (
          <SortHeader label="Puntaje" onClick={() => column.toggleSorting()} />
        ),
        cell: ({ row }) => (
          <Badge variant="outline" className={cn('tabular-nums', scoreClass(row.original.score))}>
            {row.original.score}
          </Badge>
        ),
      },
      {
        id: 'status',
        accessorFn: (l) => l.status,
        header: 'Estado',
        cell: ({ row }) => (
          <Select
            value={row.original.status}
            onValueChange={(v) => void setLeadStatus([row.original.pk], v as LeadStatus)}
          >
            <SelectTrigger size="sm" className="w-32" aria-label="Estado">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {LEAD_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {LEAD_STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ),
      },
      {
        id: 'tags',
        header: 'Etiquetas',
        cell: ({ row }) => (
          <div className="flex gap-1">
            {row.original.tags.map((t) => (
              <Badge key={t} variant="secondary">
                {TAG_LABEL[t]}
              </Badge>
            ))}
            {!row.original.qualified && <Badge variant="outline">No calificado</Badge>}
          </div>
        ),
      },
      {
        id: 'followers',
        accessorFn: (l) => l.followers ?? -1,
        header: ({ column }) => (
          <SortHeader label="Seguidores" onClick={() => column.toggleSorting()} />
        ),
        cell: ({ row }) => (
          <span className="tabular-nums">{formatCompact(row.original.followers)}</span>
        ),
      },
      {
        id: 'area',
        accessorFn: (l) => leadArea(l),
        header: ({ column }) => <SortHeader label="Zona" onClick={() => column.toggleSorting()} />,
      },
      {
        id: 'whatsapp',
        header: 'WhatsApp',
        cell: ({ row }) => {
          const n = row.original.whatsapp[0];
          if (!n) return <span className="text-muted-foreground">—</span>;
          return (
            <span className="flex items-center gap-1 tabular-nums">
              {formatPhone(n)}
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                title="Copiar WhatsApp"
                onClick={() => copyToClipboard(n)}
              >
                <Copy className="size-3" />
              </Button>
            </span>
          );
        },
      },
      {
        id: 'activity',
        accessorFn: (l) => l.lastActivityAt ?? 0,
        header: ({ column }) => (
          <SortHeader label="Actividad" onClick={() => column.toggleSorting()} />
        ),
        cell: ({ row }) => formatRelative(row.original.lastActivityAt),
      },
      {
        id: 'firstSeen',
        accessorFn: (l) => l.firstSeenAt,
        header: ({ column }) => (
          <SortHeader label="Encontrado" onClick={() => column.toggleSorting()} />
        ),
        cell: ({ row }) => formatRelative(row.original.firstSeenAt),
      },
      {
        id: 'open',
        header: () => null,
        cell: ({ row }) => (
          <Button asChild variant="ghost" size="icon" className="size-7" title="Abrir en Instagram">
            <a href={instagramUrl(row.original.username)} target="_blank" rel="noreferrer noopener">
              <ExternalLink />
            </a>
          </Button>
        ),
      },
    ],
    [],
  );

  // eslint-disable-next-line react-hooks/incompatible-library -- TanStack Table v8 is not React Compiler aware; this component is not compiled.
  const table = useReactTable({
    data: filtered,
    columns,
    state: { sorting, rowSelection, expanded },
    getRowId: (l) => l.pk,
    onSortingChange: setSorting,
    onRowSelectionChange: setRowSelection,
    onExpandedChange: setExpanded,
    getRowCanExpand: () => true,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    initialState: { pagination: { pageSize: 50 } },
  });

  const selectedPks = Object.keys(rowSelection).filter((k) => rowSelection[k]);
  const exportRows = selectedPks.length ? filtered.filter((l) => rowSelection[l.pk]) : filtered;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1 space-y-1">
          <Label htmlFor="lead-search">Buscar</Label>
          <Input
            id="lead-search"
            placeholder="Usuario, nombre, bio o notas…"
            value={filters.text}
            onChange={(e) => update({ text: e.target.value })}
          />
        </div>
        <div className="space-y-1">
          <Label>Estado</Label>
          <Select
            value={filters.status}
            onValueChange={(v) => update({ status: v as LeadFilters['status'] })}
          >
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todos</SelectItem>
              {LEAD_STATUSES.map((s) => (
                <SelectItem key={s} value={s}>
                  {LEAD_STATUS_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Etiqueta</Label>
          <Select value={filters.tag} onValueChange={(v) => update({ tag: v as LeadTag | 'all' })}>
            <SelectTrigger className="w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              <SelectItem value="web">{TAG_LABEL.web}</SelectItem>
              <SelectItem value="redes">{TAG_LABEL.redes}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Zona</Label>
          <Select value={filters.area} onValueChange={(v) => update({ area: v })}>
            <SelectTrigger className="w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas</SelectItem>
              {areas.map((a) => (
                <SelectItem key={a} value={a}>
                  {a}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label>Puntaje</Label>
          <div className="flex gap-1">
            <Input
              className="w-20"
              type="number"
              placeholder="mín"
              aria-label="Puntaje mínimo"
              onChange={(e) => update({ scoreMin: numberOrNull(e.target.value) })}
            />
            <Input
              className="w-20"
              type="number"
              placeholder="máx"
              aria-label="Puntaje máximo"
              onChange={(e) => update({ scoreMax: numberOrNull(e.target.value) })}
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label>Seguidores</Label>
          <div className="flex gap-1">
            <Input
              className="w-24"
              type="number"
              placeholder="mín"
              aria-label="Seguidores mínimo"
              onChange={(e) => update({ followersMin: numberOrNull(e.target.value) })}
            />
            <Input
              className="w-24"
              type="number"
              placeholder="máx"
              aria-label="Seguidores máximo"
              onChange={(e) => update({ followersMax: numberOrNull(e.target.value) })}
            />
          </div>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <Switch
            checked={filters.includeUnqualified}
            onCheckedChange={(v) => update({ includeUnqualified: v })}
          />
          Mostrar no calificados
        </label>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-muted-foreground text-sm">
          {filtered.length} leads
          {selectedPks.length > 0 && ` · ${selectedPks.length} seleccionados`}
        </div>
        <div className="flex gap-2">
          {selectedPks.length > 0 && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="secondary">
                  Cambiar estado <ChevronDown />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent>
                {LEAD_STATUSES.map((s) => (
                  <DropdownMenuItem
                    key={s}
                    onSelect={() => {
                      void setLeadStatus(selectedPks, s);
                      setRowSelection({});
                    }}
                  >
                    {LEAD_STATUS_LABEL[s]}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline">
                <Download /> Exportar {selectedPks.length ? 'selección' : 'filtrados'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem
                onSelect={() =>
                  downloadText(
                    `gaia-leads-${timestampForFile()}.csv`,
                    '\uFEFF' + leadsToCsv(exportRows),
                    'text/csv;charset=utf-8',
                  )
                }
              >
                CSV
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  downloadText(
                    `gaia-leads-${timestampForFile()}.json`,
                    JSON.stringify(exportRows, null, 2),
                    'application/json',
                  )
                }
              >
                JSON
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      <div ref={tableBoxRef} className="rounded-lg border">
        <Table>
          <TableHeader>
            {table.getHeaderGroups().map((hg) => (
              <TableRow key={hg.id}>
                {hg.headers.map((h) => (
                  <TableHead key={h.id}>
                    {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                  </TableHead>
                ))}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.map((row) => (
              <Fragment key={row.id}>
                <TableRow data-state={row.getIsSelected() ? 'selected' : undefined}>
                  {row.getVisibleCells().map((cell) => (
                    <TableCell key={cell.id}>
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
                {row.getIsExpanded() && (
                  <TableRow className="bg-muted/30 hover:bg-muted/30">
                    <TableCell
                      colSpan={row.getVisibleCells().length}
                      className="p-0 whitespace-normal"
                    >
                      <div className="sticky left-0" style={{ width: boxWidth }}>
                        <LeadDetails lead={row.original} />
                      </div>
                    </TableCell>
                  </TableRow>
                )}
              </Fragment>
            ))}
            {table.getRowModel().rows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={columns.length}
                  className="text-muted-foreground h-24 text-center"
                >
                  {leads === undefined ? 'Cargando…' : 'No hay leads con estos filtros.'}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      <div className="flex items-center justify-end gap-2 text-sm">
        <span className="text-muted-foreground">
          Página {table.getState().pagination.pageIndex + 1} de {Math.max(1, table.getPageCount())}
        </span>
        <Button
          size="sm"
          variant="outline"
          disabled={!table.getCanPreviousPage()}
          onClick={() => table.previousPage()}
        >
          Anterior
        </Button>
        <Button
          size="sm"
          variant="outline"
          disabled={!table.getCanNextPage()}
          onClick={() => table.nextPage()}
        >
          Siguiente
        </Button>
      </div>
    </div>
  );
}
