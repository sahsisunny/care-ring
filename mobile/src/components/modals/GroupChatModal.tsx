import React, { useState, useRef, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  TextInput,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Image,
  Keyboard,
  StatusBar,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons, Feather } from '@expo/vector-icons';
import { ChatMessage, QuickPreset } from '../../models/Chat';
import { Circle } from '../../models/Circle';
import { Colors } from '../../theme/colors';
import { useTheme } from '../../theme/ThemeContext';
import { TypingIndicator } from '../chat/TypingIndicator';
import { SituationalPresetsBar } from '../chat/SituationalPresetsBar';
import { ChatBubbleSkeleton } from '../common/Skeleton';
import { formatEventDateTime } from '../../utils/dateUtils';
import { hapticService } from '../../services/HapticService';

interface GroupChatModalProps {
  visible: boolean;
  circle: Circle | null;
  currentUserId: string;
  messages: ChatMessage[];
  loadingMessages?: boolean;
  typingUsers?: string[];
  speed?: number;
  movementState?: 'stationary' | 'walking' | 'driving';
  onClose: () => void;
  onSendMessage: (content: string, messageType?: 'text' | 'preset' | 'location') => void;
  onTypingStatus?: (isTyping: boolean) => void;
}

export const GroupChatModal: React.FC<GroupChatModalProps> = ({
  visible,
  circle,
  currentUserId,
  messages,
  loadingMessages = false,
  typingUsers = [],
  speed,
  movementState,
  onClose,
  onSendMessage,
  onTypingStatus,
}) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const topInset = (Platform.OS === 'android' ? Math.max(insets.top, StatusBar.currentHeight || 36) : Math.max(insets.top, 44)) + 4;
  const [inputText, setInputText] = useState('');
  const [showPresets, setShowPresets] = useState(true);
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const flatListRef = useRef<FlatList>(null);
  const isSendingRef = useRef(false);
  const typingTimeoutRef = useRef<any>(null);
  const isTypingActiveRef = useRef(false);

  const notifyTyping = (isTyping: boolean) => {
    if (isTypingActiveRef.current !== isTyping) {
      isTypingActiveRef.current = isTyping;
      onTypingStatus?.(isTyping);
    }
  };

  const handleTextChange = (text: string) => {
    setInputText(text);

    if (text.trim().length > 0) {
      notifyTyping(true);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      typingTimeoutRef.current = setTimeout(() => {
        notifyTyping(false);
      }, 2500);
    } else {
      notifyTyping(false);
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    }
  };

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
      if (isTypingActiveRef.current) {
        notifyTyping(false);
      }
    };
  }, []);

  const [keyboardHeight, setKeyboardHeight] = useState(0);

  useEffect(() => {
    const showSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow',
      (e) => {
        setIsKeyboardVisible(true);
        if (e?.endCoordinates?.height) {
          setKeyboardHeight(e.endCoordinates.height);
        }
        setTimeout(() => {
          flatListRef.current?.scrollToEnd({ animated: true });
        }, 100);
      }
    );
    const hideSub = Keyboard.addListener(
      Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide',
      () => {
        setIsKeyboardVisible(false);
        setKeyboardHeight(0);
      }
    );

    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  useEffect(() => {
    if (visible && messages.length > 0) {
      setTimeout(() => {
        flatListRef.current?.scrollToEnd({ animated: true });
      }, 150);
    }
  }, [visible, messages.length]);

  const handleSend = () => {
    const text = inputText.trim();
    if (!text || isSendingRef.current) return;
    hapticService.light();
    isSendingRef.current = true;
    notifyTyping(false);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    onSendMessage(text, 'text');
    setInputText('');
    setTimeout(() => {
      isSendingRef.current = false;
    }, 350);
  };

  const handleSendPreset = (preset: QuickPreset) => {
    if (isSendingRef.current) return;
    hapticService.light();
    isSendingRef.current = true;
    notifyTyping(false);
    if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
    onSendMessage(preset.text, 'preset');
    setTimeout(() => {
      isSendingRef.current = false;
    }, 350);
  };

  const handleSendLocationPing = () => {
    if (isSendingRef.current) return;
    hapticService.medium();
    isSendingRef.current = true;
    onSendMessage('📍 Shared a live location check-in', 'location');
    setTimeout(() => {
      isSendingRef.current = false;
    }, 500);
  };

  const formatMessageTime = (isoString: string) => {
    return formatEventDateTime(isoString);
  };

  const formatTypingLabel = (users: string[]): string => {
    if (users.length === 0) return '';
    if (users.length === 1) return `${users[0]} is typing...`;
    if (users.length === 2) return `${users[0]} and ${users[1]} are typing...`;
    return `${users[0]}, ${users[1]} and ${users.length - 2} other${users.length - 2 > 1 ? 's' : ''} are typing...`;
  };

  const renderMessageItem = ({ item }: { item: ChatMessage }) => {
    const isSelf = item.userId === currentUserId;

    return (
      <View style={[styles.messageRow, isSelf ? styles.selfRow : styles.otherRow]}>
        {!isSelf && (
          <View style={styles.senderAvatarContainer}>
            {item.avatarUrl ? (
              <Image source={{ uri: item.avatarUrl }} style={styles.senderAvatarImg} />
            ) : (
              <View style={styles.senderAvatarFallback}>
                <Text style={styles.senderAvatarText}>
                  {item.userName ? item.userName.charAt(0).toUpperCase() : 'M'}
                </Text>
              </View>
            )}
          </View>
        )}

        <View style={styles.bubbleWrapper}>
          {!isSelf && (
            <Text style={[styles.senderNameText, { color: colors.textSecondary }]} numberOfLines={1}>
              {item.userName || 'Family Member'}
            </Text>
          )}

          <View
            style={[
              styles.bubble,
              isSelf
                ? [styles.selfBubble, { backgroundColor: colors.primary }]
                : [
                    styles.otherBubble,
                    {
                      backgroundColor: colors.card,
                      borderColor: colors.cardBorder,
                      borderWidth: 1,
                    },
                  ],
            ]}
          >
            {(item.messageType === 'preset' || item.messageType === 'location') && (
              <View
                style={[
                  styles.msgTypeChip,
                  {
                    backgroundColor: isSelf
                      ? 'rgba(255, 255, 255, 0.18)'
                      : colors.primaryLight,
                  },
                ]}
              >
                <Ionicons
                  name={item.messageType === 'location' ? 'location' : 'flash'}
                  size={10}
                  color={isSelf ? '#FFFFFF' : colors.primary}
                />
                <Text
                  style={[
                    styles.msgTypeChipText,
                    { color: isSelf ? '#FFFFFF' : colors.primary },
                  ]}
                >
                  {item.messageType === 'location' ? 'LIVE CHECK-IN' : 'QUICK UPDATE'}
                </Text>
              </View>
            )}
            <Text
              style={[
                styles.messageText,
                isSelf ? styles.selfMessageText : [styles.otherMessageText, { color: colors.textMain }],
              ]}
            >
              {item.content}
            </Text>
          </View>

          <View style={[styles.metaTimeRow, isSelf && { justifyContent: 'flex-end' }]}>
            <Text style={[styles.timeText, { color: colors.textMuted }]}>
              {formatMessageTime(item.createdAt)}
            </Text>
            {isSelf && (
              <Ionicons
                name="checkmark-done"
                size={13}
                color={colors.primary}
                style={{ marginLeft: 4 }}
              />
            )}
          </View>
        </View>
      </View>
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
      statusBarTranslucent={true}
    >
      <View style={[styles.safeArea, { backgroundColor: colors.background, paddingTop: topInset }]}>
        <KeyboardAvoidingView
          style={[styles.keyboardContainer, { backgroundColor: colors.background }]}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          keyboardVerticalOffset={0}
        >
          {/* Header */}
          <View style={[styles.header, { backgroundColor: colors.card, borderBottomColor: colors.cardBorder }]}>
            <TouchableOpacity onPress={onClose} style={styles.backBtn} activeOpacity={0.7}>
              <Ionicons name="arrow-back" size={22} color={colors.textMain} />
            </TouchableOpacity>

            <View style={[styles.headerCircleBadge, { backgroundColor: colors.primaryLight }]}>
              <Ionicons name="people" size={18} color={colors.primary} />
            </View>

            <View style={styles.headerTitleContainer}>
              <Text style={[styles.headerTitle, { color: colors.textMain }]} numberOfLines={1}>
                {circle?.name || 'Family Chat'}
              </Text>
              <Text style={[styles.headerSubtitle, { color: colors.textMuted }]}>
                {circle?.memberCount ? `${circle.memberCount} Members • Encrypted` : 'CareRing Circle'}
              </Text>
            </View>

            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => {
                hapticService.light();
                setShowPresets((prev) => !prev);
              }}
              style={[
                styles.presetsToggleBtn,
                {
                  backgroundColor: showPresets ? colors.primaryLight : colors.surfaceSubtle,
                  borderColor: showPresets ? colors.primaryBorder : colors.cardBorder,
                },
              ]}
              accessibilityLabel="Toggle smart presets"
            >
              <Ionicons name="flash" size={15} color={showPresets ? colors.primary : colors.textMuted} />
            </TouchableOpacity>
          </View>

          {/* Smart Situational Quick Presets Bar */}
          {showPresets && (
            <SituationalPresetsBar
              onSelectPreset={handleSendPreset}
              speed={speed}
              movementState={movementState}
            />
          )}

          {/* Messages Feed */}
          {loadingMessages ? (
            <View style={[styles.messagesList, styles.messagesContainer]}>
              <ChatBubbleSkeleton count={4} />
            </View>
          ) : (
            <FlatList
              ref={flatListRef}
              data={messages}
            keyExtractor={(item) => item.id}
            renderItem={renderMessageItem}
            style={styles.messagesList}
            contentContainerStyle={styles.messagesContainer}
            keyboardShouldPersistTaps="handled"
            onContentSizeChange={() => flatListRef.current?.scrollToEnd({ animated: true })}
            ListEmptyComponent={
              <View style={styles.emptyContainer}>
                <Ionicons name="chatbubbles-outline" size={48} color={colors.textMuted} />
                <Text style={[styles.emptyTitle, { color: colors.textMain }]}>No messages yet</Text>
                <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>
                  Say hello or tap a quick preset above to start chatting with your family!
                </Text>
              </View>
            }
          />
          )}

          {/* Typing Indicator Bar */}
          {typingUsers.length > 0 && (
            <TypingIndicator label={formatTypingLabel(typingUsers)} />
          )}

          {/* Input Bar */}
          <View
            style={[
              styles.inputContainer,
              {
                backgroundColor: colors.card,
                borderTopColor: colors.cardBorder,
                paddingBottom: isKeyboardVisible
                  ? 12
                  : Math.max(insets.bottom, 12),
                marginBottom: Platform.OS === 'android' && isKeyboardVisible
                  ? (keyboardHeight + Math.max(insets.bottom, 16) + 6)
                  : 0,
              },
            ]}
          >
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={handleSendLocationPing}
              style={[
                styles.locationPingBtn,
                { backgroundColor: colors.primaryLight, borderColor: colors.primaryBorder },
              ]}
              accessibilityLabel="Share live location check-in"
            >
              <Ionicons name="location-sharp" size={18} color={colors.primary} />
            </TouchableOpacity>

            <TextInput
              style={[
                styles.textInput,
                {
                  backgroundColor: colors.inputBg,
                  borderColor: colors.inputBorder,
                  color: colors.textMain,
                },
              ]}
              placeholder="Message your family..."
              placeholderTextColor={colors.textMuted}
              value={inputText}
              onChangeText={handleTextChange}
              multiline
              maxLength={500}
            />

            <TouchableOpacity
              style={[
                styles.sendBtn,
                inputText.trim().length > 0
                  ? [styles.sendBtnActive, { backgroundColor: colors.primary }]
                  : { backgroundColor: colors.surfaceSubtle },
              ]}
              activeOpacity={0.8}
              onPress={handleSend}
              disabled={inputText.trim().length === 0}
            >
              <Feather
                name="send"
                size={18}
                color={inputText.trim().length > 0 ? '#FFFFFF' : colors.textMuted}
              />
            </TouchableOpacity>
          </View>
        </KeyboardAvoidingView>
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  keyboardContainer: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#F1F5F9',
  },
  backBtn: {
    padding: 6,
    marginRight: 8,
  },
  headerTitleContainer: {
    flex: 1,
  },
  headerTitle: {
    fontSize: 17,
    fontWeight: '800',
    color: Colors.textMain,
  },
  headerSubtitle: {
    fontSize: 12,
    color: '#64748B',
    marginTop: 1,
    fontWeight: '500',
  },
  headerRightPlaceholder: {
    width: 36,
  },
  presetsBar: {
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
    paddingVertical: 8,
  },
  presetsList: {
    paddingHorizontal: 16,
    gap: 8,
  },
  presetChip: {
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  presetChipText: {
    fontSize: 13,
    color: Colors.primary,
    fontWeight: '600',
  },
  messagesList: {
    flex: 1,
  },
  messagesContainer: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexGrow: 1,
  },
  messageRow: {
    flexDirection: 'row',
    marginVertical: 4,
  },
  selfRow: {
    justifyContent: 'flex-end',
  },
  otherRow: {
    justifyContent: 'flex-start',
  },
  senderAvatarContainer: {
    marginRight: 8,
    alignSelf: 'flex-end',
  },
  senderAvatarImg: {
    width: 32,
    height: 32,
    borderRadius: 16,
  },
  senderAvatarFallback: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  senderAvatarText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  bubbleWrapper: {
    maxWidth: '75%',
  },
  senderNameText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '600',
    marginBottom: 2,
    marginLeft: 4,
  },
  bubble: {
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  selfBubble: {
    backgroundColor: Colors.primary,
    borderBottomRightRadius: 4,
  },
  otherBubble: {
    backgroundColor: '#FFFFFF',
    borderBottomLeftRadius: 4,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  messageText: {
    fontSize: 15,
    lineHeight: 20,
  },
  selfMessageText: {
    color: '#FFFFFF',
  },
  otherMessageText: {
    color: Colors.textMain,
  },
  timeText: {
    fontSize: 10,
    marginTop: 2,
  },
  selfTimeText: {
    color: '#94A3B8',
    textAlign: 'right',
    marginRight: 4,
  },
  otherTimeText: {
    color: '#94A3B8',
    marginLeft: 4,
  },
  emptyContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingTop: 80,
    paddingHorizontal: 32,
  },
  emptyTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: Colors.textMain,
    marginTop: 12,
  },
  emptySubtitle: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: '#FFFFFF',
    borderTopWidth: 1,
    borderTopColor: '#E2E8F0',
    gap: 10,
  },
  textInput: {
    flex: 1,
    backgroundColor: '#F1F5F9',
    borderRadius: 22,
    paddingHorizontal: 16,
    paddingVertical: 10,
    fontSize: 15,
    color: Colors.textMain,
    maxHeight: 100,
  },
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendBtnActive: {
    backgroundColor: Colors.primary,
  },
  sendBtnDisabled: {
    backgroundColor: '#E2E8F0',
  },
  headerCircleBadge: {
    width: 36,
    height: 36,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
  },
  presetsToggleBtn: {
    width: 36,
    height: 36,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  msgTypeChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    paddingHorizontal: 7,
    paddingVertical: 2.5,
    borderRadius: 999,
    marginBottom: 5,
  },
  msgTypeChipText: {
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  metaTimeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 3,
    paddingHorizontal: 4,
  },
  locationPingBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
