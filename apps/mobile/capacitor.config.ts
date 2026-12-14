import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.gpmartello.orrery',
  appName: 'Orrery',
  // the app build of packages/core (vite --mode app: relative base, no service worker)
  webDir: '../../packages/core/dist',
  backgroundColor: '#02040b',
  ios: {
    contentInset: 'never',
    backgroundColor: '#02040b',
    preferredContentMode: 'mobile',
    limitsNavigationsToAppBoundDomains: false,
  },
  android: {
    backgroundColor: '#02040b',
  },
  plugins: {
    SplashScreen: {
      launchAutoHide: false,
      backgroundColor: '#02040b',
      showSpinner: false,
      launchFadeOutDuration: 300,
    },
    StatusBar: {
      style: 'DARK',
      overlaysWebView: true,
      backgroundColor: '#00000000',
    },
  },
};

export default config;
