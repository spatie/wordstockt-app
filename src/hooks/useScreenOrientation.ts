import { Platform } from 'react-native';
import { useHinge } from 'expo-hinge';

// Applied by the root Stack and inherited by nested stacks. Keep the native
// expo-screen-orientation root controller: it forwards these masks through
// Expo's development-client wrapper to UIKit, even without lockAsync calls.
export function useScreenOrientation(): 'default' | 'portrait_up' {
  const hinge = useHinge();

  // UIKit reports partial openings explicitly. Unknown/missing data is not
  // evidence of an open inner display; keep the safe iPhone portrait policy.
  const canRotate =
    Platform.OS !== 'ios' ||
    Platform.isPad ||
    hinge?.status === 'partiallyOpen' ||
    hinge?.status === 'fullyOpen';

  return canRotate ? 'default' : 'portrait_up';
}
