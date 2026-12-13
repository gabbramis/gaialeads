import type { RunStatus } from '@/core/status';
import { cn } from '@/ui/lib/utils';
import { RUN_STATUS_LABEL } from '@/ui/lib/labels';

const DOT: Record<RunStatus, string> = {
  running: 'bg-success animate-pulse',
  idle: 'bg-muted-foreground',
  paused: 'bg-warning',
  blocked: 'bg-destructive',
};

export function StatusPill({ status, className }: { status: RunStatus; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 rounded-full border px-3 py-1 text-sm font-medium',
        className,
      )}
    >
      <span className={cn('size-2 rounded-full', DOT[status])} />
      {RUN_STATUS_LABEL[status]}
    </span>
  );
}
