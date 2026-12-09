import React from 'react';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';

export type IconName = keyof typeof Feather.glyphMap;

export interface IconProps {
  name: IconName;
  size?: number;
  color?: string;
}

export const Icon: React.FC<IconProps> = ({ name, size = 20, color }) => {
  const { colors } = useTheme();
  return <Feather name={name} size={size} color={color ?? colors.textMain} />;
};

