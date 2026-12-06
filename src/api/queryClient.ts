import { AppState, Platform } from 'react-native';
import { focusManager, QueryCache, QueryClient } from '@tanstack/react-query';
import { flare, type Attributes } from '@flareapp/react-native';
import { isAxiosError } from 'axios';
import { ZodError } from 'zod';

// React Native has no window focus events. Treat the app coming to the
// foreground as focus, so open screens (games list, open game, move history)
// refetch and interval polling pauses while the app is in the background.
if (Platform.OS !== 'web') {
  focusManager.setEventListener((handleFocus) => {
    const subscription = AppState.addEventListener('change', (status) => {
      handleFocus(status === 'active');
    });

    return () => subscription.remove();
  });
}

// Shared singleton so non-React code (e.g. the axios 401 interceptor in
// client.ts) can reset the cache using the same instance the provider uses.
export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // Cache callbacks run once per failed fetch, after retries, regardless of
    // how many screens observe it. A later Retry/refetch is a new fetch.
    onError: (error, query) => {
      const [resource, kind] = query.queryKey;
      if (resource !== 'games') return;
      const operation =
        kind === 'list' && query.queryKey.length === 2
          ? 'games-list'
          : kind === 'detail' && query.queryKey.length === 3
            ? 'match-detail'
            : undefined;
      if (!operation) return;

      const status = isAxiosError(error) ? error.response?.status : undefined;
      const failureKind =
        error instanceof ZodError
          ? 'schema'
          : status !== undefined
            ? 'http'
            : isAxiosError(error)
              ? 'transport'
              : 'unknown';
      const attributes: Attributes = {
        'query.operation': operation,
        'query.failure_kind': failureKind,
        'query.attempts': query.state.fetchFailureCount,
      };
      if (status !== undefined)
        attributes['http.response.status_code'] = status;
      if (error instanceof ZodError) {
        attributes['schema.paths'] = [
          ...new Set(error.issues.map((issue) => issue.path.join('.'))),
        ].slice(0, 30);
      }
      // Never pass Axios config/response, Zod messages/inputs, or query keys.
      // Delivery is best-effort and must not create another unhandled error.
      void flare
        .report(new Error(`${operation} query failed`), attributes)
        .catch(() => {});
    },
  }),
  defaultOptions: {
    queries: {
      retry: 2,
      staleTime: 30_000,
      // Without realtime updates, always refresh what's on screen when the
      // app comes back, even if the data isn't stale yet
      refetchOnWindowFocus: 'always',
    },
  },
});
