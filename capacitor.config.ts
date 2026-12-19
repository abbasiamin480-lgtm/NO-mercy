import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.nomercy.fps',
  appName: 'NO MERCY',
  webDir: 'dist',
  backgroundColor: '#0a0a0c',
  server: {
    // Use http scheme + cleartext so offline local LAN ws://<HOST_IP>:8080 works inside Android WebView
    androidScheme: 'http',
    cleartext: true,
  },
  android: {
    backgroundColor: '#0a0a0c',
    allowMixedContent: true,
    webContentsDebuggingEnabled: false,
  },
};

export default config;
