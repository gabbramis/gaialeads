import { FileText, LayoutDashboard, Settings2, Stethoscope, Users } from 'lucide-react';
import type { ReactNode } from 'react';
import { LEAD_STATUSES, type LeadStatus } from '@/core/types';
import { BrandLockup } from '@/ui/components/Brand';
import { StatusPill } from '@/ui/components/StatusPill';
import { TooltipProvider } from '@/ui/components/ui/tooltip';
import { useAppData } from '@/ui/hooks/useAppData';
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
        <aside className="bg-sidebar text-sidebar-foreground border-sidebar-border sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r px-5 py-6 md:flex">
          <BrandLockup />
          <p className="eyebrow text-sidebar-primary/80 mt-6 mb-3">Panel</p>
          <nav className="space-y-0.5">
            {NAV.map((n) => {
              const active = current?.path === n.path;
              return (
                <a
                  key={n.path}
                  href={`#${n.path}`}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'hover:bg-sidebar-accent flex items-center gap-3 border-l-2 border-transparent px-3 py-2 text-sm transition-colors',
                    active
                      ? 'border-sidebar-primary bg-sidebar-accent text-sidebar-primary'
                      : 'text-sidebar-foreground/80 hover:text-sidebar-foreground',
                  )}
                >
                  {n.icon}
                  {n.label}
                </a>
              );
            })}
          </nav>
          <p className="text-sidebar-foreground/50 mt-auto text-xs leading-relaxed">
            Gaia Studio · Montevideo
            <br />
            Todo queda en este navegador.
          </p>
        </aside>
        <main className="min-w-0 flex-1">
          <header className="flex items-end justify-between gap-4 border-b px-6 pt-7 pb-5 md:px-10">
            <div>
              <p className="eyebrow mb-2">Gaia Lead Finder</p>
              <h1 className="font-serif text-4xl leading-none font-normal tracking-tight">
                {current?.label}
              </h1>
            </div>
            {data && <StatusPill status={data.status.status} />}
          </header>
          <nav className="bg-sidebar text-sidebar-foreground flex gap-1 overflow-x-auto px-4 py-2 md:hidden">
            {NAV.map((n) => (
              <a
                key={n.path}
                href={`#${n.path}`}
                className={cn(
                  'px-3 py-1 text-sm whitespace-nowrap',
                  current?.path === n.path && 'text-sidebar-primary',
                )}
              >
                {n.label}
              </a>
            ))}
          </nav>
          <div className="p-6 md:px-10 md:py-8">{page}</div>
        </main>
      </div>
    </TooltipProvider>
  );
}
