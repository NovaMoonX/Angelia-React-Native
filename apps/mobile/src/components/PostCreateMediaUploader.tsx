import React, { useState } from 'react';
import { resolveImageMimeType } from '@/lib/media/gif';
import {
  Alert,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@expo/vector-icons';
import { Button } from '@/components/ui/Button';
import { MAX_FILES, MAX_FILE_SIZE_MB } from '@/models/constants';
import { VIDEO_PICKER_OPTIONS, vetPickedVideo } from '@/utils/pickedVideo';
import { VIDEO_UNREADABLE_MESSAGE } from '@/lib/media/videoLimits';
import { useTheme } from '@/hooks/useTheme';
import { reportError } from '@/lib/errors/reportError';

export interface MediaFile {
  uri: string;
  name: string;
  type: string;
  size?: number;
  /** Optional duration metadata for audio attachments in seconds. */
  durationSeconds?: number;
  /** Existing Firebase download URL for already-uploaded media in edit mode. */
  existingUrl?: string | null;
  /** For videos: local `file://` URI of the generated thumbnail image. */
  thumbnailUri?: string | null;
  /** Optional caption for this media item. */
  caption: string | null;
  /** Optional title for this media item (used by audio attachments). */
  title?: string | null;
}

interface PostCreateMediaUploaderProps {
  value: MediaFile[];
  onValueChange: (files: MediaFile[]) => void;
}

export function PostCreateMediaUploader({
  value,
  onValueChange,
}: PostCreateMediaUploaderProps) {
  const { theme } = useTheme();
  // True from the moment the picker opens until the files are ready: on iOS the picker converts
  // each video before it returns, which takes several seconds.
  const [preparing, setPreparing] = useState(false);

  const pickMedia = async () => {
    if (value.length >= MAX_FILES) {
      Alert.alert('Limit Reached', `Maximum ${MAX_FILES} files allowed`);
      return;
    }

    setPreparing(true);
    try {
      await pickAndPrepare();
    } finally {
      setPreparing(false);
    }
  };

  const pickAndPrepare = async () => {
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsMultipleSelection: true,
        selectionLimit: MAX_FILES - value.length,
        // Full quality and the original file, as in gallery.tsx: anything lower re-encodes GIFs as JPEG.
        quality: 1,
        preferredAssetRepresentationMode: ImagePicker.UIImagePickerPreferredAssetRepresentationMode.Current,
        // iOS converts each video to H.264 1080p here; Android hands over the original.
        ...VIDEO_PICKER_OPTIONS,
      });
    } catch (err) {
      // Android rejects for a file the system can't read (damaged, or only in the cloud).
      // The raw error is kept for debug users (Account → Error reports); the alert stays in plain words.
      reportError({ action: 'add that video', error: err, shown: VIDEO_UNREADABLE_MESSAGE });
      Alert.alert("Couldn't add this video", VIDEO_UNREADABLE_MESSAGE);
      return;
    }

    if (!result.canceled && result.assets) {
      const prepared = await Promise.all(
        result.assets.map(async (asset): Promise<MediaFile | null> => {
          if (asset.type === 'video') {
            // Length, size and "can it be opened" are checked before anything is attached.
            const vetted = await vetPickedVideo(asset);
            if (!vetted.ok) {
              Alert.alert(vetted.name ?? "Couldn't add this video", vetted.problem.message);
              return null;
            }
            return vetted.file;
          }
          if (asset.fileSize && asset.fileSize > MAX_FILE_SIZE_MB * 1024 * 1024) {
            Alert.alert(
              'File Too Large',
              `${asset.fileName || 'File'} exceeds ${MAX_FILE_SIZE_MB}MB limit`
            );
            return null;
          }
          return {
            uri: asset.uri,
            name: asset.fileName || `media-${Date.now()}`,
            type: resolveImageMimeType(asset.mimeType, asset.fileName),
            size: asset.fileSize,
            caption: null,
          };
        })
      );
      const newFiles = prepared.filter((f): f is MediaFile => f !== null);

      onValueChange([...value, ...newFiles].slice(0, MAX_FILES));
    }
  };

  const removeFile = (index: number) => {
    onValueChange(value.filter((_, i) => i !== index));
  };

  return (
    <View style={styles.container}>
      {value.length > 0 && (
        <FlashList
          data={value}
          horizontal
          showsHorizontalScrollIndicator={false}
          keyExtractor={(_, index) => `media-${index}`}
          contentContainerStyle={styles.previewList}
          renderItem={({ item, index }) => (
            <View style={styles.previewContainer}>
              {item.type.startsWith('video/') ? (
                <View style={[styles.preview, styles.videoPreview]}>
                  {item.thumbnailUri ? (
                    <Image source={{ uri: item.thumbnailUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  ) : null}
                  <View style={styles.videoOverlay}>
                    <Feather name="play-circle" size={28} color="#FFF" />
                  </View>
                </View>
              ) : (
                <Image source={{ uri: item.uri }} style={styles.preview} contentFit="cover" />
              )}
              <Pressable
                style={styles.removeButton}
                onPress={() => removeFile(index)}
              >
                <Feather name="x" size={14} color="#FFFFFF" />
              </Pressable>
            </View>
          )}
        />
      )}
      {value.length < MAX_FILES && (
        <Button variant="outline" onPress={pickMedia} loading={preparing}>
          <View style={styles.uploadRow}>
            <Feather name="image" size={16} color={theme.foreground} />
            <Text style={{ color: theme.foreground, marginLeft: 6 }}>
              Add Media ({value.length}/{MAX_FILES})
            </Text>
          </View>
        </Button>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    gap: 12,
  },
  previewList: {
    gap: 8,
  },
  previewContainer: {
    position: 'relative',
    overflow: 'visible',
    marginTop: 8,
  },
  preview: {
    width: 80,
    height: 80,
    borderRadius: 8,
  },
  videoPreview: {
    backgroundColor: '#1a1a1a',
    overflow: 'hidden',
  },
  videoOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.3)',
  },
  removeButton: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#DC2626',
    alignItems: 'center',
    justifyContent: 'center',
  },
  uploadRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
});
