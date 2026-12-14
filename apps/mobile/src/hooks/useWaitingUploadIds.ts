import { useEffect, useMemo, useState } from 'react';
import { useAppSelector } from '@/store/hooks';
import {
  selectCurrentUserUploadingPosts,
} from '@/store/crossSelectors/activitySelectors';
import {
  UPLOAD_STALL_CHECK_MS,
  UPLOAD_STALL_MS,
  waitingUploadIdsAt,
} from '@/lib/media/uploadStall';

/**
 * Ids of the current user's uploading posts to show as "Waiting for a connection": the ones an
 * offline error put to waiting, plus any that have sent nothing for `UPLOAD_STALL_MS` (the Storage
 * SDK can hang offline for minutes without throwing). The latter is display only: nothing is
 * cancelled and no retry is spent, and the row reads "Uploading" again the moment progress moves.
 */
export function useWaitingUploadIds(): string[] {
  const uploadingPosts = useAppSelector(selectCurrentUserUploadingPosts);
  const byPostId = useAppSelector((state) => state.uploads.byPostId);
  const [now, setNow] = useState(() => Date.now());

  // Only ticks while an upload is sending (a stall is the absence of events); progress events and
  // status changes re-render on their own.
  const anySending = uploadingPosts.some((post) => byPostId[post.id]?.status === 'uploading');
  useEffect(() => {
    if (!anySending) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), UPLOAD_STALL_CHECK_MS);
    return () => clearInterval(timer);
  }, [anySending]);

  return useMemo(
    () => waitingUploadIdsAt(uploadingPosts.map((post) => post.id), byPostId, now, UPLOAD_STALL_MS),
    [uploadingPosts, byPostId, now],
  );
}
