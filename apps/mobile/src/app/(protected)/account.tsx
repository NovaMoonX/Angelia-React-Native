import React, { useCallback, useRef } from 'react';
import {
  KeyboardAvoidingView,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@/components/ui/Tabs';
import { AccountTab } from '@/components/account/AccountTab';
import { MyChannelsTab } from '@/components/account/MyChannelsTab';
import { SubscribedTab } from '@/components/account/SubscribedTab';
import { useAppSelector } from '@/store/hooks';
import { useTheme } from '@/hooks/useTheme';
import { KEYBOARD_VERTICAL_OFFSET, KEYBOARD_BEHAVIOR } from '@/constants/layout';
import { ScreenHeader } from '@/components/ScreenHeader';

export default function AccountScreen() {
  const { theme } = useTheme();
  const currentUser = useAppSelector((state) => state.users.currentUser);
  const params = useLocalSearchParams<{ tab?: string }>();
  const initialTab = params.tab ?? 'account';
  const scrollRef = useRef<ScrollView>(null);
  const scrollToTop = useCallback(() => { scrollRef.current?.scrollTo({ y: 0, animated: false }); }, []);

  if (!currentUser) {
    return (
      <View style={[styles.centered, { backgroundColor: theme.background }]}>
        <Text style={{ color: theme.mutedForeground }}>Loading...</Text>
      </View>
    );
  }

  return (
    <View style={{ flex: 1 }}>
      <ScreenHeader title="Account" />
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={KEYBOARD_BEHAVIOR}
        keyboardVerticalOffset={KEYBOARD_VERTICAL_OFFSET}
      >
      <ScrollView
        ref={scrollRef}
        style={{ flex: 1, backgroundColor: theme.background }}
        contentContainerStyle={[styles.content, { paddingTop: 8 }]}
        keyboardShouldPersistTaps="handled"
      >
        <Tabs defaultValue={initialTab}>
          <TabsList style={{ marginBottom: 16 }}>
            <TabsTrigger value="account">Account</TabsTrigger>
            <TabsTrigger value="my-channels">My Circles</TabsTrigger>
            <TabsTrigger value="subscribed">Joined</TabsTrigger>
          </TabsList>

          <TabsContent value="account">
            <AccountTab onDeletionRequested={scrollToTop} />
          </TabsContent>

          <TabsContent value="my-channels">
            <MyChannelsTab />
          </TabsContent>

          <TabsContent value="subscribed">
            <SubscribedTab />
          </TabsContent>
        </Tabs>
      </ScrollView>
    </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});
