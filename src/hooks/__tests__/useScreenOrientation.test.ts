import { renderHook } from '@testing-library/react-native';
import { Platform } from 'react-native';
import { useHinge, type Hinge } from 'expo-hinge';
import { useScreenOrientation } from '../useScreenOrientation';

jest.mock('expo-hinge', () => ({ useHinge: jest.fn() }));

const originalOS = Platform.OS;
const originalIsPad = Object.getOwnPropertyDescriptor(Platform, 'isPad')!;

beforeEach(() => {
  Platform.OS = 'ios';
  Object.defineProperty(Platform, 'isPad', {
    configurable: true,
    value: false,
  });
});

afterEach(() => {
  Platform.OS = originalOS;
  Object.defineProperty(Platform, 'isPad', originalIsPad);
});

it.each<[Hinge | null, 'default' | 'portrait_up']>([
  [null, 'portrait_up'],
  [{ status: 'closed', angle: 0 }, 'portrait_up'],
  [{ status: 'unknown', angle: 180 }, 'portrait_up'],
  [{ status: 'partiallyOpen', angle: 90 }, 'default'],
  [{ status: 'fullyOpen', angle: 180 }, 'default'],
])(
  'uses native hinge status %j for the iPhone orientation policy',
  async (hinge, expected) => {
    jest.mocked(useHinge).mockReturnValue(hinge);
    const { result } = await renderHook(useScreenOrientation);
    expect(result.current).toBe(expected);
  }
);

it('keeps iPad rotation enabled without hinge data', async () => {
  Object.defineProperty(Platform, 'isPad', { configurable: true, value: true });
  jest.mocked(useHinge).mockReturnValue(null);
  const { result } = await renderHook(useScreenOrientation);
  expect(result.current).toBe('default');
});

it('updates orientation across a fold without remounting the screen', async () => {
  jest.mocked(useHinge).mockReturnValue({ status: 'fullyOpen', angle: 180 });
  const { result, rerender } = await renderHook(useScreenOrientation);
  expect(result.current).toBe('default');
  jest.mocked(useHinge).mockReturnValue({ status: 'closed', angle: 0 });
  await rerender({});
  expect(result.current).toBe('portrait_up');
  jest.mocked(useHinge).mockReturnValue({ status: 'partiallyOpen', angle: 90 });
  await rerender({});
  expect(result.current).toBe('default');
});

it('does not restrict Android rotation based on iOS fold policy', async () => {
  Platform.OS = 'android';
  jest.mocked(useHinge).mockReturnValue(null);
  const { result } = await renderHook(useScreenOrientation);
  expect(result.current).toBe('default');
});
