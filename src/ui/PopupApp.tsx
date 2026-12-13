import { CirclePause, LayoutDashboard, Play, Rocket } from 'lucide-react';
import { HARD_CAPS } from '@/settings/schema';
import { isDemoMode } from '@/env';
import { QuotaBar } from '@/ui/components/QuotaBar';
import { StatusBanner } from '@/ui/components/StatusBanner';
import { StatusPill } from '@/ui/components/StatusPill';
import { useCommand } from '@/ui/components/useCommand';
import { Button } from '@/ui/components/ui/button';
import { useAppData } from '@/ui/hooks/useAppData';
import { useDemoSeed } from '@/ui/hooks/useDemoSeed';
import { useNow } from '@/ui/hooks/useNow';
import { useSystemTheme } from '@/ui/hooks/useSystemTheme';
import { openDashboard } from '@/ui/lib/commands';
import { formatRelative, formatTime } from '@/ui/lib/format';

export function PopupApp() {
  useSystemTheme();
  const now = useNow(10_000);
  const data = useAppData(now);
  useDemoSeed(data?.settings.schedule.timezone);
  const { run, pending, error } = useCommand();
  if (!data) return <div className="w-80 p-4 text-sm">Cargando…</div>;

  const status = data.status.status;
  const tz = data.settings.schedule.timezone;
  const next = (data.plan?.sessions ?? [])
    .filter((s) => s.status === 'planned' && s.start > now)
    .sort((a, b) => a.start - b.start)[0];

  return (
    <div className="w-80 space-y-4 p-4">
      <div className="flex items-center justify-between">
        <span className="font-semibold">Gaia Lead Finder</span>
        <StatusPill status={status} />
      </div>
      {isDemoMode() && <p className="text-muted-foreground text-xs">Modo demo · datos ficticios</p>}
      <StatusBanner
        status={data.status}
        killSwitch={data.state?.killSwitch ?? null}
        onResume={() => void run({ type: 'resume' })}
        compact
      />
      <div className="space-y-3">
        <QuotaBar
          label="Búsquedas hoy"
          used={data.quota?.searches ?? 0}
          planned={data.quota?.plannedSearches ?? data.plan?.quota.searches ?? 0}
          cap={HARD_CAPS.searches}
        />
        <QuotaBar
          label="Perfiles hoy"
          used={data.quota?.profiles ?? 0}
          planned={data.quota?.plannedProfiles ?? data.plan?.quota.profiles ?? 0}
          cap={HARD_CAPS.profiles}
        />
      </div>
      <p className="text-muted-foreground text-sm">
        {data.plan?.dayOff
          ? 'Hoy es día libre.'
          : next
            ? `Próxima sesión: ${formatTime(next.start, tz)} (${formatRelative(next.start, now)})`
            : 'No hay más sesiones hoy.'}
      </p>
      <div className="grid grid-cols-2 gap-2">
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
        <Button
          size="sm"
          variant="secondary"
          disabled={pending || status !== 'idle'}
          onClick={() => void run({ type: 'runNow' })}
        >
          <Rocket /> Sesión ahora
        </Button>
        <Button size="sm" variant="ghost" className="col-span-2" onClick={() => openDashboard()}>
          <LayoutDashboard /> Abrir panel
        </Button>
      </div>
      {error && <p className="text-destructive text-xs">{error}</p>}
    </div>
  );
}
