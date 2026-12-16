import React, { useEffect, useState, useMemo } from 'react';
import { Modal, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Button } from '@/components/ui/Button';
import { ChannelCard } from '@/components/ChannelCard';
import { ChannelFormModal } from '@/components/ChannelFormModal';
import { ChannelModal } from '@/components/ChannelModal';
import { useToast } from '@/hooks/useToast';
import { track } from '@/lib/analytics/analytics';
import { useShowError } from '@/hooks/useShowError';
import { useTheme } from '@/hooks/useTheme';
import { useActionModal } from '@/hooks/useActionModal';
import { useAppSelector, useAppDispatch } from '@/store/hooks';
import { selectAllUsersMapById } from '@/store/slices/usersSlice';
import {
  createCustomChannel,
  editCustomChannel,
  deleteCustomChannel,
  refreshChannelInviteCode,
  removeChannelSubscriber,
} from '@/store/actions/channelActions';
import { disconnectUser } from '@/store/actions/connectionsActions';
import { sendCustomCircleInvite } from '@/store/actions/inviteActions';
import { completeTask } from '@/store/actions/taskActions';
import { CUSTOM_CHANNEL_LIMIT, PRIVATE_CIRCLES_NOTICE_VERSION, PRIVATE_CIRCLES_NOTICE_SEEN_KEY } from '@/models/constants';
import {
  selectCurrentUserDailyChannel,
  selectCurrentUserCustomChannels,
} from '@/store/crossSelectors/channelSelectors';
import type { Channel } from '@/models/types';

export function MyChannelsTab() {
  const dispatch = useAppDispatch();
  const { addToast } = useToast();
  const showError = useShowError();
  const { confirm } = useActionModal();
  const { theme } = useTheme();

  const currentUser = useAppSelector((state) => state.users.currentUser);
  const channels = useAppSelector((state) => state.channels.items);
  const usersMap = useAppSelector(selectAllUsersMapById);
  const dailyChannel = useAppSelector(selectCurrentUserDailyChannel);
  const customChannels = useAppSelector(selectCurrentUserCustomChannels);
  const tasks = useAppSelector((state) => state.tasks.items);
  const connections = useAppSelector((state) => state.connections.connections);
  const outgoingCircleInvites = useAppSelector((state) => state.invites.outgoingCircleInvites);

  const customChannelCount = customChannels.length;
  const canCreateChannel = (currentUser?.customChannelCount || 0) < CUSTOM_CHANNEL_LIMIT;
  const existingNames = [
    ...(dailyChannel ? [dailyChannel.name] : []),
    ...customChannels.map((ch) => ch.name),
  ];

  const [channelFormOpen, setChannelFormOpen] = useState(false);
  const [channelFormMode, setChannelFormMode] = useState<'create' | 'edit'>('create');
  const [editingChannel, setEditingChannel] = useState<Channel | undefined>();
  const [channelDetailOpen, setChannelDetailOpen] = useState(false);
  const [selectedChannelId, setSelectedChannelId] = useState<string | null>(null);
  const [removingSubscriberId, setRemovingSubscriberId] = useState<string | null>(null);
  const [invitingCandidateId, setInvitingCandidateId] = useState<string | null>(null);
  const [optimisticInvitedIds, setOptimisticInvitedIds] = useState<string[]>([]);
  const [noticeSeen, setNoticeSeen] = useState(true); // true until loaded from AsyncStorage
  const [learnMoreOpen, setLearnMoreOpen] = useState(false);

  useEffect(() => {
    const key = PRIVATE_CIRCLES_NOTICE_SEEN_KEY(PRIVATE_CIRCLES_NOTICE_VERSION);
    void AsyncStorage.getItem(key).then((val) => {
      setNoticeSeen(val === 'true');
    });
  }, []);

  const dismissNotice = () => {
    setNoticeSeen(true);
    const key = PRIVATE_CIRCLES_NOTICE_SEEN_KEY(PRIVATE_CIRCLES_NOTICE_VERSION);
    void AsyncStorage.setItem(key, 'true');
  };

  const selectedChannel = useMemo(
    () => channels.find((c) => c.id === selectedChannelId) ?? null,
    [channels, selectedChannelId],
  );

  const inviteCandidates = useMemo(() => {
    if (!selectedChannel || !currentUser) return [];
    if (selectedChannel.ownerId !== currentUser.id || selectedChannel.isDaily) return [];

    const connectedUsers = connections
      .map((c) => {
        return usersMap[c.userId];
      })
      .filter((u): u is NonNullable<typeof u> => {
        return Boolean(u);
      });

    return connectedUsers.filter((u) => {
      return !selectedChannel.subscribers.includes(u.id);
    });
  }, [selectedChannel, currentUser, connections, usersMap]);

  const pendingInviteeIds = useMemo(() => {
    if (!selectedChannel) return [];
    const pendingIds = outgoingCircleInvites
      .filter((request) => {
        return request.channelId === selectedChannel.id && request.status === 'pending';
      })
      .map((request) => {
        return request.inviteeId;
      });
    return Array.from(new Set([...pendingIds, ...optimisticInvitedIds]));
  }, [selectedChannel, outgoingCircleInvites, optimisticInvitedIds]);

  useEffect(() => {
    setOptimisticInvitedIds([]);
  }, [selectedChannelId]);

  if (!currentUser) return null;

  const handleCreateChannel = async (data: {
    name: string;
    description: string;
    color: string;
    isPrivate: boolean;
  }) => {
    const createCustomCircleTaskId = tasks.find((t) => t.type === 'create_custom_circle')?.id ?? null;
    try {
      await dispatch(createCustomChannel(data)).unwrap();
      track('circle_created', { is_private: data.isPrivate });
      addToast({ type: 'success', title: 'Circle created!' });
      setChannelFormOpen(false);

      // Auto-complete the create_custom_circle task the first time a circle is created.
      if (createCustomCircleTaskId) {
        dispatch(completeTask(createCustomCircleTaskId));
        setTimeout(() => {
          addToast({ type: 'success', title: "You created your first Circle! 🎉 Time to invite people." });
        }, 5000);
      }
    } catch (err) {
      showError({ action: 'create your Circle', error: err });
    }
  };

  const handleEditChannel = async (data: {
    name: string;
    description: string;
    color: string;
    isPrivate: boolean;
  }) => {
    if (!editingChannel) return;
    try {
      await dispatch(editCustomChannel({ channel: editingChannel, data })).unwrap();
      addToast({ type: 'success', title: 'Circle updated!' });
      setChannelFormOpen(false);
      setEditingChannel(undefined);
    } catch (err) {
      showError({ action: 'update your Circle', error: err });
    }
  };

  const handleDeleteChannel = async (channelId: string) => {
    const ok = await confirm({
      title: 'Delete Circle',
      message: 'This will permanently delete this circle and all its posts. Continue?',
      destructive: true,
    });
    if (!ok) return;
    try {
      await dispatch(deleteCustomChannel(channelId)).unwrap();
      addToast({ type: 'success', title: 'Circle deleted' });
    } catch (err) {
      showError({ action: 'delete your Circle', error: err, context: { channelId } });
    }
  };

  const handleDisconnectSubscriber = async (subscriberId: string) => {
    const ok = await confirm({
      title: 'Disconnect',
      message: 'This will remove them from your Daily Circle and all other circles, and disconnect you. Continue?',
      destructive: true,
    });
    if (!ok) return;
    setRemovingSubscriberId(subscriberId);
    try {
      await dispatch(disconnectUser(subscriberId)).unwrap();
      addToast({ type: 'success', title: 'Disconnected' });
    } catch (err) {
      showError({ action: 'disconnect', error: err, context: { otherUserId: subscriberId } });
    } finally {
      setRemovingSubscriberId(null);
    }
  };

  const handleRemoveSubscriber = async (subscriberId: string) => {
    const ok = await confirm({
      title: 'Remove Member',
      message: 'This will remove them from this circle. Continue?',
      destructive: true,
    });
    if (!ok) return;
    setRemovingSubscriberId(subscriberId);
    try {
      if (!selectedChannel) return;
      await dispatch(
        removeChannelSubscriber({ channelId: selectedChannel.id, subscriberId })
      ).unwrap();
      addToast({ type: 'success', title: 'Member removed' });
    } catch (err) {
      showError({ action: 'remove that member', error: err, context: { subscriberId } });
    } finally {
      setRemovingSubscriberId(null);
    }
  };

  const getRemoveSubscriberHandler = (channel: typeof selectedChannel) => {
    if (!channel || channel.ownerId !== currentUser.id) return undefined;
    return channel.isDaily ? handleDisconnectSubscriber : handleRemoveSubscriber;
  };

  const handleInviteCandidate = async (targetUserId: string) => {
    if (!selectedChannel) return;
    try {
      setInvitingCandidateId(targetUserId);
      await dispatch(
        sendCustomCircleInvite({
          channelId: selectedChannel.id,
          channelName: selectedChannel.name,
          inviteCode: selectedChannel.inviteCode ?? '',
          targetUserId,
        }),
      ).unwrap();
      const invitedUser = usersMap[targetUserId];
      const firstName = invitedUser?.firstName ?? 'They';
      setOptimisticInvitedIds((prev) => {
        return Array.from(new Set([...prev, targetUserId]));
      });
      addToast({ type: 'success', title: `Invite sent to ${firstName}!` });
    } catch (err) {
      showError({ action: 'send your invite', error: err });
    } finally {
      setInvitingCandidateId(null);
    }
  };

  return (
    <>
      {/* One-time private circles notice */}
      {!noticeSeen && (
        <View style={[styles.noticeCard, { backgroundColor: '#f0fdf4', borderColor: '#4ade80' }]}>
          <View style={styles.noticeContent}>
            <Text style={[styles.noticeText, { color: '#15803d' }]}>
              🔒 You can now mark circles as private!
            </Text>
            <Pressable onPress={() => setLearnMoreOpen(true)}>
              <Text style={[styles.noticeLink, { color: '#16a34a' }]}>Learn more</Text>
            </Pressable>
          </View>
          <Pressable onPress={dismissNotice} style={styles.noticeDismiss}>
            <Text style={{ color: '#15803d', fontSize: 16 }}>✕</Text>
          </Pressable>
        </View>
      )}

      {/* Learn More modal about private circles */}
      <Modal visible={learnMoreOpen} transparent animationType="fade">
        <Pressable
          style={styles.learnMoreBackdrop}
          onPress={() => setLearnMoreOpen(false)}
        >
          <Pressable style={[styles.learnMoreSheet, { backgroundColor: '#fff' }]}>
            <Text style={styles.learnMoreTitle}>🔒 Private Circles</Text>
            <Text style={[styles.learnMoreBody, { color: '#374151' }]}>
              By default, your circles are <Text style={{ fontWeight: '700' }}>public</Text> — anyone with the invite link can request to join, and members can share that link with others.
            </Text>
            <Text style={[styles.learnMoreBody, { color: '#374151' }]}>
              When you make a circle <Text style={{ fontWeight: '700' }}>private</Text>:
            </Text>
            <View style={styles.learnMoreList}>
              <Text style={[styles.learnMoreItem, { color: '#374151' }]}>
                {'•  '}Only you (the Host) can invite people directly.
              </Text>
              <Text style={[styles.learnMoreItem, { color: '#374151' }]}>
                {'•  '}The invite link is hidden from members — they can't share it.
              </Text>
              <Text style={[styles.learnMoreItem, { color: '#374151' }]}>
                {'•  '}Your private circle won't be suggested to others when they view your posts.
              </Text>
            </View>
            <Text style={[styles.learnMoreBody, { color: '#374151' }]}>
              Perfect for close-knit groups where you want full control over who's in.
            </Text>
            <Pressable
              onPress={() => {
                setLearnMoreOpen(false);
                dismissNotice();
              }}
              style={[styles.learnMoreButton, { backgroundColor: '#16a34a' }]}
            >
              <Text style={{ color: '#fff', fontWeight: '600', fontSize: 15 }}>Got it!</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {canCreateChannel ? (
        <Button
          onPress={() => {
            setChannelFormMode('create');
            setEditingChannel(undefined);
            setChannelFormOpen(true);
          }}
          style={{ marginBottom: 16 }}
        >
          {`+ New Circle (${customChannelCount}/${CUSTOM_CHANNEL_LIMIT})`}
        </Button>
      ) : (
        <Text style={[styles.limitText, { color: theme.mutedForeground }]}>
          {`You've reached the maximum of ${CUSTOM_CHANNEL_LIMIT} custom circles.`}
        </Text>
      )}

      {dailyChannel && (
        <ChannelCard
          channel={dailyChannel}
          isOwner
          onClick={() => {
            setSelectedChannelId(dailyChannel.id);
            setChannelDetailOpen(true);
          }}
        />
      )}

      {dailyChannel && customChannels.length > 0 && (
        <View style={[styles.separator, { borderColor: theme.border }]} />
      )}

      {customChannels.map((ch) => (
        <ChannelCard
          key={ch.id}
          channel={ch}
          isOwner
          onEdit={() => {
            setChannelFormMode('edit');
            setEditingChannel(ch);
            setChannelFormOpen(true);
          }}
          onDelete={() => handleDeleteChannel(ch.id)}
          onClick={() => {
            setSelectedChannelId(ch.id);
            setChannelDetailOpen(true);
          }}
        />
      ))}

      {!dailyChannel && customChannels.length === 0 && (
        <Text style={[styles.emptyText, { color: theme.mutedForeground }]}>
          You don't have any circles yet.
        </Text>
      )}

      <ChannelFormModal
        isOpen={channelFormOpen}
        onClose={() => {
          setChannelFormOpen(false);
          setEditingChannel(undefined);
        }}
        onSubmit={channelFormMode === 'create' ? handleCreateChannel : handleEditChannel}
        channel={editingChannel}
        mode={channelFormMode}
        existingChannelNames={existingNames}
      />

      {selectedChannel && (
        <ChannelModal
          isOpen={channelDetailOpen}
          onClose={() => {
            setChannelDetailOpen(false);
            setSelectedChannelId(null);
          }}
          channel={selectedChannel}
          isOwner={selectedChannel.ownerId === currentUser.id}
          subscribers={selectedChannel.subscribers
            .map((id) => usersMap[id])
            .filter(Boolean)}
          onRefreshInviteCode={
            selectedChannel.ownerId === currentUser.id && !selectedChannel.isDaily
              ? async () => {
                  try {
                    await dispatch(refreshChannelInviteCode(selectedChannel.id)).unwrap();
                    addToast({ type: 'success', title: 'Invite code refreshed' });
                  } catch (err) {
                    showError({ action: 'refresh the invite', error: err, context: { channelId: selectedChannel.id } });
                  }
                }
              : undefined
          }
          onRemoveSubscriber={getRemoveSubscriberHandler(selectedChannel)}
          removeSubscriberLabel={selectedChannel.isDaily ? 'Disconnect' : 'Remove'}
          removingSubscriberId={removingSubscriberId}
          inviteCandidates={inviteCandidates}
          pendingInviteeIds={pendingInviteeIds}
          onInviteCandidate={handleInviteCandidate}
          invitingCandidateId={invitingCandidateId}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
    paddingTop: 24,
    fontStyle: 'italic',
  },
  limitText: {
    fontSize: 13,
    textAlign: 'center',
    marginBottom: 16,
    fontStyle: 'italic',
  },
  separator: {
    borderTopWidth: 1,
    marginTop: 6,
    marginBottom: 12,
  },
  noticeCard: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  noticeContent: {
    flex: 1,
    gap: 2,
  },
  noticeText: {
    fontSize: 13,
    fontWeight: '600',
  },
  noticeLink: {
    fontSize: 13,
    textDecorationLine: 'underline',
  },
  noticeDismiss: {
    padding: 4,
  },
  learnMoreBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  learnMoreSheet: {
    borderRadius: 16,
    padding: 24,
    gap: 12,
    width: '100%',
    maxWidth: 400,
  },
  learnMoreTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#111827',
    marginBottom: 4,
  },
  learnMoreBody: {
    fontSize: 14,
    lineHeight: 21,
  },
  learnMoreList: {
    gap: 6,
    paddingLeft: 4,
  },
  learnMoreItem: {
    fontSize: 14,
    lineHeight: 21,
  },
  learnMoreButton: {
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    marginTop: 8,
  },
});
