import type { ThemeColors } from '../../config/theme';
import { useThemedStyles } from '../../hooks/useThemeColors';
import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Pressable,
  StyleSheet,
  Platform,
  Animated,
  ScrollView,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { BlurView } from 'expo-blur';
import {
  SafeAreaProvider,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';
import {
  ReservedRegionsProvider,
  useReservedRegions,
} from 'react-native-reserved-regions';
import { shadows } from '../../config/theme';
import { RADIUS, SPACING } from '../../config/constants';
import { getAvailableRegion } from '../../utils/availableRegion';

type OverlayOpacity = 0.5 | 0.7;

interface BaseModalProps {
  visible: boolean;
  onClose: () => void;
  // Called once the close animation has finished and the modal is gone
  onClosed?: () => void;
  children: React.ReactNode;
  overlayOpacity?: OverlayOpacity;
  backdropBlur?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  centered?: boolean;
  testID?: string;
  reduceMotion?: boolean;
  onShow?: () => void;
}

function ModalContentRegion({
  children,
  size,
  centered,
  onClose,
}: {
  children: React.ReactNode;
  size: { width: number; height: number };
  centered: boolean;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const regions = useReservedRegions();
  const frame = getAvailableRegion(
    {
      x: insets.left,
      y: insets.top,
      width: Math.max(0, size.width - insets.left - insets.right),
      height: Math.max(0, size.height - insets.top - insets.bottom),
    },
    regions
  );

  return (
    <ScrollView
      style={
        size.width > 0
          ? {
              position: 'absolute',
              left: frame.x,
              top: frame.y,
              width: frame.width,
              height: frame.height,
            }
          : { flex: 1 }
      }
      contentContainerStyle={{
        flexGrow: 1,
        alignItems: 'center',
        justifyContent: centered ? 'center' : 'flex-start',
        padding: SPACING.xxl,
      }}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <Pressable
        style={StyleSheet.absoluteFill}
        onPress={onClose}
        accessibilityLabel="Dismiss dialog"
      />
      {children}
    </ScrollView>
  );
}

/**
 * Base modal component with consistent styling across the app.
 *
 * Usage:
 * ```tsx
 * <BaseModal visible={visible} onClose={onClose}>
 *   <Text>Modal content</Text>
 * </BaseModal>
 * ```
 */
export function BaseModal({
  visible,
  onClose,
  onClosed,
  children,
  overlayOpacity = 0.5,
  backdropBlur = false,
  contentStyle,
  centered = true,
  testID,
  reduceMotion = false,
  onShow,
}: BaseModalProps) {
  const styles = useThemedStyles(createStyles);
  const [modalVisible, setModalVisible] = useState(visible);
  const [modalSize, setModalSize] = useState({ width: 0, height: 0 });
  const scaleAnim = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(0)).current;
  const blurAnim = useRef(new Animated.Value(0)).current;
  // Track whether the modal is currently mounted/shown without making it a
  // reactive dependency of the animation effect. This lets us skip the
  // close animation when the modal was never opened, while keeping the effect
  // driven solely by the external `visible` prop.
  const isShownRef = useRef(visible);
  const onClosedRef = useRef(onClosed);
  onClosedRef.current = onClosed;

  useEffect(() => {
    if (reduceMotion) {
      const wasShown = isShownRef.current;
      isShownRef.current = visible;
      scaleAnim.setValue(1);
      opacityAnim.setValue(visible ? 1 : 0);
      setModalVisible(visible);
      if (wasShown && !visible && Platform.OS !== 'ios')
        onClosedRef.current?.();
      return;
    }
    if (visible) {
      isShownRef.current = true;

      // Set initial values before showing modal to prevent flicker
      scaleAnim.setValue(0.85);
      opacityAnim.setValue(0);

      if (backdropBlur && Platform.OS === 'web') {
        blurAnim.setValue(8);
      }

      setModalVisible(true);

      // Start animations immediately
      Animated.parallel([
        Animated.spring(scaleAnim, {
          toValue: 1,
          tension: 65,
          friction: 8,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 1,
          duration: 200,
          useNativeDriver: true,
        }),
      ]).start();
    } else if (isShownRef.current) {
      isShownRef.current = false;

      Animated.parallel([
        Animated.timing(scaleAnim, {
          toValue: 0.9,
          duration: 150,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: 150,
          useNativeDriver: true,
        }),
      ]).start(() => {
        setModalVisible(false);
        if (Platform.OS !== 'ios') onClosedRef.current?.();
      });
    }
  }, [visible, backdropBlur, blurAnim, scaleAnim, opacityAnim, reduceMotion]);

  // iOS: lighter bg when blur is enabled since BlurView provides real blur
  // Android: use full opacity since BlurView doesn't support blur
  const getBackgroundOpacity = () => {
    if (!backdropBlur) return overlayOpacity;
    if (Platform.OS === 'ios') return overlayOpacity * 0.5;
    return overlayOpacity; // Android: no blur support, use full opacity
  };

  const animatedContentStyle = {
    transform: [{ scale: scaleAnim }],
    opacity: opacityAnim,
  };

  // Keyboard-aware so modals with inputs keep their buttons above the keyboard
  const modalContent = (
    <KeyboardAvoidingView
      style={styles.keyboardAvoider}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      pointerEvents="box-none"
    >
      <ReservedRegionsProvider
        style={{ flex: 1 }}
        pointerEvents="box-none"
        onLayout={({ nativeEvent }) => setModalSize(nativeEvent.layout)}
      >
        <ModalContentRegion
          size={modalSize}
          centered={centered}
          onClose={onClose}
        >
          <Animated.View
            style={[styles.content, contentStyle, animatedContentStyle]}
          >
            {children}
          </Animated.View>
        </ModalContentRegion>
      </ReservedRegionsProvider>
    </KeyboardAvoidingView>
  );

  // Web: create static blur style (no animation to avoid flicker)
  // Web-only CSS that react-native-web accepts but RN's ViewStyle doesn't type.
  const webBlurStyle =
    Platform.OS === 'web' && backdropBlur
      ? ({
          backdropFilter: 'blur(8px)',
          WebkitBackdropFilter: 'blur(8px)',
        } as ViewStyle)
      : undefined;

  const backdropStyle = [
    StyleSheet.absoluteFill,
    { backgroundColor: `rgba(0, 0, 0, ${getBackgroundOpacity()})` },
  ];

  return (
    <Modal
      visible={modalVisible}
      transparent
      animationType="none"
      onRequestClose={onClose}
      onShow={onShow}
      onDismiss={() => onClosedRef.current?.()}
      testID={testID}
    >
      <Animated.View style={{ flex: 1, opacity: opacityAnim }}>
        {/* Backdrop - sibling to content, not parent */}
        {backdropBlur && Platform.OS !== 'web' ? (
          <BlurView intensity={50} tint="dark" style={StyleSheet.absoluteFill}>
            <Pressable style={backdropStyle} onPress={onClose} />
          </BlurView>
        ) : backdropBlur && Platform.OS === 'web' ? (
          <Pressable style={[backdropStyle, webBlurStyle]} onPress={onClose} />
        ) : (
          <Pressable style={backdropStyle} onPress={onClose} />
        )}
        {/* Content - positioned above backdrop */}
        <SafeAreaProvider pointerEvents="box-none">
          {modalContent}
        </SafeAreaProvider>
      </Animated.View>
    </Modal>
  );
}

const createStyles = (colors: ThemeColors) =>
  StyleSheet.create({
    keyboardAvoider: {
      flex: 1,
    },
    content: {
      backgroundColor: colors.backgroundLight,
      borderRadius: RADIUS.xl,
      padding: SPACING.xxl,
      width: '100%',
      maxWidth: 400,
      ...shadows.xl,
    },
  });
