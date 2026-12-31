import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.tupirhisab.app',
  appName: 'টুপির হিসাব',
  webDir: 'dist',
  backgroundColor: '#EDF3FC',
  server: {
    androidScheme: 'https',
  },
  android: {
    allowMixedContent: false,
    backgroundColor: '#EDF3FC',
  },
};

export default config;
