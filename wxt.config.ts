import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

// See https://wxt.dev/llms-full.txt for WXT behaviour questions.
export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  imports: false,
  manifest: {
    name: 'Gaia Lead Finder',
    description: 'Finds local small-business leads on Instagram. All data stays in this browser.',
    permissions: ['storage', 'alarms', 'scripting', 'tabGroups'],
    optional_permissions: ['notifications'],
    host_permissions: ['https://www.instagram.com/*'],
    action: { default_title: 'Gaia Lead Finder' },
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
