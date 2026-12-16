import React, { useState, useCallback, useEffect } from 'react';
import { Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAppDispatch, useAppSelector } from '@/store/hooks';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { useShowError } from '@/hooks/useShowError';
import { useMessageDraft } from '@/hooks/useMessageDraft';
import { newPrivateNoteDraftScope } from '@/lib/drafts';
import { sendPrivateNote } from '@/store/actions/privateNoteActions';
import { ModalKeyboardView, useModalSheetPadding } from '@/components/ModalKeyboardView';

interface PrivateNoteModalProps {
	visible: boolean;
	onClose: () => void;
	postId: string;
	postAuthorId: string;
	authorFirstName: string | undefined;
}

/**
 * Bottom-sheet modal that lets a visitor compose and send a private note to
 * the post author.
 *
 * Uses ModalKeyboardView + useModalSheetPadding for cross-platform keyboard
 * handling. See src/components/ModalKeyboardView.tsx for the full explanation.
 */
export function PrivateNoteModal({
	visible,
	onClose,
	postId,
	postAuthorId,
	authorFirstName,
}: PrivateNoteModalProps) {
	const dispatch = useAppDispatch();
	const { theme } = useTheme();
	const { addToast } = useToast();
	const showError = useShowError();
	const insets = useSafeAreaInsets();

	const [text, setText] = useState('');
	const [sending, setSending] = useState(false);
	const sheetBottomPadding = useModalSheetPadding(insets.bottom + 16);

	const currentUserId = useAppSelector((state) => state.users.currentUser?.id);
	const isDemo = useAppSelector((state) => state.demo.isActive);

	// An unsent note stays on this device when the sheet closes, and comes back when it reopens.
	const { beginSend } = useMessageDraft({
		userId: isDemo ? null : currentUserId,
		scope: newPrivateNoteDraftScope(postId),
		enabled: visible,
		text,
		setText,
	});
	// Closed: empty the field (its text is already saved) so the next open shows what is saved now.
	useEffect(() => {
		if (!visible) setText('');
	}, [visible]);

	const handleClose = useCallback(() => {
		onClose();
	}, [onClose]);

	const handleSend = useCallback(async () => {
		const trimmed = text.trim();
		if (!trimmed || !postAuthorId) return;
		setSending(true);
		// Its saved draft goes now and the field empties: offline, the send below never settles, so
		// waiting for it would write the text back as a draft and let it be sent twice. A failed
		// send puts the text back, which saves it again.
		beginSend();
		setText('');
		try {
			await dispatch(sendPrivateNote({ postId, hostId: postAuthorId, text })).unwrap();
			onClose();
			addToast({ type: 'success', title: 'Note sent!' });
		} catch (err) {
			setText((current) => current || text);
			showError({ action: 'send your note', error: err, context: { postId } });
		} finally {
			setSending(false);
		}
	}, [text, postAuthorId, postId, dispatch, onClose, addToast, showError, beginSend]);

	const sheetContent = (
		<Pressable style={styles.backdrop} onPress={handleClose}>
			<View
				style={[
					styles.sheet,
					{ backgroundColor: theme.card, paddingBottom: sheetBottomPadding },
				]}
				onStartShouldSetResponder={() => { return true; }}
			>
						{/* Header */}
				<View style={[styles.header, { borderBottomColor: theme.border }]}>
					<Text style={[styles.title, { color: theme.foreground }]}>
						Private note to {authorFirstName ?? 'host'}
					</Text>
					<Pressable onPress={handleClose} hitSlop={8}>
						<Text style={[styles.closeBtn, { color: theme.mutedForeground }]}>✕</Text>
					</Pressable>
				</View>

				{/* Body */}
				<View style={styles.body}>
					<Text style={[styles.nudge, { color: theme.mutedForeground }]}>
						Want to tell {authorFirstName ?? 'them'} something just between you two?
					</Text>
					<TextInput
						style={[
							styles.input,
							{
								backgroundColor: theme.background,
								borderColor: theme.border,
								color: theme.foreground,
							},
						]}
						placeholder='Write your note…'
						placeholderTextColor={theme.mutedForeground}
						value={text}
						onChangeText={setText}
						multiline
						maxLength={500}
						editable={!sending}
						autoFocus
					/>
					<Pressable
						style={[
							styles.sendButton,
							{
								backgroundColor:
									text.trim() && !sending ? theme.primary : theme.muted,
							},
						]}
						onPress={handleSend}
						disabled={!text.trim() || sending}
					>
						<Text style={[styles.sendText, { color: theme.primaryForeground }]}>
							{sending ? 'Sending…' : 'Send note'}
						</Text>
					</Pressable>
					{sending ? (
						<Text style={[styles.sendingHint, { color: theme.mutedForeground }]}>
							If you're offline, it'll send when you're back online.
						</Text>
					) : null}
				</View>
			</View>
		</Pressable>
	);

	return (
		<Modal visible={visible} transparent animationType='slide' onRequestClose={handleClose}>
			<ModalKeyboardView>
				{sheetContent}
			</ModalKeyboardView>
		</Modal>
	);
}

const styles = StyleSheet.create({
	backdrop: {
		flex: 1,
		backgroundColor: 'rgba(0,0,0,0.5)',
		justifyContent: 'flex-end',
	},
	sheet: {
		borderTopLeftRadius: 20,
		borderTopRightRadius: 20,
		shadowColor: '#000',
		shadowOffset: { width: 0, height: -4 },
		shadowOpacity: 0.15,
		shadowRadius: 12,
		elevation: 8,
	},
	header: {
		flexDirection: 'row',
		justifyContent: 'space-between',
		alignItems: 'center',
		paddingHorizontal: 20,
		paddingVertical: 16,
		borderBottomWidth: 1,
	},
	title: {
		fontSize: 16,
		fontWeight: '600',
	},
	closeBtn: {
		fontSize: 18,
		fontWeight: '600',
	},
	body: {
		padding: 20,
		gap: 14,
	},
	nudge: {
		fontSize: 13,
		lineHeight: 18,
	},
	sendingHint: {
		fontSize: 13,
		lineHeight: 18,
		textAlign: 'center',
	},
	input: {
		borderWidth: 1,
		borderRadius: 12,
		paddingHorizontal: 14,
		paddingVertical: 12,
		fontSize: 15,
		lineHeight: 22,
		minHeight: 100,
		maxHeight: 200,
		textAlignVertical: 'top',
	},
	sendButton: {
		paddingVertical: 13,
		borderRadius: 12,
		alignItems: 'center',
		justifyContent: 'center',
	},
	sendText: {
		fontSize: 15,
		fontWeight: '600',
	},
});
