import React from 'react';
import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import { flare, FlareErrorBoundary } from '@flareapp/react-native';
import Constants from 'expo-constants';
import { initFlare } from '../flare';

jest.mock('expo-constants', () => ({
  __esModule: true,
  default: { expoConfig: { extra: { flareApiKey: 'public-mobile-test-key' } } },
}));

const send = jest.spyOn(flare.api, 'report').mockResolvedValue(undefined);
const originalDev = __DEV__;

beforeEach(() => {
  Object.assign(globalThis, { __DEV__: false });
  Constants.expoConfig!.extra!.flareApiKey = 'public-mobile-test-key';
  send.mockClear();
});

afterEach(() => {
  flare.removeHandlers();
  Object.assign(globalThis, { __DEV__: originalDev });
});

it.each(['development', 'missing key'])(
  'does not send reports with %s',
  async (mode) => {
    if (mode === 'development') Object.assign(globalThis, { __DEV__: true });
    else Constants.expoConfig!.extra!.flareApiKey = '';
    initFlare();
    await flare.report(new Error('local only'));
    expect(send).not.toHaveBeenCalled();
  }
);

it('reports uncaught JS errors with locations but no arbitrary messages or context', async () => {
  const previous = jest.fn();
  let handler: (error: Error, fatal: boolean) => void = previous;
  const oldErrorUtils = Reflect.get(globalThis, 'ErrorUtils');
  Object.assign(globalThis, {
    ErrorUtils: {
      ...oldErrorUtils,
      getGlobalHandler: () => handler,
      setGlobalHandler: (next: typeof handler) => {
        handler = next;
      },
    },
  });
  try {
    initFlare();
    flare.addContext('credentials', 'SECRET_TOKEN');
    flare.glow('SECRET_RACK');
    const error = new TypeError('SECRET_PAYLOAD');
    error.stack =
      'TypeError: SECRET_PAYLOAD\n    at loadGames (main.jsbundle:1:123)';
    handler(error, false);
    await flare.flush();
    expect(send).toHaveBeenCalledTimes(1);
    const report = send.mock.calls[0]![0];
    expect(report.exceptionClass).toBe('TypeError');
    expect(report.handled).toBe(false);
    expect(report.stacktrace).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          file: 'main.jsbundle',
          lineNumber: 1,
          columnNumber: 123,
        }),
      ])
    );
    expect(JSON.stringify(report)).not.toMatch(/SECRET_/);
    expect(previous).toHaveBeenCalledWith(error, false);
  } finally {
    flare.removeHandlers();
    Object.assign(globalThis, { ErrorUtils: oldErrorUtils });
  }
});

it('reports render errors with a component stack, without rendered data', async () => {
  initFlare();
  function BrokenGame(): React.ReactNode {
    throw new Error('SECRET_RACK');
  }
  const consoleError = jest
    .spyOn(console, 'error')
    .mockImplementation(() => {});
  try {
    const screen = await render(
      <FlareErrorBoundary fallback={<Text>Render failed</Text>}>
        <BrokenGame />
      </FlareErrorBoundary>
    );
    expect(screen.getByText('Render failed')).toBeTruthy();
    await flare.flush();
    expect(send).toHaveBeenCalledTimes(1);
    const report = send.mock.calls[0]![0];
    expect(JSON.stringify(report.attributes['context.custom'])).toContain(
      'BrokenGame'
    );
    expect(JSON.stringify(report)).not.toContain('SECRET_RACK');
  } finally {
    consoleError.mockRestore();
  }
});

it('reports unhandled Hermes promise rejections without the rejected payload', async () => {
  const previous = Reflect.get(globalThis, 'HermesInternal');
  const enable = jest.fn();
  Object.assign(globalThis, {
    HermesInternal: { enablePromiseRejectionTracker: enable },
  });
  try {
    initFlare();
    enable.mock.calls[0]![0].onUnhandled(1, new Error('SECRET_PAYLOAD'));
    await flare.flush();
    expect(send).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(send.mock.calls[0]![0])).not.toContain(
      'SECRET_PAYLOAD'
    );
  } finally {
    flare.removeHandlers();
    Object.assign(globalThis, { HermesInternal: previous });
  }
});
