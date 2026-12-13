import { useCallback, useState } from 'react';
import type { UiCommand } from '@/messaging/protocol';
import { sendCommand } from '@/ui/lib/commands';

/** Sends a command to the background and keeps the last error for display. */
export function useCommand() {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async (command: UiCommand) => {
    setPending(true);
    setError(null);
    const res = await sendCommand(command);
    setPending(false);
    if (!res.ok) setError(res.error ?? 'Error desconocido');
    return res.ok;
  }, []);
  return { run, pending, error, clearError: () => setError(null) };
}
