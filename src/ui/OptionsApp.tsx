import { Activity, FileText, LayoutDashboard, Settings2, Stethoscope, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { LEAD_STATUSES, type LeadStatus } from '@/core/types';
import { isDemoMode } from '@/env';
import { StatusPill } from '@/ui/components/StatusPill';
import { Badge } from '@/ui/components/ui/badge';
import { TooltipProvider } from '@/ui/components/ui/tooltip';
import { useAppData } from '@/ui/hooks/useAppData';
import { useDemoSeed } from '@/ui/hooks/useDemoSeed';
import { useHashRoute } from '@/ui/hooks/useHashRoute';
import { useNow } from '@/ui/hooks/useNow';
import { useSystemTheme } from '@/ui/hooks/useSystemTheme';
import { cn } from '@/ui/lib/utils';
import { DiagnosticsPage } from '@/ui/pages/DiagnosticsPage';
import { LeadsPage } from '@/ui/pages/LeadsPage';
import { LogsPage } from '@/ui/pages/LogsPage';
import { OverviewPage } from '@/ui/pages/OverviewPage';
import { SettingsPage } from '@/ui/pages/SettingsPage';

const NAV: { path: string; label: string; icon: ReactNode }[] = [
  { path: '/overview', label: 'Resumen', icon: <LayoutDashboard className="size-4" /> },
  { path: '/leads', label: 'Leads', icon: <Users className="size-4" /> },
  { path: '/settings', label: 'Configuración', icon: <Settings2 className="size-4" /> },
  { path: '/logs', label: 'Registros', icon: <FileText className="size-4" /> },
  { path: '/diagnostics', label: 'Diagnóstico', icon: <Stethoscope className="size-4" /> },
];

export function OptionsApp() {
  useSystemTheme();
  const now = useNow();
  const route = useHashRoute();
  const data = useAppData(now);
  useDemoSeed(data?.settings.schedule.timezone);

  const statusParam = route.params.get('status');
  const initialStatus = LEAD_STATUSES.includes(statusParam as LeadStatus)
    ? (statusParam as LeadStatus)
    : null;

  let page: ReactNode = <p className="text-muted-foreground">Cargando…</p>;
  if (data) {
    switch (route.path) {
      case '/leads':
        page = <LeadsPage key={statusParam ?? 'all'} initialStatus={initialStatus} />;
        break;
      case '/settings':
        page = <SettingsPage data={data} />;
        break;
      case '/logs':
        page = <LogsPage timezone={data.settings.schedule.timezone} />;
        break;
      case '/diagnostics':
        page = <DiagnosticsPage data={data} now={now} />;
        break;
      default:
        page = <OverviewPage data={data} now={now} />;
    }
  }
  const current = NAV.find((n) => n.path === route.path) ?? NAV[0];

  return (
    <TooltipProvider>
      <div className="flex min-h-screen">
        <aside className="bg-muted/30 hidden w-56 shrink-0 border-r p-4 md:block">
          <div className="mb-6 flex items-center gap-2 font-semibold">
            <Activity className="size-5" /> Gaia Lead Finder
          </div>
          <nav className="space-y-1">
            {NAV.map((n) => (
              <a
                key={n.path}
                href={`#${n.path}`}
                className={cn(
                  'hover:bg-accent flex items-center gap-2 rounded-md px-3 py-2 text-sm',
                  current?.path === n.path && 'bg-accent font-medium',
                )}
              >
                {n.icon}
                {n.label}
              </a>
            ))}
          </nav>
        </aside>
        <main className="min-w-0 flex-1">
          <header className="flex items-center justify-between border-b px-6 py-4">
            <div className="flex items-center gap-3">
              <h1 className="text-xl font-semibold">{current?.label}</h1>
              {isDemoMode() && <Badge variant="secondary">Modo demo · datos ficticios</Badge>}
            </div>
            {data && <StatusPill status={data.status.status} />}
          </header>
          <nav className="flex gap-1 overflow-x-auto border-b px-4 py-2 md:hidden">
            {NAV.map((n) => (
              <a
                key={n.path}
                href={`#${n.path}`}
                className="hover:bg-accent rounded-md px-3 py-1 text-sm whitespace-nowrap"
              >
                {n.label}
              </a>
            ))}
          </nav>
          <div className="p-6">{page}</div>
        </main>
      </div>
    </TooltipProvider>
  );
}
