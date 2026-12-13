import { Copy, ExternalLink } from 'lucide-react';
import { useState } from 'react';
import { setLeadNotes } from '@/db/repos/leads';
import type { LeadRecord } from '@/db/schema';
import { Badge } from '@/ui/components/ui/badge';
import { Button } from '@/ui/components/ui/button';
import { Label } from '@/ui/components/ui/label';
import { Textarea } from '@/ui/components/ui/textarea';
import { formatDateTime, formatPhone, formatRelative, instagramUrl } from '@/ui/lib/format';
import { EXCLUSION_LABEL, label, SCORE_RULE_LABEL } from '@/ui/lib/labels';

export function copyToClipboard(text: string): void {
  void navigator.clipboard?.writeText(text);
}

function ContactList({
  title,
  values,
  display,
}: {
  title: string;
  values: string[];
  display?: (v: string) => string;
}) {
  if (!values.length) return null;
  return (
    <div>
      <div className="text-muted-foreground text-xs">{title}</div>
      <ul className="space-y-1">
        {values.map((v) => (
          <li key={v} className="flex items-center gap-1 text-sm">
            <span className="tabular-nums">{display ? display(v) : v}</span>
            <Button
              variant="ghost"
              size="icon"
              className="size-6"
              title="Copiar"
              onClick={() => copyToClipboard(v)}
            >
              <Copy className="size-3" />
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function LeadDetails({ lead }: { lead: LeadRecord }) {
  const [notes, setNotes] = useState(lead.notes);
  const links = [lead.externalUrl, ...lead.bioLinks.map((l) => l.url)].filter((u): u is string =>
    Boolean(u),
  );
  return (
    <div className="grid gap-6 p-4 md:grid-cols-3">
      <div className="space-y-3">
        <div>
          <div className="text-muted-foreground text-xs">Biografía</div>
          <p className="text-sm whitespace-pre-wrap">{lead.biography || '—'}</p>
        </div>
        {links.length > 0 && (
          <div>
            <div className="text-muted-foreground text-xs">Enlaces</div>
            <ul className="space-y-1 text-sm">
              {[...new Set(links)].map((u) => (
                <li key={u} className="truncate">
                  <a
                    href={u}
                    target="_blank"
                    rel="noreferrer noopener"
                    className="underline underline-offset-2"
                  >
                    {u}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        )}
        <div className="text-muted-foreground space-y-0.5 text-xs">
          <div>Categoría: {lead.category || '—'}</div>
          <div>
            Origen:{' '}
            {lead.source.type === 'search'
              ? `búsqueda “${lead.source.query ?? ''}”`
              : `similares de ${lead.source.fromPk ?? '?'}`}
          </div>
          <div>Visto por primera vez: {formatDateTime(lead.firstSeenAt)}</div>
          <div>Última lectura: {formatDateTime(lead.lastFetchedAt)}</div>
          <div>Última actividad: {formatRelative(lead.lastActivityAt)}</div>
        </div>
        <Button asChild size="sm" variant="outline">
          <a href={instagramUrl(lead.username)} target="_blank" rel="noreferrer noopener">
            <ExternalLink /> Abrir en Instagram
          </a>
        </Button>
      </div>

      <div className="space-y-3">
        <ContactList title="WhatsApp" values={lead.whatsapp} display={formatPhone} />
        <ContactList title="Teléfonos" values={lead.phones} display={formatPhone} />
        <ContactList title="Emails" values={lead.emails} />
        {!lead.whatsapp.length && !lead.phones.length && !lead.emails.length && (
          <p className="text-muted-foreground text-sm">No se encontraron datos de contacto.</p>
        )}
        <div>
          <div className="text-muted-foreground text-xs">Señales de Uruguay</div>
          <div className="mt-1 flex flex-wrap gap-1">
            {lead.uruguaySignals.length ? (
              lead.uruguaySignals.map((s) => (
                <Badge key={s} variant="outline">
                  {s}
                </Badge>
              ))
            ) : (
              <span className="text-sm">—</span>
            )}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div>
          <div className="text-muted-foreground text-xs">Desglose del puntaje</div>
          <ul className="mt-1 space-y-1 text-sm">
            {lead.scoreBreakdown.map((b) => (
              <li key={b.rule} className="flex justify-between gap-2">
                <span>
                  {label(SCORE_RULE_LABEL, b.rule)}
                  {b.detail && <span className="text-muted-foreground"> · {b.detail}</span>}
                </span>
                <span className={b.points < 0 ? 'text-destructive tabular-nums' : 'tabular-nums'}>
                  {b.points > 0 ? `+${b.points}` : b.points}
                </span>
              </li>
            ))}
            <li className="flex justify-between border-t pt-1 font-medium">
              <span>Total (0–100)</span>
              <span className="tabular-nums">{lead.score}</span>
            </li>
          </ul>
          {lead.exclusionReason && (
            <p className="text-destructive mt-2 text-sm">
              No calificado: {label(EXCLUSION_LABEL, lead.exclusionReason)}
              {lead.exclusionDetail && ` (${lead.exclusionDetail})`}
            </p>
          )}
        </div>
        <div className="space-y-1">
          <Label htmlFor={`notes-${lead.pk}`}>Notas</Label>
          <Textarea
            id={`notes-${lead.pk}`}
            value={notes}
            placeholder="Notas internas…"
            onChange={(e) => setNotes(e.target.value)}
            onBlur={() => {
              if (notes !== lead.notes) void setLeadNotes(lead.pk, notes);
            }}
          />
        </div>
      </div>
    </div>
  );
}
