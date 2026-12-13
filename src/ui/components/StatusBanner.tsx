import { AlertTriangle, CirclePause, Play, ShieldAlert } from 'lucide-react';
import type { StatusInfo } from '@/core/status';
import type { KillSwitchState } from '@/core/killSwitch';
import { Alert, AlertDescription, AlertTitle } from '@/ui/components/ui/alert';
import { Button } from '@/ui/components/ui/button';
import { formatDateTime } from '@/ui/lib/format';
import { label, STOP_REASON_LABEL } from '@/ui/lib/labels';

interface Props {
  status: StatusInfo;
  killSwitch: KillSwitchState | null;
  onResume: () => void;
  compact?: boolean;
}

/** Prominent banner for paused / blocked states. Renders nothing when running or idle. */
export function StatusBanner({ status, killSwitch, onResume, compact }: Props) {
  const lastEvent = killSwitch?.history.at(-1);
  if (status.status === 'blocked') {
    return (
      <Alert variant="destructive">
        <ShieldAlert />
        <AlertTitle>Detenido por seguridad</AlertTitle>
        <AlertDescription>
          <p>
            Instagram mostró señales de bloqueo tres veces. Todo queda frenado hasta que lo reanudes
            a mano.
            {lastEvent && !compact && (
              <> Último motivo: {label(STOP_REASON_LABEL, lastEvent.reason)}.</>
            )}
          </p>
          <Button size="sm" variant="outline" className="mt-2" onClick={onResume}>
            <Play /> Reanudar manualmente
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (status.status === 'paused' && status.pauseReason === 'killswitch') {
    return (
      <Alert>
        <AlertTriangle />
        <AlertTitle>Pausa automática (nivel {killSwitch?.level ?? '?'})</AlertTitle>
        <AlertDescription>
          <p>
            Se detectó una señal de bloqueo
            {lastEvent && <> ({label(STOP_REASON_LABEL, lastEvent.reason)})</>}. Se retoma{' '}
            {formatDateTime(status.pausedUntil)}.
          </p>
          <Button size="sm" variant="outline" className="mt-2" onClick={onResume}>
            <Play /> Reanudar ahora
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  if (status.status === 'paused') {
    return (
      <Alert>
        <CirclePause />
        <AlertTitle>En pausa</AlertTitle>
        <AlertDescription>
          <p>No se van a ejecutar sesiones hasta que reanudes.</p>
          <Button size="sm" variant="outline" className="mt-2" onClick={onResume}>
            <Play /> Reanudar
          </Button>
        </AlertDescription>
      </Alert>
    );
  }
  return null;
}
