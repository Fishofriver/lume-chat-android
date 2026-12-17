import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.lume.chat',
  appName: 'Lume',
  webDir: 'out',
  // Keep Capacitor's bridge logs off: plugin call payloads may contain API keys or attachment data.
  loggingBehavior: 'none',
  plugins: {
    SystemBars: {
      insetsHandling: 'native',
      style: 'DEFAULT'
    }
  }
};

export default config;
