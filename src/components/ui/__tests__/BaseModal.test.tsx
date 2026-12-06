import React from 'react';
import { Text } from 'react-native';
import { render, screen, act } from '@testing-library/react-native';
import { BaseModal } from '../BaseModal';

it('waits for native dismissal before allowing another iOS modal to open', async () => {
  const onClosed = jest.fn();
  const view = await render(
    <BaseModal
      visible
      onClose={jest.fn()}
      onClosed={onClosed}
      reduceMotion
      testID="result-modal"
    >
      <Text>Result</Text>
    </BaseModal>
  );
  const nativeDismiss = screen.getByTestId('result-modal').props.onDismiss;
  await view.rerender(
    <BaseModal
      visible={false}
      onClose={jest.fn()}
      onClosed={onClosed}
      reduceMotion
      testID="result-modal"
    >
      <Text>Result</Text>
    </BaseModal>
  );
  expect(onClosed).not.toHaveBeenCalled();
  await act(() => nativeDismiss());
  expect(onClosed).toHaveBeenCalledTimes(1);
});
