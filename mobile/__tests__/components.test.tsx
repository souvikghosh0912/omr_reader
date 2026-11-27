import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react-native';
import { ThemeProvider } from '../src/theme/ThemeProvider';
import { Button } from '../src/components/Button';
import { TextField, SearchField } from '../src/components/Input';
import {
  Banner,
  EmptyState,
  ErrorState,
  LoadingState,
} from '../src/components/Feedback';
import { ProgressRing } from '../src/components/ProgressRing';

async function renderWithTheme(ui: React.ReactElement): Promise<void> {
  await render(<ThemeProvider preference="dark">{ui}</ThemeProvider>);
}

describe('Button', () => {
  it('calls its action when pressed', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Scan OMR Sheet" onPress={onPress} testID="scan" />);

    await fireEvent.press(screen.getByTestId('scan'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('does not call its action when disabled', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Save" onPress={onPress} disabled testID="save" />);

    await fireEvent.press(screen.getByTestId('save'));
    expect(onPress).not.toHaveBeenCalled();
  });

  it('ignores presses while loading', async () => {
    const onPress = jest.fn();
    await renderWithTheme(<Button label="Saving" onPress={onPress} loading testID="save" />);

    await fireEvent.press(screen.getByTestId('save'));
    expect(onPress).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Saving')).toBeTruthy();
  });

  it('exposes its label and role to assistive technology', async () => {
    await renderWithTheme(<Button label="Scan OMR Sheet" onPress={jest.fn()} testID="scan" />);

    const button = screen.getByTestId('scan');
    expect(button.props.accessibilityLabel).toBe('Scan OMR Sheet');
    expect(button.props.accessibilityRole).toBe('button');
  });
});

describe('TextField', () => {
  it('reports what the user types', async () => {
    const onChangeText = jest.fn();
    await renderWithTheme(
      <TextField label="Email" value="" onChangeText={onChangeText} testID="email" />,
    );

    await fireEvent.changeText(screen.getByTestId('email'), 'a@b.com');
    expect(onChangeText).toHaveBeenCalledWith('a@b.com');
  });

  it('shows an error message', async () => {
    await renderWithTheme(
      <TextField label="Title" value="" onChangeText={jest.fn()} error="A title is required." />,
    );

    expect(screen.getByText('A title is required.')).toBeTruthy();
  });

  it('shows a hint when there is no error', async () => {
    await renderWithTheme(
      <TextField label="Title" value="" onChangeText={jest.fn()} hint="At least one character." />,
    );

    expect(screen.getByText('At least one character.')).toBeTruthy();
  });
});

describe('SearchField', () => {
  it('clears the query when the clear control is used', async () => {
    const onClear = jest.fn();
    const onChangeText = jest.fn();
    await renderWithTheme(
      <SearchField value="physics" onChangeText={onChangeText} onClear={onClear} testID="search" />,
    );

    await fireEvent.press(screen.getByLabelText('Clear the search'));
    expect(onClear).toHaveBeenCalled();
  });

  it('hides the clear control when the query is empty', async () => {
    await renderWithTheme(<SearchField value="" onChangeText={jest.fn()} onClear={jest.fn()} />);
    expect(screen.queryByLabelText('Clear the search')).toBeNull();
  });
});

describe('feedback components', () => {
  it('renders a banner with its message', async () => {
    await renderWithTheme(<Banner tone="warning" message="The question counts do not match." />);
    expect(screen.getByText('The question counts do not match.')).toBeTruthy();
  });

  it('renders an empty state with its call to action', async () => {
    const onAction = jest.fn();
    await renderWithTheme(
      <EmptyState
        title="No answer sheets yet"
        message="Create one to get started."
        actionLabel="Create Answer Sheet"
        onAction={onAction}
      />,
    );

    expect(screen.getByText('No answer sheets yet')).toBeTruthy();
    await fireEvent.press(screen.getByText('Create Answer Sheet'));
    expect(onAction).toHaveBeenCalled();
  });

  it('renders an error state with a retry action', async () => {
    const onRetry = jest.fn();
    await renderWithTheme(<ErrorState message="Could not reach the server." onRetry={onRetry} />);

    expect(screen.getByText('Could not reach the server.')).toBeTruthy();
    await fireEvent.press(screen.getByText('Try again'));
    expect(onRetry).toHaveBeenCalled();
  });

  it('renders a loading state', async () => {
    await renderWithTheme(<LoadingState label="Reading the sheet…" />);
    expect(screen.getByText('Reading the sheet…')).toBeTruthy();
  });
});

describe('ProgressRing', () => {
  it('shows the rounded accuracy', async () => {
    await renderWithTheme(<ProgressRing percentage={84.4} />);
    expect(screen.getByText('84%')).toBeTruthy();
  });

  it('shows the caption when one is given', async () => {
    await renderWithTheme(<ProgressRing percentage={84} label="84%" caption="42 / 50" />);
    expect(screen.getByText('42 / 50')).toBeTruthy();
  });
});
