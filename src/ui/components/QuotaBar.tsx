import { Progress } from '@/ui/components/ui/progress';

export function QuotaBar({
  label,
  used,
  planned,
  cap,
}: {
  label: string;
  used: number;
  planned: number;
  cap: number;
}) {
  const pct = planned > 0 ? Math.min(100, (used / planned) * 100) : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-medium tabular-nums">
          {used} / {planned}
          <span className="text-muted-foreground ml-1 text-xs">(tope {cap})</span>
        </span>
      </div>
      <Progress value={pct} aria-label={label} />
    </div>
  );
}
