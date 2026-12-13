import { useEffect, useState } from 'react';
import { browser } from 'wxt/browser';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/ui/components/ui/card';
import { Label } from '@/ui/components/ui/label';
import { Switch } from '@/ui/components/ui/switch';

const NOTIFICATIONS = { permissions: ['notifications' as const] };

function permissionsApi(): typeof browser.permissions | null {
  try {
    return browser?.runtime?.id ? browser.permissions : null;
  } catch {
    return null;
  }
}

/** Optional system notifications when the safety brake trips. Uses the optional permission. */
export function NotificationsCard() {
  const api = permissionsApi();
  const [granted, setGranted] = useState<boolean | null>(null);

  useEffect(() => {
    if (!api) return;
    void api.contains(NOTIFICATIONS).then(setGranted);
  }, [api]);

  const toggle = async (on: boolean) => {
    if (!api) return;
    if (on) {
      setGranted(await api.request(NOTIFICATIONS));
    } else {
      await api.remove(NOTIFICATIONS);
      setGranted(await api.contains(NOTIFICATIONS));
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Avisos</CardTitle>
        <CardDescription>
          Notificación del sistema cuando se activa el freno de seguridad (sesión cerrada,
          verificación o bloqueo de Instagram).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex items-center gap-3">
        <Switch
          id="notifications"
          checked={granted === true}
          disabled={!api || granted === null}
          onCheckedChange={(v) => void toggle(v)}
        />
        <Label htmlFor="notifications">
          {api ? 'Mostrar avisos del sistema' : 'Disponible solo dentro de la extensión'}
        </Label>
      </CardContent>
    </Card>
  );
}
