import logoUrl from '@/ui/assets/gaia-logo-pink.png';
import { cn } from '@/ui/lib/utils';

/** Gaia Studio "g" mark, as used on gaiastudio.com.uy. */
export function GaiaMark({ className }: { className?: string }) {
  return (
    <img src={logoUrl} alt="Gaia Studio" className={cn('h-10 w-auto select-none', className)} />
  );
}

/** Logo + product name lockup: serif "Gaia" with the script "lead finder" accent. */
export function BrandLockup({ className, compact }: { className?: string; compact?: boolean }) {
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <GaiaMark className={compact ? 'h-8' : 'h-11'} />
      <div className="leading-none">
        <div className={cn('font-serif tracking-tight', compact ? 'text-xl' : 'text-2xl')}>
          Gaia
        </div>
        <div
          className={cn(
            'font-script text-sidebar-primary -mt-1 whitespace-nowrap',
            compact ? 'text-2xl' : 'text-3xl',
          )}
        >
          lead finder
        </div>
      </div>
    </div>
  );
}
