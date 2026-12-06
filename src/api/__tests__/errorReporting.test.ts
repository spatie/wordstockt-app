import { AxiosError, AxiosHeaders } from 'axios';
import { QueryObserver } from '@tanstack/react-query';
import { flare } from '@flareapp/react-native';
import { z } from 'zod';
import { queryClient } from '../queryClient';
import { gameKeys } from '../queries/queryKeys';
import { initFlare } from '../../config/flare';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: {
      version: '1.13.0',
      ios: { buildNumber: '89' },
      extra: { flareApiKey: 'public-mobile-test-key' },
    },
  },
}));

const send = jest.spyOn(flare.api, 'report').mockResolvedValue(undefined);
const originalDev = __DEV__;

beforeEach(() => {
  Object.assign(globalThis, { __DEV__: false });
  initFlare();
  send.mockClear();
  queryClient.setDefaultOptions({
    queries: { retry: 2, retryDelay: 0, gcTime: Infinity },
  });
});

afterEach(() => {
  queryClient.clear();
  flare.removeHandlers();
  Object.assign(globalThis, { __DEV__: originalDev });
});

it.each([
  [gameKeys.lists(), undefined, 'transport'],
  [gameKeys.detail('private-game-id'), 503, 'http'],
  [gameKeys.lists(), 401, 'http'],
] as const)(
  'reports a final %j failure once, not per attempt or observer',
  async (queryKey, status, kind) => {
    const config = {
      headers: new AxiosHeaders({ Authorization: 'Bearer secret-token' }),
      url: '/games/private-game-id?secret=hidden',
      data: { my_rack: ['SECRET_RACK'] },
    };
    const failure = new AxiosError(
      'private payload',
      'ERR_NETWORK',
      config,
      {},
      status
        ? {
            status,
            statusText: 'error',
            config,
            headers: {},
            data: config.data,
          }
        : undefined
    );
    let attempts = 0;
    const queryFn = async () => {
      attempts++;
      throw failure;
    };
    const first = new QueryObserver(queryClient, { queryKey, queryFn });
    const second = new QueryObserver(queryClient, { queryKey, queryFn });
    const unsubscribe = first.subscribe(() => {});
    const unsubscribeSecond = second.subscribe(() => {});

    await expect(queryClient.fetchQuery({ queryKey, queryFn })).rejects.toBe(
      failure
    );
    await flare.flush();
    expect(attempts).toBe(3);
    expect(send).toHaveBeenCalledTimes(1);
    const report = send.mock.calls[0]![0];
    expect(report.handled).toBe(true);
    expect(report.attributes).toMatchObject({
      'query.operation': status === 503 ? 'match-detail' : 'games-list',
      'query.failure_kind': kind,
      'query.attempts': 3,
      'app.version': '1.13.0',
      'app.build': '89',
      ...(status ? { 'http.response.status_code': status } : {}),
    });
    if (!status)
      expect(report.attributes).not.toHaveProperty('http.response.status_code');
    expect(JSON.stringify(report)).not.toMatch(
      /secret-token|SECRET_RACK|private-game-id|private payload|hidden/
    );
    unsubscribe();
    unsubscribeSecond();
  }
);

it('reports schema paths without issue messages, inputs or the received payload', async () => {
  const schema = z.object({ data: z.array(z.object({ score: z.number() })) });
  await expect(
    queryClient.fetchQuery({
      queryKey: gameKeys.detail('private-game-id'),
      queryFn: async () => schema.parse({ data: [{ score: 'SECRET_RACK' }] }),
    })
  ).rejects.toBeInstanceOf(z.ZodError);
  await flare.flush();
  expect(send).toHaveBeenCalledTimes(1);
  expect(send.mock.calls[0]![0].attributes).toMatchObject({
    'query.failure_kind': 'schema',
    'schema.paths': ['data.0.score'],
  });
  expect(JSON.stringify(send.mock.calls[0]![0])).not.toMatch(
    /SECRET_RACK|private-game-id|expected number/
  );
});

it('does not report recovered retries or unrelated query failures', async () => {
  let attempts = 0;
  await expect(
    queryClient.fetchQuery({
      queryKey: gameKeys.lists(),
      queryFn: async () => {
        if (++attempts < 3) throw new Error('transient');
        return [];
      },
    })
  ).resolves.toEqual([]);
  await expect(
    queryClient.fetchQuery({
      queryKey: gameKeys.moveHistory('id'),
      queryFn: async () => {
        throw new Error('unrelated');
      },
    })
  ).rejects.toThrow('unrelated');
  await flare.flush();
  expect(send).not.toHaveBeenCalled();
});

it('does not let a reporting failure become an unhandled rejection', async () => {
  send.mockRejectedValueOnce(new Error('Flare offline'));
  await expect(
    queryClient.fetchQuery({
      queryKey: gameKeys.lists(),
      queryFn: async () => {
        throw new Error('original query failure');
      },
    })
  ).rejects.toThrow('original query failure');
  await flare.flush();
});
