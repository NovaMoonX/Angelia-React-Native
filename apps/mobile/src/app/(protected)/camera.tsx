import React, { useRef, useState, useCallback, useEffect, useMemo } from 'react';
import { ActivityIndicator, Animated, Linking, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector, Gesture, GestureHandlerRootView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useBackReturnsToSharedComposer } from '@/hooks/useBackReturnsToSharedComposer';
import { Feather } from '@expo/vector-icons';
import { StatusBar } from 'expo-status-bar';
import { Camera, useCameraDevice, useCameraFormat, useCameraPermission, useMicrophonePermission } from 'react-native-vision-camera';
import type { CameraPosition, PhotoFile, VideoFile } from 'react-native-vision-camera';
import type { Orientation } from 'react-native-vision-camera';
import type { MediaFile } from '@/components/PostCreateMediaUploader';
import { generateId } from '@/utils/generateId';
import { compressImage } from '@/utils/compressImage';
import { generateVideoThumbnailFileUri } from '@/utils/generateVideoThumbnail';
import { checkVideo } from '@/lib/media/videoLimits';
import { isPermissionBlocked } from '@/lib/media/permissionBlocked';
import { deleteAsync, getInfoAsync } from 'expo-file-system/legacy';
import { useToast } from '@/hooks/useToast';
import { trackMediaAttached, trackMediaRefused } from '@/lib/analytics/media';
import { useShowError } from '@/hooks/useShowError';
import { MAX_FILES, MAX_VIDEO_SECONDS, VIDEO_TARGET_BITRATE_MBPS } from '@/models/constants';

const CAMERA_OFF_MESSAGE = 'Camera is off for Angelia.';
const MIC_OFF_MESSAGE = 'Turn on the microphone in Settings to record video.';

function decodeMediaParam(value: string): MediaFile[] {
	try {
		return JSON.parse(value) as MediaFile[];
	} catch {
		return JSON.parse(decodeURIComponent(value)) as MediaFile[];
	}
}

function encodeMediaParam(files: MediaFile[]): string {
	return encodeURIComponent(JSON.stringify(files));
}

export default function CameraScreen() {
	const router = useRouter();
	const insets = useSafeAreaInsets();
	const params = useLocalSearchParams<{
		editPostId?: string;
		existingMedia?: string;
		existingText?: string;
		existingChannel?: string;
		existingTier?: string;
		existingPendingStatus?: string;
		shareId?: string;
	}>();

	const existingMedia = useMemo<MediaFile[]>(() => {
		if (!params.existingMedia) return [];
		try {
			return decodeMediaParam(params.existingMedia);
		} catch {
			return [];
		}
	}, [params.existingMedia]);

	const [position, setPosition] = useState<CameraPosition>('back');
	const [flash, setFlash] = useState<'off' | 'on'>('off');
	const [recording, setRecording] = useState(false);
	const [recordingSeconds, setRecordingSeconds] = useState(0);
	const [videoMode, setVideoMode] = useState(false);
	const [micHintVisible, setMicHintVisible] = useState(false);
	// True once the system won't ask again, so the only way on is Settings. Android reports "denied"
	// for a camera it has never asked about, so this is decided in isPermissionBlocked, not by status alone.
	const [cameraBlocked, setCameraBlocked] = useState(() =>
		isPermissionBlocked({ platform: Platform.OS, status: Camera.getCameraPermissionStatus(), requested: false }),
	);
	const [capturedPhotos, setCapturedPhotos] = useState<MediaFile[]>([]);
	const [zoom, setZoom] = useState(1);
	const [previewOrientation, setPreviewOrientation] = useState<Orientation>('portrait');
	const startZoom = useRef(1);
	const zoomLabelOpacity = useRef(new Animated.Value(0)).current;
	const camera = useRef<Camera>(null);
	const { addToast } = useToast();
	const showError = useShowError();

	// Capture feedback animations:
	// shutterScale: button press-in (0.82) → spring back (1.0)
	// edgeGlow: brief amber ring at the camera frame edges
	const shutterScale = useRef(new Animated.Value(1)).current;
	const edgeGlow = useRef(new Animated.Value(0)).current;

	// Computed animated styles to avoid inline animation warnings
	const shutterScaleStyle = useMemo(() => ({ transform: [{ scale: shutterScale }] }), []);

	// Orientation → rotation degrees for UI controls
	const iconRotation = useMemo(() => {
		if (previewOrientation === 'landscape-right') return '-90deg';
		if (previewOrientation === 'landscape-left') return '90deg';
		if (previewOrientation === 'portrait-upside-down') return '180deg';
		return '0deg';
	}, [previewOrientation]);
	const iconRotateStyle = useMemo(() => ({ transform: [{ rotate: iconRotation }] }), [iconRotation]);

	const { hasPermission: hasCameraPermission, requestPermission: requestCamera } = useCameraPermission();
	const { hasPermission: hasMicPermission, requestPermission: requestMic } = useMicrophonePermission();

	const device = useCameraDevice(position);
	// 1080p at 30 fps keeps a minute of video around 45 MB. Photos keep their own best size.
	const format = useCameraFormat(device, [
		{ videoResolution: { width: 1920, height: 1080 } },
		{ fps: 30 },
		{ photoResolution: 'max' },
	]);
	const fps = format ? Math.max(format.minFps, Math.min(30, format.maxFps)) : undefined;
	const minZoom = device?.minZoom ?? 1;
	const maxZoom = Math.min(device?.maxZoom ?? 8, 8);

	const totalCount = existingMedia.length + capturedPhotos.length;
	const atMax = totalCount >= MAX_FILES;

	// Request microphone permission on mount whenever camera is already granted
	// but mic hasn't been approved yet — this ensures the Video mode toggle appears.
	useEffect(() => {
		if (hasCameraPermission && !hasMicPermission) {
			requestMic();
		}
	}, [hasCameraPermission, hasMicPermission, requestMic]);

	// Recording timer
	useEffect(() => {
		if (!recording) {
			setRecordingSeconds(0);
			return;
		}
		const interval = setInterval(() => {
			setRecordingSeconds((prev) => prev + 1);
		}, 1000);
		return () => clearInterval(interval);
	}, [recording]);

	// Auto-stop recording once the limit is reached
	useEffect(() => {
		if (recording && recordingSeconds >= MAX_VIDEO_SECONDS) {
			void camera.current?.stopRecording();
			trackMediaRefused('post', 'too_long', 'video/mp4');
			addToast({ type: 'info', title: `Video capped at ${MAX_VIDEO_SECONDS}s ⏱️` });
		}
	}, [recording, recordingSeconds]);

	const formatSeconds = (secs: number) => {
		const m = Math.floor(secs / 60)
			.toString()
			.padStart(2, '0');
		const s = (secs % 60).toString().padStart(2, '0');
		return `${m}:${s}`;
	};

	const handleRequestPermissions = useCallback(async () => {
		const granted = await requestCamera();
		if (!granted) {
			// Once the system won't ask again, show the way to Settings instead of a dead button.
			setCameraBlocked(
				isPermissionBlocked({ platform: Platform.OS, status: Camera.getCameraPermissionStatus(), requested: true }),
			);
			return;
		}
		await requestMic();
	}, [requestCamera, requestMic]);

	const openSettings = useCallback(() => {
		void Linking.openSettings();
	}, []);

	const handleVideoModePress = useCallback(async () => {
		if (hasMicPermission) {
			setVideoMode(true);
			return;
		}
		// Video needs the microphone. Ask first (the system prompt is the answer on a first run); only
		// when it's refused, or won't ask, say how to turn it on.
		const granted = await requestMic();
		setMicHintVisible(!granted);
		if (granted) setVideoMode(true);
	}, [hasMicPermission, requestMic]);

	// Flash zoom label briefly when zoom changes
	const flashZoomLabel = useCallback(() => {
		zoomLabelOpacity.setValue(1);
		Animated.timing(zoomLabelOpacity, { toValue: 0, duration: 1200, delay: 600, useNativeDriver: true }).start();
	}, [zoomLabelOpacity]);

	// Pinch-to-zoom gesture
	const pinchGesture = useMemo(() => {
		return Gesture.Pinch()
			.onStart(() => {
				startZoom.current = zoom;
			})
			.onUpdate((e) => {
				const next = Math.min(Math.max(startZoom.current * e.scale, minZoom), maxZoom);
				setZoom(next);
				flashZoomLabel();
			})
			.runOnJS(true);
	}, [zoom, minZoom, maxZoom, flashZoomLabel]);

	const togglePosition = () => {
		setPosition((prev) => (prev === 'back' ? 'front' : 'back'));
		setZoom(minZoom);
	};

	const toggleFlash = () => setFlash((prev) => (prev === 'off' ? 'on' : 'off'));

	const confirmCaptures = useCallback(
		(extra?: MediaFile) => {
			const newPhotos = extra ? [...capturedPhotos, extra] : capturedPhotos;
			const allMedia = [...existingMedia, ...newPhotos].slice(0, MAX_FILES);
			router.replace({
				pathname: '/(protected)/post/new',
				params: {
					editPostId: params.editPostId,
					capturedMedia: encodeMediaParam(allMedia),
					existingText: params.existingText,
					existingChannel: params.existingChannel,
					existingTier: params.existingTier,
					existingPendingStatus: params.existingPendingStatus,
					shareId: params.shareId,
				},
			});
		},
		[
			capturedPhotos,
			existingMedia,
			params.existingChannel,
			params.existingPendingStatus,
			params.shareId,
			params.existingText,
			params.existingTier,
			router,
		],
	);

	const handleCloseCamera = useCallback(() => {
		confirmCaptures();
	}, [confirmCaptures]);

	useBackReturnsToSharedComposer(params.shareId, handleCloseCamera);

	const takePhoto = async () => {
		if (!camera.current || atMax) return;
		try {
			const photo: PhotoFile = await camera.current.takePhoto({ flash });
			const rawUri = `file://${photo.path}`;

			// ── Capture feedback ──────────────────────────────────────────────────
			// 1. Shutter button press-in effect (scale down → spring back)
			Animated.sequence([
				Animated.timing(shutterScale, { toValue: 0.82, duration: 70, useNativeDriver: true }),
				Animated.spring(shutterScale, { toValue: 1, friction: 5, tension: 120, useNativeDriver: true }),
			]).start();
			// 2. Edge glow ring: flashes amber at the camera frame border
			Animated.sequence([
				Animated.timing(edgeGlow, { toValue: 1, duration: 80, useNativeDriver: true }),
				Animated.timing(edgeGlow, { toValue: 0, duration: 300, useNativeDriver: true }),
			]).start();

			const { uri: compressedUri } = await compressImage(rawUri, 'image/jpeg');
			const file: MediaFile = { uri: compressedUri, name: `photo-${generateId()}.jpg`, type: 'image/jpeg', caption: null };
			trackMediaAttached('post', 'camera', [file.type]);
			const newCount = totalCount + 1;
			if (newCount >= MAX_FILES) {
				// Immediately confirm once we hit the limit
				confirmCaptures(file);
			} else {
				setCapturedPhotos((prev) => [...prev, file]);
			}
		} catch (err) {
			// CaptureAbortedError means the user or system cancelled — ignore silently
			if (err instanceof Error && err.message.includes('aborted')) return;
			showError({ action: 'take that photo', error: err });
		}
	};

	const startRecording = () => {
		if (!camera.current || recording) return;
		setRecording(true);
		camera.current.startRecording({
			flash: flash === 'on' ? 'on' : 'off',
			// H.264 in an mp4 plays everywhere (HEVC is ignored on Android for now).
			videoCodec: 'h264',
			fileType: 'mp4',
			onRecordingFinished: async (video: VideoFile) => {
				setRecording(false);
				const uri = `file://${video.path}`;
				// Same limits as the gallery, checked before the clip is attached.
				let sizeBytes: number | null = null;
				try {
					const info = await getInfoAsync(uri);
					sizeBytes = info.exists && typeof info.size === 'number' ? info.size : null;
				} catch {
					sizeBytes = null;
				}
				// A reported duration of 0 means the recorder doesn't know, not an empty clip; the recorder
				// stops at the limit itself, so an unknown length is fine when the file can be read.
				const thumbnailUri = await generateVideoThumbnailFileUri(uri);
				const problem = checkVideo({
					durationSeconds: video.duration,
					sizeBytes,
					thumbnailOk: thumbnailUri != null || sizeBytes != null,
					requireDuration: false,
					platform: Platform.OS,
				});
				if (problem) {
					addToast({ type: 'error', title: problem.message });
					// The clip isn't attached, so don't leave it (and its thumbnail) in the cache.
					await deleteAsync(uri, { idempotent: true }).catch(() => {});
					if (thumbnailUri) await deleteAsync(thumbnailUri, { idempotent: true }).catch(() => {});
					return;
				}
				const file: MediaFile = {
					uri,
					name: `video-${generateId()}.mp4`,
					type: 'video/mp4',
					thumbnailUri,
					caption: null,
				};
				trackMediaAttached('post', 'camera', [file.type]);
				const newCount = totalCount + 1;
				if (newCount >= MAX_FILES) {
					confirmCaptures(file);
				} else {
					setCapturedPhotos((prev) => [...prev, file]);
				}
			},
			onRecordingError: (error) => {
				setRecording(false);
				showError({ action: 'record that video', error });
			},
		});
	};

	const stopRecording = async () => {
		if (!camera.current || !recording) return;
		await camera.current.stopRecording();
	};

	// ── Permission denied ──────────────────────────────────────────────────────
	if (!hasCameraPermission) {
		return (
			<View style={[styles.container, { paddingTop: insets.top }]}>
				{/* The screen is near-black in both themes, so the status bar glyphs must be light. */}
				<StatusBar style='light' />
				<Pressable style={[styles.closeButton, { top: insets.top + 8 }]} onPress={handleCloseCamera} hitSlop={12}>
					<Feather name='x' size={24} color='#FFF' />
				</Pressable>
				<View style={styles.body}>
					<Feather name='camera-off' size={56} color='#555' />
					{cameraBlocked ? (
						<>
							<Text style={styles.title}>{CAMERA_OFF_MESSAGE}</Text>
							<Text style={styles.subtitle}>Turn it on in Settings to take photos and videos.</Text>
							<Pressable style={styles.primaryButton} onPress={openSettings} accessibilityRole='button'>
								<Text style={styles.primaryButtonText}>Open Settings</Text>
							</Pressable>
						</>
					) : (
						<>
							<Text style={styles.title}>Camera Access Required</Text>
							<Text style={styles.subtitle}>Allow Angelia to access your camera to capture photos and videos.</Text>
							<Pressable style={styles.primaryButton} onPress={handleRequestPermissions}>
								<Text style={styles.primaryButtonText}>Grant Permission</Text>
							</Pressable>
						</>
					)}
					<Pressable
						style={styles.secondaryButton}
						onPress={() =>
							router.replace({
								pathname: '/(protected)/gallery',
								params: {
									editPostId: params.editPostId,
									existingMedia: encodeMediaParam([...existingMedia, ...capturedPhotos].slice(0, MAX_FILES)),
									existingText: params.existingText,
									existingChannel: params.existingChannel,
									existingTier: params.existingTier,
									existingPendingStatus: params.existingPendingStatus,
									shareId: params.shareId,
								},
							})
						}
					>
						<Feather name='image' size={16} color='#888' />
						<Text style={styles.secondaryButtonText}>Use Gallery Instead</Text>
					</Pressable>
				</View>
			</View>
		);
	}

	// ── No device found ────────────────────────────────────────────────────────
	if (!device) {
		return (
			<View style={[styles.container, { paddingTop: insets.top }]}>
				{/* The screen is near-black in both themes, so the status bar glyphs must be light. */}
				<StatusBar style='light' />
				<Pressable style={[styles.closeButton, { top: insets.top + 8 }]} onPress={handleCloseCamera} hitSlop={12}>
					<Feather name='x' size={24} color='#FFF' />
				</Pressable>
				<View style={styles.body}>
					<ActivityIndicator color='#FFF' size='large' />
					<Text style={styles.title}>Loading Camera…</Text>
				</View>
			</View>
		);
	}

	// ── Active camera ──────────────────────────────────────────────────────────
	return (
		<GestureHandlerRootView style={styles.container}>
			<StatusBar style='light' />
			<GestureDetector gesture={pinchGesture}>
				<View style={styles.container}>
					<Camera
						ref={camera}
						style={StyleSheet.absoluteFill}
						device={device}
						format={format}
						fps={fps}
						videoHdr={false}
						videoBitRate={VIDEO_TARGET_BITRATE_MBPS}
						isActive
						photo
						video={hasMicPermission}
						audio={hasMicPermission}
						torch={flash === 'on' ? 'on' : 'off'}
						zoom={zoom}
						onPreviewOrientationChanged={(o) => {
							setPreviewOrientation(o);
						}}
					/>

					{/* Top controls */}
					<View style={[styles.topControls, { paddingTop: insets.top + 8 }]}>
						<Animated.View style={iconRotateStyle}>
							<Pressable style={styles.iconButton} onPress={handleCloseCamera} hitSlop={12}>
								<Feather name='x' size={24} color='#FFF' />
							</Pressable>
						</Animated.View>
						<Animated.View style={iconRotateStyle}>
							<Pressable style={styles.iconButton} onPress={toggleFlash} hitSlop={12}>
								<Feather name={flash === 'on' ? 'zap' : 'zap-off'} size={22} color='#FFF' />
							</Pressable>
						</Animated.View>
					</View>

					{/* Zoom level indicator */}
					<Animated.View style={[styles.zoomLabel, { opacity: zoomLabelOpacity, top: insets.top + 100 }]}>
						<Text style={styles.zoomLabelText}>{zoom.toFixed(1)}×</Text>
					</Animated.View>

					{/* Bottom controls */}
					<View style={[styles.bottomControls, { paddingBottom: insets.bottom + 16 }]}>
						{/* Gallery shortcut — hidden while recording */}
						{recording ? (
							<View style={styles.iconButtonPlaceholder} />
						) : (
							<Animated.View style={iconRotateStyle}>
								<Pressable
									style={styles.iconButton}
									onPress={() =>
										router.replace({
											pathname: '/(protected)/gallery',
											params: {
												editPostId: params.editPostId,
												existingMedia: encodeMediaParam(existingMedia),
												existingText: params.existingText,
												existingChannel: params.existingChannel,
												existingTier: params.existingTier,
												existingPendingStatus: params.existingPendingStatus,
												shareId: params.shareId,
											},
										})
									}
									hitSlop={8}
								>
									<Feather name='image' size={26} color='#FFF' />
								</Pressable>
							</Animated.View>
						)}

						{/* Shutter */}
						<Animated.View style={shutterScaleStyle}>
							<Pressable
								style={[
									styles.shutter,
									recording && styles.shutterRecording,
									atMax && !recording && styles.shutterDisabled,
								]}
								onPress={recording ? stopRecording : videoMode ? startRecording : takePhoto}
								disabled={atMax && !recording && !videoMode}
							>
								{recording && <View style={styles.recordingDot} />}
							</Pressable>
						</Animated.View>

						{/* Flip camera — hidden while recording */}
						{recording ? (
							<View style={styles.iconButtonPlaceholder} />
						) : (
							<Animated.View style={iconRotateStyle}>
								<Pressable style={styles.iconButton} onPress={togglePosition} hitSlop={8}>
									<Feather name='refresh-ccw' size={26} color='#FFF' />
								</Pressable>
							</Animated.View>
						)}
					</View>

					{/* Quick zoom buttons */}
					<View
						style={[styles.zoomButtonRow, { bottom: insets.bottom + (recording ? 108 : 148) }]}
					>
						{minZoom <= 0.5 && (
							<Pressable
								style={[styles.zoomButton, Math.abs(zoom - 0.5) < 0.05 && styles.zoomButtonActive]}
								onPress={() => {
									setZoom(0.5);
									flashZoomLabel();
								}}
								hitSlop={8}
							>
								<Text style={[styles.zoomButtonText, Math.abs(zoom - 0.5) < 0.05 && styles.zoomButtonTextActive]}>
									.5x
								</Text>
							</Pressable>
						)}
						<Pressable
							style={[styles.zoomButton, Math.abs(zoom - 1) < 0.05 && styles.zoomButtonActive]}
							onPress={() => {
								setZoom(1);
								flashZoomLabel();
							}}
							hitSlop={8}
						>
							<Text style={[styles.zoomButtonText, Math.abs(zoom - 1) < 0.05 && styles.zoomButtonTextActive]}>1x</Text>
						</Pressable>
						{maxZoom >= 2 && (
							<Pressable
								style={[styles.zoomButton, Math.abs(zoom - 2) < 0.05 && styles.zoomButtonActive]}
								onPress={() => {
									setZoom(2);
									flashZoomLabel();
								}}
								hitSlop={8}
							>
								<Text style={[styles.zoomButtonText, Math.abs(zoom - 2) < 0.05 && styles.zoomButtonTextActive]}>
									2x
								</Text>
							</Pressable>
						)}
					</View>

					{/* Photo / Video mode toggle */}
					{!recording && micHintVisible && !hasMicPermission && (
						<View style={[styles.micHint, { bottom: insets.bottom + 198 }]}>
							<Text style={styles.micHintText}>{MIC_OFF_MESSAGE}</Text>
							<Pressable onPress={openSettings} hitSlop={8} style={styles.micHintButton} accessibilityRole='button'>
								<Text style={styles.micHintLink}>Open Settings</Text>
							</Pressable>
						</View>
					)}
					{!recording && (
						<View style={[styles.modeRow, { bottom: insets.bottom + 100 }]}>
							<Pressable
								style={[styles.modeButton, !videoMode && styles.modeButtonActive]}
								onPress={() => {
									setVideoMode(false);
									setMicHintVisible(false);
								}}
							>
								<Text style={[styles.modeText, !videoMode && styles.modeTextActive]}>Photo</Text>
							</Pressable>
							<Pressable
								style={[styles.modeButton, videoMode && styles.modeButtonActive]}
								onPress={handleVideoModePress}
							>
								<Text style={[styles.modeText, videoMode && styles.modeTextActive]}>Video</Text>
							</Pressable>
						</View>
					)}

					{/* Recording badge with timer / countdown */}
					{recording && (
						<View style={[styles.recordingBadge, { top: insets.top + 60 }]}>
							<View style={styles.recordingIndicator} />
							{recordingSeconds >= MAX_VIDEO_SECONDS - 5 ? (
								<Text style={[styles.recordingText, styles.countdownText]}>
									{MAX_VIDEO_SECONDS - recordingSeconds}s left
								</Text>
							) : (
								<Text style={styles.recordingText}>REC {formatSeconds(recordingSeconds)}</Text>
							)}
						</View>
					)}

					{/* Edge glow — amber ring that briefly pulses at the camera frame border
           to confirm a capture has been taken */}
					<Animated.View pointerEvents='none' style={[styles.edgeGlow, { opacity: edgeGlow }]} />

				{/* Captured media indicator — bottom-right, within thumb reach */}
				{capturedPhotos.length > 0 && !recording && (
					<View style={[styles.captureBar, { bottom: insets.bottom + 100, right: 16 }]}>
						<Text style={styles.captureCount}>{totalCount}/{MAX_FILES}</Text>
							<Pressable style={styles.doneButton} onPress={() => confirmCaptures()}>
								<Feather name='check' size={14} color='#000' />
							</Pressable>
						</View>
					)}
				</View>
			</GestureDetector>
		</GestureHandlerRootView>
	);
}

const SHUTTER_SIZE = 72;

const styles = StyleSheet.create({
	container: {
		flex: 1,
		backgroundColor: '#111',
	},
	closeButton: {
		position: 'absolute',
		left: 20,
		zIndex: 10,
		width: Platform.select({ android: 48, default: 44 }),
		height: Platform.select({ android: 48, default: 44 }),
		borderRadius: 24,
		backgroundColor: 'rgba(255,255,255,0.12)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	body: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 32,
		gap: 16,
	},
	title: {
		color: '#FFF',
		fontSize: 22,
		fontWeight: '700',
		textAlign: 'center',
		marginTop: 8,
	},
	subtitle: {
		color: '#AAA',
		fontSize: 15,
		textAlign: 'center',
		lineHeight: 22,
	},
	primaryButton: {
		backgroundColor: '#F59E0B',
		paddingHorizontal: 28,
		paddingVertical: 13,
		minHeight: Platform.select({ android: 48, default: 44 }),
		justifyContent: 'center',
		borderRadius: 30,
		marginTop: 8,
	},
	primaryButtonText: {
		color: '#000',
		fontWeight: '700',
		fontSize: 16,
	},
	secondaryButton: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		paddingVertical: 8,
		minHeight: Platform.select({ android: 48, default: 44 }),
	},
	secondaryButtonText: {
		color: '#888',
		fontSize: 14,
		textDecorationLine: 'underline',
	},
	topControls: {
		position: 'absolute',
		top: 0,
		left: 0,
		right: 0,
		flexDirection: 'row',
		justifyContent: 'space-between',
		paddingHorizontal: 20,
		zIndex: 10,
	},
	bottomControls: {
		position: 'absolute',
		bottom: 0,
		left: 0,
		right: 0,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-around',
		paddingHorizontal: 32,
		zIndex: 10,
	},
	iconButton: {
		width: 48,
		height: 48,
		borderRadius: 24,
		backgroundColor: 'rgba(0,0,0,0.35)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	iconButtonPlaceholder: {
		width: 48,
		height: 48,
	},
	shutter: {
		width: SHUTTER_SIZE,
		height: SHUTTER_SIZE,
		borderRadius: SHUTTER_SIZE / 2,
		backgroundColor: '#FFF',
		borderWidth: 4,
		borderColor: 'rgba(255,255,255,0.5)',
		alignItems: 'center',
		justifyContent: 'center',
	},
	shutterRecording: {
		backgroundColor: '#EF4444',
		borderColor: 'rgba(239,68,68,0.4)',
	},
	recordingDot: {
		width: 22,
		height: 22,
		borderRadius: 4,
		backgroundColor: '#FFF',
	},
	recordingBadge: {
		position: 'absolute',
		alignSelf: 'center',
		flexDirection: 'row',
		alignItems: 'center',
		gap: 6,
		backgroundColor: 'rgba(0,0,0,0.55)',
		paddingHorizontal: 12,
		paddingVertical: 5,
		borderRadius: 20,
		zIndex: 10,
	},
	recordingIndicator: {
		width: 8,
		height: 8,
		borderRadius: 4,
		backgroundColor: '#EF4444',
	},
	recordingText: {
		color: '#FFF',
		fontSize: 13,
		fontWeight: '700',
		letterSpacing: 1,
	},
	countdownText: {
		color: '#EF4444',
	},
	zoomButtonRow: {
		position: 'absolute',
		alignSelf: 'center',
		flexDirection: 'row',
		gap: 6,
		zIndex: 10,
	},
	zoomButton: {
		width: 42,
		height: 42,
		borderRadius: 21,
		backgroundColor: 'rgba(0,0,0,0.45)',
		alignItems: 'center',
		justifyContent: 'center',
		borderWidth: 1,
		borderColor: 'rgba(255,255,255,0.2)',
	},
	zoomButtonActive: {
		backgroundColor: 'rgba(255,255,255,0.2)',
		borderColor: '#FFF',
	},
	zoomButtonText: {
		color: 'rgba(255,255,255,0.75)',
		fontSize: 13,
		fontWeight: '700',
	},
	zoomButtonTextActive: {
		color: '#FFF',
	},
	modeRow: {
		position: 'absolute',
		alignSelf: 'center',
		flexDirection: 'row',
		gap: 4,
		backgroundColor: 'rgba(0,0,0,0.45)',
		borderRadius: 20,
		padding: 4,
		zIndex: 10,
	},
	modeButton: {
		paddingHorizontal: 18,
		paddingVertical: 6,
		borderRadius: 16,
	},
	modeButtonActive: {
		backgroundColor: '#FFF',
	},
	micHint: {
		position: 'absolute',
		alignSelf: 'center',
		alignItems: 'center',
		maxWidth: 300,
		backgroundColor: 'rgba(0,0,0,0.65)',
		paddingHorizontal: 16,
		paddingVertical: 8,
		borderRadius: 16,
		zIndex: 10,
	},
	micHintText: {
		color: '#FFF',
		fontSize: 13,
		lineHeight: 18,
		textAlign: 'center',
	},
	micHintButton: {
		minHeight: Platform.select({ android: 48, default: 44 }),
		justifyContent: 'center',
	},
	micHintLink: {
		color: '#F59E0B',
		fontSize: 13,
		fontWeight: '700',
		textDecorationLine: 'underline',
	},
	modeText: {
		color: 'rgba(255,255,255,0.7)',
		fontSize: 13,
		fontWeight: '600',
	},
	modeTextActive: {
		color: '#000',
	},
	shutterDisabled: {
		opacity: 0.35,
	},
	edgeGlow: {
		...StyleSheet.absoluteFillObject,
		borderWidth: 5,
		borderColor: '#F59E0B',
		borderRadius: 0,
		zIndex: 20,
	},
	captureBar: {
		position: 'absolute',
		flexDirection: 'column',
		alignItems: 'center',
		gap: 6,
		backgroundColor: 'rgba(0,0,0,0.55)',
		paddingHorizontal: 0,
		paddingVertical: 8,
		borderRadius: 24,
		width: 48,
		zIndex: 10,
	},
	captureCount: {
		color: '#FFF',
		fontSize: 12,
		fontWeight: '700',
		textAlign: 'center',
	},
	doneButton: {
		backgroundColor: '#F59E0B',
		paddingHorizontal: 0,
		paddingVertical: 5,
		borderRadius: 12,
		width: 36,
		alignItems: 'center',
	},
	doneText: {
		color: '#000',
		fontSize: 11,
		fontWeight: '700',
	},
	zoomLabel: {
		position: 'absolute',
		alignSelf: 'center',
		backgroundColor: 'rgba(0,0,0,0.55)',
		paddingHorizontal: 12,
		paddingVertical: 4,
		borderRadius: 14,
		zIndex: 15,
	},
	zoomLabelText: {
		color: '#FFF',
		fontSize: 14,
		fontWeight: '700',
		letterSpacing: 0.5,
	},
});
