import { flare, type Attributes } from '@flareapp/react-native';
import { flareSourcemapVersion } from '@flareapp/react-native-sourcemaps/runtime';
import Constants from 'expo-constants';
import { Platform } from 'react-native';

export function initFlare() {
  const key = Constants.expoConfig?.extra?.flareApiKey;
  const enabled = !__DEV__ && typeof key === 'string' && key.length > 0;

  flare.configure({ hasConsent: enabled });
  if (!enabled) return;

  flare.configure({
    stage: 'production',
    version: Constants.expoConfig?.version ?? '',
    sourcemapVersionId: flareSourcemapVersion,
    enableLogs: false,
    enableTracing: false,
    enableBreadcrumbs: false,
    maxGlowsPerReport: 0,
    beforeSubmit: (report) => {
      // Error messages can contain server responses or rendered game data.
      // Keep locations and the SDK's component stack, not arbitrary context.
      const attributes: Attributes = {};
      for (const name of [
        'service.version',
        'service.stage',
        'telemetry.sdk.name',
        'telemetry.sdk.version',
        'flare.language.name',
        'flare.framework.name',
        'flare.framework.version',
        'error.fatal',
        'query.operation',
        'query.failure_kind',
        'query.attempts',
        'http.response.status_code',
        'schema.paths',
      ]) {
        if (report.attributes[name] !== undefined) {
          attributes[name] = report.attributes[name];
        }
      }
      const custom = report.attributes['context.custom'];
      if (
        custom &&
        typeof custom === 'object' &&
        !Array.isArray(custom) &&
        custom.react
      ) {
        attributes['context.custom'] = { react: custom.react };
      }
      attributes['app.version'] = Constants.expoConfig?.version ?? '';
      attributes['app.build'] =
        Platform.OS === 'ios'
          ? (Constants.expoConfig?.ios?.buildNumber ?? '')
          : String(Constants.expoConfig?.android?.versionCode ?? '');
      attributes['app.platform'] = Platform.OS;
      const handled = typeof attributes['query.operation'] === 'string';
      return {
        seenAtUnixNano: report.seenAtUnixNano,
        exceptionClass: [
          'Error',
          'TypeError',
          'RangeError',
          'ReferenceError',
          'SyntaxError',
          'ZodError',
          'AxiosError',
        ].includes(report.exceptionClass ?? '')
          ? report.exceptionClass
          : 'Error',
        message: handled
          ? `${attributes['query.operation']} query failed (${attributes['query.failure_kind']})`
          : 'JavaScript error (see stack trace)',
        handled,
        sourcemapVersionId: report.sourcemapVersionId,
        stacktrace: report.stacktrace.map(
          ({ file, lineNumber, columnNumber, method }) => ({
            file: file.split(/[?#]/)[0] ?? '',
            lineNumber,
            columnNumber,
            method,
          })
        ),
        events: [],
        attributes,
      };
    },
  });
  flare.light(key);
}
