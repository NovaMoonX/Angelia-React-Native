import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { useBackReturnsToSharedComposer } from '@/hooks/useBackReturnsToSharedComposer';
import { Feather } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { useTheme } from '@/hooks/useTheme';
import { useToast } from '@/hooks/useToast';
import { trackMediaAttached, trackMediaRefused } from '@/lib/analytics/media';
import { MAX_FILES, MAX_FILE_SIZE_MB } from '@/models/constants';
import type { MediaFile } from '@/components/PostCreateMediaUploader';
import { compressImage } from '@/utils/compressImage';
import { withExtensionForMimeType } from '@/lib/media/imageFormat';
import { resolveImageMimeType } from '@/lib/media/gif';
import { VIDEO_PICKER_OPTIONS, vetPickedVideo } from '@/utils/pickedVideo';
import { VIDEO_UNREADABLE_PROBLEM, videoLimitsHint, type VideoProblem } from '@/lib/media/videoLimits';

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

export default function GalleryScreen() {
  const router = useRouter();
  const { theme } = useTheme();
  const { addToast } = useToast();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{
    editPostId?: string;
    existingMedia?: string;
    existingText?: string;
    existingChannel?: string;
    existingTier?: string;
    existingPendingStatus?: string;
    shareId?: string;
    pickMode?: string;
  }>();

  const existingFiles = useMemo<MediaFile[]>(() => {
    if (!params.existingMedia) return [];
    try {
      return decodeMediaParam(params.existingMedia);
    } catch {
      return [];
    }
  }, [params.existingMedia]);

  const existingCount = existingFiles.length;

  const [selected, setSelected] = useState<MediaFile[]>([]);
  // Videos the picker handed over that can't be added (too long, too big, can't open), shown
  // with what to do next. Photos over the size limit still use the toast below.
  const [problems, setProblems] = useState<{ id: string; name: string | null; problem: VideoProblem }[]>([]);
  const [preparing, setPreparing] = useState(false);
  const remaining = MAX_FILES - existingCount;
  const isAudioMode = params.pickMode === 'audio';

  const returnToComposer = () => {
    router.replace({
      pathname: '/(protected)/post/new',
      params: {
        editPostId: params.editPostId,
        capturedMedia: encodeMediaParam(existingFiles),
        existingText: params.existingText,
        existingChannel: params.existingChannel,
        existingTier: params.existingTier,
        existingPendingStatus: params.existingPendingStatus,
        shareId: params.shareId,
      },
    });
  };

  useBackReturnsToSharedComposer(params.shareId, returnToComposer);

  const openPicker = async () => {
    if (preparing) {
      return;
    }
    if (remaining <= 0) {
      trackMediaRefused('post', 'too_many', null);
      addToast({ type: 'warning', title: `Maximum ${MAX_FILES} files already attached` });
      returnToComposer();
      return;
    }

    if (isAudioMode) {
      router.replace({
        pathname: '/(protected)/audio-record',
        params: {
          editPostId: params.editPostId,
          existingMedia: params.existingMedia,
          existingText: params.existingText,
          existingChannel: params.existingChannel,
          existingTier: params.existingTier,
          existingPendingStatus: params.existingPendingStatus,
          shareId: params.shareId,
        },
      });
      return;
    }

    // Shown from the moment the picker opens: on iOS the picker converts each video before it
    // returns (6-10 s), and the screen behind it would otherwise read "No media selected".
    setPreparing(true);
    // Cards belong to the latest pick: an old refusal must not read as if this pick was refused.
    setProblems([]);
    try {
      let result: ImagePicker.ImagePickerResult;
      try {
        result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ['images', 'videos'],
          allowsMultipleSelection: true,
          selectionLimit: remaining - selected.length,
          // Full quality and the original file: we compress opaque stills ourselves (compressImage), and
          // anything lower makes iOS re-encode, which turns an animated GIF or a transparent PNG into a flat JPEG.
          quality: 1,
          preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
          // iOS converts each video to H.264 1080p here; Android hands over the original.
          ...VIDEO_PICKER_OPTIONS,
        });
      } catch {
        // Android rejects here for a file the system can't read (damaged, or only in the cloud:
        // "setDataSource failed"). Show the same card as an unreadable video instead of nothing.
        setProblems([{ id: `${Date.now()}-picker`, name: null, problem: VIDEO_UNREADABLE_PROBLEM }]);
        return;
      }

      if (result.canceled) {
        if (selected.length === 0) {
          returnToComposer();
        }
        return;
      }

      const rejectedPhotos: string[] = [];
      const newProblems: { id: string; name: string | null; problem: VideoProblem }[] = [];

      // Photos are compressed; videos are checked (length, size, can it be opened) and get a thumbnail.
      const prepared = await Promise.all(
        result.assets.map(async (asset): Promise<MediaFile | null> => {
          if (asset.type === 'video') {
            const vetted = await vetPickedVideo(asset);
            if (!vetted.ok) {
              newProblems.push({ id: `${Date.now()}-${newProblems.length}`, name: vetted.name, problem: vetted.problem });
              if (vetted.problem.kind !== 'unreadable') trackMediaRefused('post', vetted.problem.kind, 'video/mp4');
              return null;
            }
            return vetted.file;
          }

          if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE_MB * 1024 * 1024) {
            rejectedPhotos.push(asset.fileName || 'file');
            trackMediaRefused('post', 'too_large', resolveImageMimeType(asset.mimeType, asset.fileName));
            return null;
          }
          const pickedType = resolveImageMimeType(asset.mimeType, asset.fileName);
          // Keep an extension when the picker gives no name, so a GIF's path still ends in .gif.
          const pickedName = asset.fileName || `media-${Date.now()}.${resolveImageMimeType(asset.mimeType, null) === 'image/gif' ? 'gif' : 'jpg'}`;
          // The upload uses this name and type, so they follow the file compressImage returns
          // (opaque stills become JPEG; transparent ones stay PNG/WebP).
          const compressed = await compressImage(asset.uri, pickedType);
          return {
            uri: compressed.uri,
            name: withExtensionForMimeType(pickedName, compressed.mimeType),
            type: compressed.mimeType,
            size: asset.fileSize,
            caption: null,
          };
        }),
      );
      const files = prepared.filter((f): f is MediaFile => f !== null);

      if (rejectedPhotos.length > 0) {
        addToast({
          type: 'warning',
          title: `${rejectedPhotos.length} photo(s) skipped — over ${MAX_FILE_SIZE_MB}MB`,
        });
      }
      if (newProblems.length > 0) {
        setProblems(newProblems.slice(-3));
      }

      trackMediaAttached('post', 'library', files.map((file) => file.type));
      const merged = [...selected, ...files].slice(0, remaining);
      setSelected(merged);
    } finally {
      setPreparing(false);
    }
  };

  const hasOpenedRef = useRef(false);
  useEffect(() => {
    if (!hasOpenedRef.current) {
      hasOpenedRef.current = true;
      openPicker();
    }
  });

  const removeFile = (index: number) => {
    setSelected((prev) => prev.filter((_, i) => i !== index));
  };

  const removeProblem = (id: string) => {
    setProblems((prev) => prev.filter((p) => p.id !== id));
  };

  const confirmSelection = () => {
    if (selected.length === 0) {
      returnToComposer();
      return;
    }
    const merged = [...existingFiles, ...selected].slice(0, MAX_FILES);
    router.replace({
      pathname: '/(protected)/post/new',
      params: {
        editPostId: params.editPostId,
        capturedMedia: encodeMediaParam(merged),
        existingText: params.existingText,
        existingChannel: params.existingChannel,
        existingTier: params.existingTier,
        existingPendingStatus: params.existingPendingStatus,
        shareId: params.shareId,
      },
    });
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.background }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + 4 }]}>
        <Pressable onPress={returnToComposer} hitSlop={12}>
          <Feather name="x" size={24} color={theme.foreground} />
        </Pressable>
        <Text style={[styles.title, { color: theme.foreground }]}>
          {isAudioMode ? 'Select MP3' : 'Select Media'}
        </Text>
        <Pressable
          onPress={confirmSelection}
          // The pill is about 33pt tall; the vertical slop brings the touch area past 44pt.
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          style={[
            styles.doneButton,
            { backgroundColor: selected.length > 0 ? theme.primary : theme.muted },
          ]}
        >
          <Text
            style={[
              styles.doneText,
              { color: selected.length > 0 ? theme.primaryForeground : theme.mutedForeground },
            ]}
          >
            Done ({selected.length})
          </Text>
        </Pressable>
      </View>

      {/* Videos that couldn't be added: what happened and what to do */}
      {problems.length > 0 && (
        <View style={styles.problemList}>
          {problems.map(({ id, name, problem }) => (
            <View key={id} style={[styles.problemCard, { backgroundColor: theme.card, borderColor: theme.border }]}>
              <View style={styles.problemRow}>
                <View style={styles.problemIconSlot}>
                  <Feather name="alert-circle" size={18} color={theme.mutedForeground} />
                </View>
                <View style={styles.problemTextColumn}>
                  {name != null && (
                    <Text style={[styles.problemName, { color: theme.mutedForeground }]} numberOfLines={1}>
                      {name}
                    </Text>
                  )}
                  <Text style={[styles.problemMessage, { color: theme.foreground }]}>{problem.message}</Text>
                </View>
              </View>
              <View style={styles.problemActions}>
                {/* One filled primary per screen: while Done can take the other picks, "Pick another" is outlined. */}
                <Pressable
                  style={[
                    styles.problemButton,
                    selected.length > 0
                      ? { borderColor: theme.border }
                      : { backgroundColor: theme.primary, borderColor: theme.primary },
                  ]}
                  onPress={() => {
                    removeProblem(id);
                    void openPicker();
                  }}
                  accessibilityRole="button"
                >
                  <Text style={[styles.problemButtonText, { color: selected.length > 0 ? theme.foreground : theme.primaryForeground }]}>Pick another</Text>
                </Pressable>
                <Pressable
                  style={[styles.problemButton, { borderColor: 'transparent' }]}
                  onPress={() => removeProblem(id)}
                  accessibilityRole="button"
                >
                  <Text style={[styles.problemButtonText, { color: theme.mutedForeground }]}>Remove</Text>
                </Pressable>
              </View>
            </View>
          ))}
        </View>
      )}

      {/* Selected preview */}
      {selected.length > 0 ? (
        <FlashList
          data={selected}
          numColumns={3}
          keyExtractor={(_, i) => `sel-${i}`}
          contentContainerStyle={styles.grid}
          renderItem={({ item, index }) => (
            <View style={styles.gridItem}>
              {item.type.startsWith('audio/') ? (
                <View style={[styles.gridImage, styles.audioGridItem]}>
                  <Feather name="music" size={24} color="#FFF" />
                  <Text style={styles.audioGridLabel} numberOfLines={1}>{item.name}</Text>
                </View>
              ) : item.type.startsWith('video/') ? (
                <View style={[styles.gridImage, styles.videoGridItem]}>
                  {item.thumbnailUri ? (
                    <Image source={{ uri: item.thumbnailUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : null}
                  <View style={styles.videoGridOverlay}>
                    <Feather name="play-circle" size={24} color="#FFF" />
                  </View>
                </View>
              ) : (
                <Image source={{ uri: item.uri }} style={styles.gridImage} contentFit="cover" />
              )}
              <Pressable
                style={styles.removeButton}
                onPress={() => removeFile(index)}
              >
                <Feather name="x" size={14} color="#FFF" />
              </Pressable>
              <View style={styles.indexBadge}>
                <Text style={styles.indexText}>{index + 1}</Text>
              </View>
            </View>
          )}
          ListFooterComponent={
            selected.length < remaining ? (
              <Pressable
                style={[styles.addMoreButton, { borderColor: theme.border }]}
                onPress={openPicker}
              >
                <Feather name="plus" size={24} color={theme.mutedForeground} />
                <Text style={[styles.addMoreText, { color: theme.mutedForeground }]}>
                  Add more
                </Text>
              </Pressable>
            ) : null
          }
        />
      ) : preparing ? (
        <View style={styles.emptyState}>
          <ActivityIndicator color={theme.mutedForeground} />
          <Text style={[styles.emptyText, { color: theme.mutedForeground }]}>
            Getting your media ready...
          </Text>
        </View>
      ) : (
        <View style={styles.emptyState}>
          <Feather name="image" size={48} color={theme.mutedForeground} />
          <Text style={[styles.emptyText, { color: theme.mutedForeground }]}>
            No media selected
          </Text>
          <Text style={[styles.limitsHint, { color: theme.mutedForeground }]}>{videoLimitsHint()}</Text>
          {/* A problem card's "Pick another" does this job and is the screen's one primary */}
          {problems.length === 0 && (
            <Pressable
              style={[styles.pickButton, { backgroundColor: theme.primary }]}
              onPress={openPicker}
            >
              <Text style={[styles.pickButtonText, { color: theme.primaryForeground }]}>
                Open Gallery
              </Text>
            </Pressable>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingBottom: 12,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  doneButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  doneText: {
    fontSize: 14,
    fontWeight: '700',
  },
  grid: {
    paddingHorizontal: 2,
    paddingBottom: 40,
  },
  gridItem: {
    flex: 1 / 3,
    aspectRatio: 1,
    margin: 2,
    position: 'relative',
  },
  gridImage: {
    width: '100%',
    height: '100%',
    borderRadius: 6,
  },
  videoGridItem: {
    backgroundColor: '#1a1a1a',
    overflow: 'hidden',
  },
  audioGridItem: {
    backgroundColor: '#111827',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 6,
  },
  audioGridLabel: {
    color: '#FFF',
    fontSize: 10,
    textAlign: 'center',
  },
  videoGridOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  removeButton: {
    position: 'absolute',
    top: 4,
    right: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexBadge: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: 'rgba(0,0,0,0.6)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  indexText: {
    color: '#FFF',
    fontSize: 11,
    fontWeight: '700',
  },
  addMoreButton: {
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
    borderRadius: 8,
    paddingVertical: 24,
    marginHorizontal: 2,
    marginTop: 8,
    gap: 6,
  },
  addMoreText: {
    fontSize: 14,
    fontWeight: '500',
  },
  problemList: {
    paddingHorizontal: 16,
    paddingBottom: 8,
    gap: 8,
  },
  problemCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    gap: 8,
  },
  problemRow: {
    flexDirection: 'row',
    gap: 10,
  },
  problemIconSlot: {
    width: 20,
    // Same height as the first line of text so the icon sits on it.
    height: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  problemTextColumn: {
    flex: 1,
    gap: 2,
  },
  problemName: {
    fontSize: 12,
    lineHeight: 20,
  },
  problemMessage: {
    fontSize: 14,
    lineHeight: 20,
  },
  problemActions: {
    flexDirection: 'row',
    gap: 8,
    // Starts under the text, not under the icon.
    marginLeft: 30,
  },
  problemButton: {
    minHeight: Platform.select({ android: 48, default: 44 }),
    paddingHorizontal: 16,
    borderWidth: 1,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  problemButtonText: {
    fontSize: 14,
    fontWeight: '600',
  },
  emptyState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  emptyText: {
    fontSize: 15,
  },
  limitsHint: {
    fontSize: 13,
    lineHeight: 18,
    textAlign: 'center',
    paddingHorizontal: 32,
    // Sits close under "No media selected" rather than a full gap away.
    marginTop: -8,
  },
  pickButton: {
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
    marginTop: 4,
  },
  pickButtonText: {
    fontSize: 15,
    fontWeight: '700',
  },
});
