import React from 'react';
import {
  Modal,
  View,
  Text,
  StyleSheet,
  TouchableWithoutFeedback,
} from 'react-native';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, Shadows, Spacing } from '../theme/layout';
import { Button } from './Button';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
  visible,
  title,
  message,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}) => {
  const { colors, simpleMode } = useTheme();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onCancel}
    >
      <TouchableWithoutFeedback onPress={onCancel}>
        <View style={[styles.backdrop, { backgroundColor: colors.overlay }]}>
          <TouchableWithoutFeedback>
            <View
              style={[
                styles.dialog,
                {
                  backgroundColor: colors.card,
                  borderColor: colors.cardBorder,
                },
                Shadows.floating,
              ]}
              accessibilityViewIsModal={true}
            >
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.title, { color: colors.textMain, fontSize: simpleMode ? 20 : 18 }]}
              >
                {title}
              </Text>
              <Text
                maxFontSizeMultiplier={2}
                style={[styles.message, { color: colors.textSecondary, fontSize: simpleMode ? 16 : 14 }]}
              >
                {message}
              </Text>
              <View style={styles.actions}>
                <Button
                  title={cancelLabel}
                  variant="secondary"
                  onPress={onCancel}
                  style={styles.btn}
                />
                <Button
                  title={confirmLabel}
                  variant={destructive ? 'danger' : 'primary'}
                  loading={loading}
                  onPress={onConfirm}
                  style={styles.btn}
                />
              </View>
            </View>
          </TouchableWithoutFeedback>
        </View>
      </TouchableWithoutFeedback>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: Spacing.xl,
  },
  dialog: {
    width: '100%',
    maxWidth: 400,
    borderRadius: BorderRadius.cardLarge,
    borderWidth: 1,
    padding: Spacing.xl,
    gap: Spacing.md,
  },
  title: {
    fontWeight: '800',
  },
  message: {
    lineHeight: 21,
  },
  actions: {
    flexDirection: 'row',
    gap: Spacing.md,
    marginTop: Spacing.xs,
  },
  btn: {
    flex: 1,
  },
});

