import React from 'react';
import { Switch } from 'react-native';
import { useTheme } from '@/hooks/useTheme';

interface ToggleProps {
  checked: boolean;
  onToggle: () => void;
  /**
   * Set when the row around the switch is the accessible control (a `Pressable` with
   * `accessibilityRole="switch"`): the native switch is then hidden from screen readers so it isn't
   * read twice. It still toggles when tapped directly.
   */
  hiddenFromAccessibility?: boolean;
}

export function Toggle({ checked, onToggle, hiddenFromAccessibility = false }: ToggleProps) {
  const { theme } = useTheme();

  return (
    <Switch
      value={checked}
      onValueChange={onToggle}
      trackColor={{ false: theme.muted, true: theme.primary }}
      thumbColor="#FFFFFF"
      accessible={!hiddenFromAccessibility}
      importantForAccessibility={hiddenFromAccessibility ? 'no-hide-descendants' : 'auto'}
    />
  );
}
