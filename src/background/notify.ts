import { browser } from 'wxt/browser';
import type { BlockReason } from '@/core/stopReasons';

const MESSAGES: Record<BlockReason, string> = {
  blocked_http: 'Instagram respondió con un error de límite. Se activó el freno de seguridad.',
  graphql_errors: 'Instagram devolvió errores. Se activó el freno de seguridad.',
  login_required: 'La sesión de Instagram está cerrada. Iniciá sesión y reanudá desde el panel.',
  challenge: 'Instagram pidió una verificación. Resolvela a mano y reanudá desde el panel.',
  action_blocked_dialog: 'Instagram mostró un aviso de acción bloqueada. Se activó el freno.',
  zero_results_streak: 'Varias búsquedas seguidas sin resultados. Se activó el freno.',
  parse_failure_rate: 'No se pudieron leer las respuestas de Instagram. Revisá Diagnóstico.',
};

/** Shows a system notification, only if the owner granted the optional permission. */
export async function notifyBlock(reason: BlockReason): Promise<void> {
  try {
    const granted = await browser.permissions.contains({ permissions: ['notifications'] });
    if (!granted) return;
    await browser.notifications.create({
      type: 'basic',
      iconUrl: browser.runtime.getURL('/icon/128.png'),
      title: 'Gaia Lead Finder',
      message: MESSAGES[reason],
    });
  } catch {
    // Notifications are best effort.
  }
}
