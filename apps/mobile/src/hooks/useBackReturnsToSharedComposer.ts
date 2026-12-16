import { useEffect, useRef } from 'react';
import { useNavigation } from 'expo-router';

/**
 * Camera, gallery and audio recorder replace the composer, so a back swipe or the Android back button
 * from them would land on whatever was open before and lose the files shared into Angelia without
 * ending the share. For a shared post, back returns to the shared composer instead (the same as the
 * on-screen Close). A normal post is left as it was.
 */
export function useBackReturnsToSharedComposer(shareId: string | undefined, returnToComposer: () => void) {
  const navigation = useNavigation();
  const returnRef = useRef(returnToComposer);
  returnRef.current = returnToComposer;

  useEffect(() => {
    if (!shareId) return;
    return navigation.addListener('beforeRemove', (event) => {
      const actionType = event.data.action.type;
      // Only back actions: the replace back to the composer is not one, so this can't loop.
      if (actionType !== 'GO_BACK' && actionType !== 'POP') return;
      event.preventDefault();
      returnRef.current();
    });
  }, [navigation, shareId]);
}
