import React, { useState, useRef, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  TouchableOpacity,
  KeyboardAvoidingView,
  Platform,
  StatusBar,
  FlatList,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '../theme/ThemeContext';
import { BorderRadius, MIN_TOUCH_TARGET, Spacing } from '../theme/layout';
import {
  Avatar,
  Banner,
  Card,
  EmptyState,
  Icon,
  IconButton,
  ListItem,
} from '../ui';
import { useTranslation } from '../i18n';
import { MemberData } from '../models/Member';
import { ChatMessage, DirectChatMessage } from '../models/Chat';
import { formatLocalTime } from '../utils/dateUtils';
import { hapticService } from '../services/HapticService';

export interface ChatTabScreenProps {
  currentUserId: string;
  circleName: string;
  members: MemberData[];
  nicknames?: Record<string, string>;
  groupMessages: ChatMessage[];
  directMessages: DirectChatMessage[];
  groupTypingUsers?: Record<string, string>;
  directTypingPeerIds?: Record<string, boolean>;
  unreadGroupCount?: number;
  unreadDirectCounts?: Record<string, number>;
  isOffline?: boolean;
  initialPeerId?: string | null;
  onSendGroupMessage: (content: string, messageType?: 'text' | 'preset' | 'location') => void;
  onSendDirectMessage: (recipientId: string, content: string, messageType?: 'text' | 'preset' | 'location') => void;
  onShareLocation: (recipientId?: string) => void;
  onGroupTyping?: (isTyping: boolean) => void;
  onDirectTyping?: (recipientId: string, isTyping: boolean) => void;
  onMarkThreadRead?: (threadId: 'group' | string) => void;
}

type ActiveThread =
  | { type: 'inbox' }
  | { type: 'group' }
  | { type: 'direct'; member: MemberData };

export const ChatTabScreen: React.FC<ChatTabScreenProps> = React.memo(({
  currentUserId,
  circleName,
  members = [],
  nicknames = {},
  groupMessages = [],
  directMessages = [],
  groupTypingUsers = {},
  directTypingPeerIds = {},
  unreadGroupCount = 0,
  unreadDirectCounts = {},
  isOffline = false,
  initialPeerId,
  onSendGroupMessage,
  onSendDirectMessage,
  onShareLocation,
  onGroupTyping,
  onDirectTyping,
  onMarkThreadRead,
}) => {
  const { colors, simpleMode } = useTheme();
  const { t } = useTranslation();
  const insets = useSafeAreaInsets();
  const headerTop =
    (Platform.OS === 'android'
      ? Math.max(insets.top, StatusBar.currentHeight || 28)
      : Math.max(insets.top, 44)) + Spacing.sm;

  const [thread, setThread] = useState<ActiveThread>(() => {
    if (initialPeerId) {
      const m = members.find((mem) => mem.id === initialPeerId);
      if (m) return { type: 'direct', member: m };
    }
    return { type: 'inbox' };
  });

  const [draft, setDraft] = useState('');
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const otherMembers = useMemo(
    () => members.filter((m) => m.id !== currentUserId),
    [members, currentUserId]
  );

  const getDisplayName = (m: MemberData) => nicknames[m.id] || m.fullName;

  const lastGroupMsg = groupMessages[groupMessages.length - 1];
  const groupTypingNames = Object.values(groupTypingUsers);

  const quickPresets = useMemo(
    () => [
      t('chat.presets.onMyWay'),
      t('chat.presets.reachedSafely'),
      t('chat.presets.needPickup'),
    ],
    [t]
  );

  const handleDraftChange = (text: string) => {
    setDraft(text);
    if (thread.type === 'group') {
      onGroupTyping?.(text.length > 0);
    } else if (thread.type === 'direct') {
      onDirectTyping?.(thread.member.id, text.length > 0);
    }
    if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
    typingTimerRef.current = setTimeout(() => {
      if (thread.type === 'group') onGroupTyping?.(false);
      else if (thread.type === 'direct') onDirectTyping?.(thread.member.id, false);
    }, 2500);
  };

  const handleSend = (textToSend?: string, msgType: 'text' | 'preset' = 'text') => {
    const content = (textToSend ?? draft).trim();
    if (!content) return;
    hapticService.light();
    if (thread.type === 'group') {
      onSendGroupMessage(content, msgType);
      onGroupTyping?.(false);
    } else if (thread.type === 'direct') {
      onSendDirectMessage(thread.member.id, content, msgType);
      onDirectTyping?.(thread.member.id, false);
    }
    if (!textToSend) setDraft('');
  };

  // ── INBOX VIEW ─────────────────────────────────────────────────────────────
  if (thread.type === 'inbox') {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <View
          style={[
            styles.header,
            {
              paddingTop: headerTop,
              backgroundColor: colors.card,
              borderBottomColor: colors.cardBorder,
            },
          ]}
        >
          <View style={styles.headerText}>
            <Text
              maxFontSizeMultiplier={2}
              style={[styles.headerTitle, { color: colors.textMain, fontSize: simpleMode ? 24 : 22 }]}
            >
              {t('chat.title')}
            </Text>
            <Text maxFontSizeMultiplier={2} style={[styles.headerSub, { color: colors.textMuted }]}>
              {t('chat.subtitle')}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={styles.inboxScroll}>
          {isOffline ? <Banner message={t('common.offlineBanner')} tone="warning" /> : null}

          {/* Circle Group Chat Card */}
          <Card
            onPress={() => {
              onMarkThreadRead?.('group');
              setThread({ type: 'group' });
            }}
          >
            <ListItem
              title={t('chat.circleChatTitle', { name: circleName })}
              subtitle={
                groupTypingNames.length > 0
                  ? t('chat.typing', { name: groupTypingNames[0] })
                  : lastGroupMsg
                  ? `${lastGroupMsg.userName}: ${lastGroupMsg.content}`
                  : t('chat.emptyBody')
              }
              leading={
                <View style={[styles.groupIcon, { backgroundColor: colors.primaryLight }]}>
                  <Icon name="users" size={22} color={colors.primary} />
                </View>
              }
              trailing={
                unreadGroupCount > 0 ? (
                  <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                    <Text maxFontSizeMultiplier={1.4} style={styles.unreadText}>
                      {unreadGroupCount}
                    </Text>
                  </View>
                ) : null
              }
              showChevron
            />
          </Card>

          <Text
            maxFontSizeMultiplier={2}
            style={[styles.sectionLabel, { color: colors.textMuted }]}
          >
            {t('chat.directMessagesTitle')}
          </Text>

          {otherMembers.length === 0 ? (
            <EmptyState
              icon="message-circle"
              title={t('chat.emptyTitle')}
              body={t('map.noMembersBody')}
            />
          ) : (
            <Card padding={Spacing.sm}>
              {otherMembers.map((member, idx) => {
                const memberMsgs = directMessages.filter(
                  (m) => m.senderId === member.id || m.recipientId === member.id
                );
                const lastDm = memberMsgs[memberMsgs.length - 1];
                const unread = unreadDirectCounts[member.id] || 0;
                const isTyping = Boolean(directTypingPeerIds[member.id]);
                const name = getDisplayName(member);

                return (
                  <React.Fragment key={member.id}>
                    {idx > 0 ? (
                      <View style={[styles.divider, { backgroundColor: colors.divider }]} />
                    ) : null}
                    <ListItem
                      title={name}
                      subtitle={
                        isTyping
                          ? t('chat.typing', { name })
                          : lastDm
                          ? lastDm.content
                          : 'Tap to send a message'
                      }
                      leading={
                        <Avatar
                          name={name}
                          avatarUrl={member.avatarUrl}
                          size={44}
                          showOnlineDot
                          isOnline={member.isOnline}
                        />
                      }
                      trailing={
                        unread > 0 ? (
                          <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                            <Text maxFontSizeMultiplier={1.4} style={styles.unreadText}>
                              {unread}
                            </Text>
                          </View>
                        ) : null
                      }
                      showChevron
                      onPress={() => {
                        onMarkThreadRead?.(member.id);
                        setThread({ type: 'direct', member });
                      }}
                    />
                  </React.Fragment>
                );
              })}
            </Card>
          )}
        </ScrollView>
      </View>
    );
  }

  // ── THREAD VIEW ────────────────────────────────────────────────────────────
  const isGroup = thread.type === 'group';
  const threadTitle = isGroup
    ? t('chat.circleChatTitle', { name: circleName })
    : getDisplayName(thread.member);

  const threadMessages = isGroup
    ? groupMessages.map((m) => ({
        id: m.id,
        senderId: m.userId,
        senderName: m.userName,
        content: m.content,
        createdAt: m.createdAt,
        isMe: m.userId === currentUserId,
      }))
    : directMessages
        .filter(
          (m) =>
            m.senderId === thread.member.id || m.recipientId === thread.member.id
        )
        .map((m) => ({
          id: m.id,
          senderId: m.senderId,
          senderName: m.senderName,
          content: m.content,
          createdAt: m.createdAt,
          isMe: m.senderId === currentUserId,
        }));

  const isSomeoneTyping = isGroup
    ? groupTypingNames.length > 0
    : Boolean(directTypingPeerIds[thread.member.id]);

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: colors.background }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <View
        style={[
          styles.header,
          {
            paddingTop: headerTop,
            backgroundColor: colors.card,
            borderBottomColor: colors.cardBorder,
          },
        ]}
      >
        <IconButton
          icon="arrow-left"
          accessibilityLabel={t('common.back')}
          onPress={() => setThread({ type: 'inbox' })}
        />
        <View style={styles.headerText}>
          <Text
            maxFontSizeMultiplier={2}
            style={[styles.headerTitle, { color: colors.textMain, fontSize: simpleMode ? 20 : 18 }]}
          >
            {threadTitle}
          </Text>
          {isSomeoneTyping ? (
            <Text maxFontSizeMultiplier={1.8} style={[styles.typingText, { color: colors.primary }]}>
              {isGroup
                ? t('chat.typing', { name: groupTypingNames[0] })
                : t('chat.someoneTyping')}
            </Text>
          ) : null}
        </View>
        <IconButton
          icon="map-pin"
          accessibilityLabel={t('chat.shareLocation')}
          onPress={() => {
            hapticService.medium();
            onShareLocation(isGroup ? undefined : thread.member.id);
          }}
        />
      </View>

      <FlatList
        data={threadMessages}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.messagesList}
        ListEmptyComponent={
          <EmptyState
            icon="message-square"
            title={t('chat.emptyTitle')}
            body={t('chat.emptyBody')}
          />
        }
        renderItem={({ item }) => (
          <View
            style={[
              styles.bubbleRow,
              item.isMe ? styles.bubbleRowMe : styles.bubbleRowOther,
            ]}
          >
            <View
              style={[
                styles.bubble,
                {
                  backgroundColor: item.isMe ? colors.primary : colors.card,
                  borderColor: item.isMe ? colors.primary : colors.cardBorder,
                },
              ]}
            >
              {isGroup && !item.isMe ? (
                <Text
                  maxFontSizeMultiplier={1.6}
                  style={[styles.senderName, { color: colors.primary }]}
                >
                  {item.senderName}
                </Text>
              ) : null}
              <Text
                maxFontSizeMultiplier={2}
                style={[
                  styles.msgText,
                  {
                    color: item.isMe ? '#FFFFFF' : colors.textMain,
                    fontSize: simpleMode ? 17 : 15,
                  },
                ]}
              >
                {item.content}
              </Text>
              <Text
                maxFontSizeMultiplier={1.4}
                style={[
                  styles.timeText,
                  { color: item.isMe ? 'rgba(255,255,255,0.8)' : colors.textMuted },
                ]}
              >
                {formatLocalTime(new Date(item.createdAt))}
              </Text>
            </View>
          </View>
        )}
      />

      {/* Quick Status Presets */}
      <View style={[styles.presetsWrap, { borderTopColor: colors.cardBorder, backgroundColor: colors.card }]}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.presetsRow}>
          {quickPresets.map((preset) => (
            <TouchableOpacity
              key={preset}
              onPress={() => handleSend(preset, 'preset')}
              accessibilityRole="button"
              accessibilityLabel={`Send quick status: ${preset}`}
              style={[
                styles.presetChip,
                {
                  backgroundColor: colors.surfaceSubtle,
                  borderColor: colors.cardBorder,
                },
              ]}
            >
              <Text maxFontSizeMultiplier={1.6} style={[styles.presetText, { color: colors.textMain }]}>
                {preset}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>

        {/* Composer */}
        <View style={styles.composerRow}>
          <TextInput
            value={draft}
            onChangeText={handleDraftChange}
            placeholder={t('chat.placeholder')}
            placeholderTextColor={colors.textMuted}
            onSubmitEditing={() => handleSend()}
            style={[
              styles.input,
              {
                backgroundColor: colors.inputBg,
                borderColor: colors.inputBorder,
                color: colors.textMain,
                fontSize: simpleMode ? 17 : 15,
              },
            ]}
          />
          <IconButton
            icon="send"
            color={colors.primary}
            accessibilityLabel={t('chat.send')}
            onPress={() => handleSend()}
          />
        </View>
      </View>
    </KeyboardAvoidingView>
  );
});

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingHorizontal: Spacing.base,
    paddingBottom: Spacing.md,
    borderBottomWidth: 1,
  },
  headerText: {
    flex: 1,
    gap: 2,
  },
  headerTitle: {
    fontWeight: '800',
  },
  headerSub: {
    fontSize: 13,
  },
  typingText: {
    fontSize: 12,
    fontWeight: '600',
  },
  inboxScroll: {
    padding: Spacing.base,
    paddingBottom: 120,
    gap: Spacing.md,
  },
  groupIcon: {
    width: 44,
    height: 44,
    borderRadius: BorderRadius.full,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: Spacing.xs,
  },
  divider: {
    height: 1,
    marginHorizontal: Spacing.xs,
  },
  unreadBadge: {
    minWidth: 24,
    height: 24,
    borderRadius: 12,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  unreadText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '800',
  },
  messagesList: {
    padding: Spacing.base,
    gap: Spacing.sm,
    flexGrow: 1,
  },
  bubbleRow: {
    flexDirection: 'row',
  },
  bubbleRowMe: {
    justifyContent: 'flex-end',
  },
  bubbleRowOther: {
    justifyContent: 'flex-start',
  },
  bubble: {
    maxWidth: '80%',
    borderRadius: BorderRadius.card,
    borderWidth: 1,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm + 2,
    gap: 4,
  },
  senderName: {
    fontSize: 12,
    fontWeight: '700',
  },
  msgText: {
    lineHeight: 21,
  },
  timeText: {
    fontSize: 11,
    alignSelf: 'flex-end',
  },
  presetsWrap: {
    borderTopWidth: 1,
    paddingTop: Spacing.sm,
    paddingBottom: Spacing.md,
    gap: Spacing.sm,
  },
  presetsRow: {
    paddingHorizontal: Spacing.base,
    gap: Spacing.sm,
  },
  presetChip: {
    minHeight: 40,
    paddingHorizontal: Spacing.md,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  presetText: {
    fontSize: 13,
    fontWeight: '600',
  },
  composerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.base,
  },
  input: {
    flex: 1,
    minHeight: MIN_TOUCH_TARGET,
    borderRadius: BorderRadius.full,
    borderWidth: 1,
    paddingHorizontal: Spacing.base,
  },
});

