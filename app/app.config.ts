import type { ExpoConfig } from 'expo/config';

// Google Sign-In needs the reversed iOS client id as a URL scheme. The plugin is
// only added when it is configured, so the app still builds without Google.
const googleIosUrlScheme = process.env.EXPO_PUBLIC_GOOGLE_IOS_URL_SCHEME;

const config: ExpoConfig = {
  name: 'Gatefold',
  slug: 'gatefold',
  scheme: 'gatefold',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'dark',
  backgroundColor: '#0B0B0C',
  ios: {
    bundleIdentifier: 'app.gatefold.mobile', // TODO: confirm once the domain/brand is registered
    supportsTablet: false,
    usesAppleSignIn: true,
    associatedDomains: ['applinks:gatefold.app'],
  },
  android: {
    package: 'app.gatefold.mobile',
    adaptiveIcon: {
      backgroundColor: '#0B0B0C',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [{ scheme: 'https', host: 'gatefold.app' }],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    favicon: './assets/favicon.png',
    output: 'single',
  },
  plugins: [
    'expo-router',
    'expo-apple-authentication',
    'expo-localization',
    ['expo-camera', { cameraPermission: 'Gatefold usa la cámara para leer el código de barras de tus discos.', microphonePermission: false, recordAudioAndroid: false }],
    ['expo-splash-screen', { backgroundColor: '#0B0B0C', image: './assets/splash-icon.png', imageWidth: 160 }],
    ...(googleIosUrlScheme
      ? [['@react-native-google-signin/google-signin', { iosUrlScheme: googleIosUrlScheme }] as [string, object]]
      : []),
  ],
  experiments: {
    typedRoutes: true,
  },
};

export default config;
