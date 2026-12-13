/** True in builds made with `--mode demo` (pnpm dev:demo / build:demo). */
export function isDemoMode(): boolean {
  return import.meta.env.MODE === 'demo';
}
