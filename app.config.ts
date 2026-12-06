import type { ConfigContext, ExpoConfig } from 'expo/config';
import appJson from './app.json';

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: appJson.expo.name,
  slug: appJson.expo.slug,
  plugins: [
    ...(config.plugins ?? []),
    [
      '@flareapp/react-native-sourcemaps/expo',
      { apiKey: process.env.FLARE_API_KEY ?? '' },
    ],
  ],
  extra: {
    ...config.extra,
    // Public ingestion key for WordStockt Mobile, never a backend/server key.
    flareApiKey: process.env.FLARE_API_KEY ?? '',
  },
  android: {
    ...config.android,
    googleServicesFile:
      process.env.GOOGLE_SERVICES_JSON ?? './google-services.json',
  },
});
