import { dailyChannelId } from './core';
import { FIXTURE_IMAGES, uploadFixtureImage } from './storage';
import { FIXTURE_USERS, HOUR, MINUTE, type SeedContext, type SeedResult } from './types';

const { alex, jamie, sam } = FIXTURE_USERS;

/**
 * `mediaReactions` the way the app writes it: keyed by person, then by `klipy:<id>`. A reaction
 * stores only KLIPY's id and slug (never a media URL), and the app asks KLIPY for the files. The
 * seeds use the app's built-in swatch GIFs (`fixture-` slugs, shown on the emulators without any
 * key or network); react with a real KLIPY GIF from the picker to try the Items API path.
 */
function gifReactions(byUser: Record<string, Array<['fixture-party' | 'fixture-hug', number]>>) {
  return Object.fromEntries(Object.entries(byUser).map(([uid, gifs]) => [
    uid,
    Object.fromEntries(gifs.map(([slug, reactedAt]) => [`klipy:${slug}`, {
      kind: 'gif',
      source: 'klipy',
      providerId: slug,
      slug,
      width: 1,
      height: 1,
      reactedAt,
    }])),
  ]));
}

export const FIXTURE_IDS = {
  alexPost: 'fixture-post-alex-snow',
  jamiePost: 'fixture-post-jamie-pottery',
  samPost: 'fixture-post-sam-run',
  /** Jamie → Alex on Alex's post; Jamie's latest reply is unread for Alex (Alex is the Host). */
  jamieNote: 'fixture-note-jamie-to-alex',
  /** Sam → Alex on Alex's post; unread private note. */
  samNote: 'fixture-note-sam-to-alex',
  /** Alex → Jamie on Jamie's post; Jamie's reply is unread for Alex (Alex is the sender). */
  alexNote: 'fixture-note-alex-to-jamie',
} as const;

/**
 * Activity fixtures, written in the shapes the app and Cloud Functions write:
 *  - posts in each Daily Circle, with reactions and a threaded conversation;
 *  - private notes with replies in both directions (Alex as Host and as sender);
 *  - unread inbox items for Alex on both surfaces, including a new post in Sam's
 *    Daily Circle (connection circles load last at startup).
 */
export async function seedActivity(context: SeedContext): Promise<SeedResult> {
  const db = context.firestore;
  const at = (msAgo: number) => { return context.now - msAgo; };
  const batch = db.batch();
  let documents = 0;
  const set = (ref: FirebaseFirestore.DocumentReference, data: FirebaseFirestore.DocumentData) => {
    batch.set(ref, data);
    documents += 1;
  };

  // ── Posts ────────────────────────────────────────────────────────────────
  const posts = [
    {
      id: FIXTURE_IDS.alexPost,
      authorId: alex.uid,
      text: 'First snow of the season ❄️ Took the long way home just to walk through it.',
      timestamp: at(3 * HOUR),
      reactions: [
        { emoji: '❤️', userId: jamie.uid, timestamp: at(2.9 * HOUR) },
        { emoji: '😍', userId: sam.uid, timestamp: at(1.6 * HOUR) },
      ],
      // Two GIFs: one from Jamie and Alex (Alex's own is in it), one from Sam.
      mediaReactions: gifReactions({
        [jamie.uid]: [['fixture-party', at(2.8 * HOUR)]],
        [alex.uid]: [['fixture-party', at(2.7 * HOUR)]],
        [sam.uid]: [['fixture-hug', at(1.5 * HOUR)]],
      }),
      conversationEnrollees: [alex.uid, jamie.uid, sam.uid],
      tier: 'everyday',
    },
    {
      id: FIXTURE_IDS.jamiePost,
      authorId: jamie.uid,
      text: 'Week 3 of pottery class: my bowl is officially a plate.',
      timestamp: at(6 * HOUR),
      reactions: [{ emoji: '😂', userId: alex.uid, timestamp: at(5.5 * HOUR) }],
      conversationEnrollees: [jamie.uid, alex.uid],
      tier: 'everyday',
    },
    {
      id: FIXTURE_IDS.samPost,
      authorId: sam.uid,
      text: 'Long run done. 18 miles and one very confused goose.',
      timestamp: at(45 * MINUTE),
      reactions: [],
      conversationEnrollees: [sam.uid],
      tier: 'worth-knowing',
    },
  ];
  posts.forEach((post) => {
    set(db.collection('posts').doc(post.id), {
      ...post,
      channelId: dailyChannelId(post.authorId),
      media: null,
      lastEditedAt: null,
      markedForDeletionAt: null,
      status: 'ready',
    });
  });

  // ── Message images (uploaded to the Storage emulator under the post's folder) ──
  const alexPostFolder = `posts/${FIXTURE_IDS.alexPost}`;
  const jamieSnowPhoto = await uploadFixtureImage(context, `${alexPostFolder}/messages/${jamie.uid}/fixture-snow-walk.jpg`, FIXTURE_IMAGES.snowWalk);
  const alexCocoaGif = await uploadFixtureImage(context, `${alexPostFolder}/messages/${alex.uid}/fixture-cocoa-loop.gif`, FIXTURE_IMAGES.cocoaLoop);
  const alexReplyPhoto = await uploadFixtureImage(context, `${alexPostFolder}/messages/${alex.uid}/fixture-snow-walk-reply.jpg`, FIXTURE_IMAGES.snowWalk);
  // Attachments for the reply-quote cases: several photos, photos with a GIF, several GIFs, text with photos.
  const upload = (uploaderId: string, fileName: string, fixture: (typeof FIXTURE_IMAGES)[keyof typeof FIXTURE_IMAGES]) => {
    return uploadFixtureImage(context, `${alexPostFolder}/messages/${uploaderId}/${fileName}`, fixture);
  };
  const jamieThreePhotos = [
    await upload(jamie.uid, 'fixture-three-photos-1.jpg', FIXTURE_IMAGES.snowWalk),
    await upload(jamie.uid, 'fixture-three-photos-2.jpg', FIXTURE_IMAGES.thursdayPlans),
    await upload(jamie.uid, 'fixture-three-photos-3.jpg', FIXTURE_IMAGES.snowWalk),
  ];
  const samPhotosAndGif = [
    await upload(sam.uid, 'fixture-photos-gif-1.jpg', FIXTURE_IMAGES.snowWalk),
    await upload(sam.uid, 'fixture-photos-gif-2.jpg', FIXTURE_IMAGES.thursdayPlans),
    await upload(sam.uid, 'fixture-photos-gif-3.gif', FIXTURE_IMAGES.cocoaLoop),
  ];
  const jamieThreeGifs = [
    await upload(jamie.uid, 'fixture-three-gifs-1.gif', FIXTURE_IMAGES.cocoaLoop),
    await upload(jamie.uid, 'fixture-three-gifs-2.gif', FIXTURE_IMAGES.cocoaLoop),
    await upload(jamie.uid, 'fixture-three-gifs-3.gif', FIXTURE_IMAGES.cocoaLoop),
  ];
  const samTextPhotos = [
    await upload(sam.uid, 'fixture-text-photos-1.jpg', FIXTURE_IMAGES.thursdayPlans),
    await upload(sam.uid, 'fixture-text-photos-2.jpg', FIXTURE_IMAGES.snowWalk),
  ];
  const jamieThursdayPhoto = await uploadFixtureImage(
    context,
    `${alexPostFolder}/privateNotes/${FIXTURE_IDS.jamieNote}/${jamie.uid}/fixture-thursday-plans.jpg`,
    FIXTURE_IMAGES.thursdayPlans,
  );

  // ── Conversation on Alex's post (reactions on messages; replies show as quotes in one linear list) ──
  const alexPostMessages = db.collection('posts').doc(FIXTURE_IDS.alexPost).collection('messages');
  [
    {
      id: 'fixture-msg-jamie-1',
      authorId: jamie.uid,
      text: "So jealous — it's still 70° here.",
      timestamp: at(2.5 * HOUR),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: { '😂': [alex.uid], '❤️': [sam.uid] },
      // A GIF reaction from Sam, under the emoji chips.
      mediaReactions: gifReactions({ [sam.uid]: [['fixture-party', at(2.4 * HOUR)]] }),
    },
    {
      id: 'fixture-msg-alex-1',
      authorId: alex.uid,
      text: "Come visit! I'll make the good hot cocoa.",
      timestamp: at(2 * HOUR),
      parentId: 'fixture-msg-jamie-1',
      rootId: 'fixture-msg-jamie-1',
      grandparentId: null,
      reactions: { '🥹': [jamie.uid] },
    },
    {
      // A reply to Alex's reply (three levels deep): replies have no depth limit, it quotes Alex's reply.
      id: 'fixture-msg-sam-2',
      authorId: sam.uid,
      text: 'Count me in for the cocoa.',
      timestamp: at(1.8 * HOUR),
      parentId: 'fixture-msg-alex-1',
      rootId: 'fixture-msg-jamie-1',
      grandparentId: 'fixture-msg-jamie-1',
      reactions: {},
    },
    {
      // A second reply to Jamie, after the deeper one: it sits in time order and quotes Jamie's message.
      id: 'fixture-msg-sam-3',
      authorId: sam.uid,
      text: 'Wait, 70°?! Send some of that up here.',
      timestamp: at(1.7 * HOUR),
      parentId: 'fixture-msg-jamie-1',
      rootId: 'fixture-msg-jamie-1',
      grandparentId: null,
      reactions: {},
    },
    {
      id: 'fixture-msg-sam-1',
      authorId: sam.uid,
      text: 'Did you get pictures??',
      timestamp: at(1.5 * HOUR),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
    },
    {
      // A message with a photo and a caption.
      id: 'fixture-msg-jamie-photo',
      authorId: jamie.uid,
      text: 'My version of "snow" over here 😂',
      timestamp: at(1.4 * HOUR),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
      images: [jamieSnowPhoto],
    },
    {
      // A GIF with no text (an image-only message).
      id: 'fixture-msg-alex-gif',
      authorId: alex.uid,
      text: '',
      timestamp: at(1.2 * HOUR),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
      images: [alexCocoaGif],
    },
    {
      // Depth 3: a reply to a reply to a reply (no depth limit).
      id: 'fixture-msg-jamie-deep',
      authorId: jamie.uid,
      text: 'Sam, you are always in for the cocoa 😄',
      timestamp: at(1.6 * HOUR),
      parentId: 'fixture-msg-sam-2',
      rootId: 'fixture-msg-jamie-1',
      grandparentId: 'fixture-msg-jamie-1',
      reactions: {},
    },
    {
      // A reply that carries its own photo (Alex answers Sam's question).
      id: 'fixture-msg-alex-photo-reply',
      authorId: alex.uid,
      text: 'Yes! Here is one.',
      timestamp: at(80 * MINUTE),
      parentId: 'fixture-msg-sam-1',
      rootId: 'fixture-msg-sam-1',
      grandparentId: null,
      reactions: {},
      images: [alexReplyPhoto],
    },
    {
      // A reply to a photo message: the quote shows the caption and a thumbnail.
      id: 'fixture-msg-sam-photo-reply',
      authorId: sam.uid,
      text: 'That is more like a postcard than snow.',
      timestamp: at(66 * MINUTE),
      parentId: 'fixture-msg-jamie-photo',
      rootId: 'fixture-msg-jamie-photo',
      grandparentId: null,
      reactions: {},
    },
    {
      // Sam again within the burst window, replying to the image-only GIF: the quote reads
      // "GIF" with a still thumbnail and a "GIF" badge, and the reply continues Sam's burst (no avatar or name).
      id: 'fixture-msg-sam-gif-reply',
      authorId: sam.uid,
      text: 'Okay, now I want cocoa.',
      timestamp: at(64 * MINUTE),
      parentId: 'fixture-msg-alex-gif',
      rootId: 'fixture-msg-alex-gif',
      grandparentId: null,
      reactions: {},
    },
    {
      // A reply to a message that was deleted ('fixture-msg-deleted' does not exist): the quote
      // reads "Original message was deleted" and the reply stays in time order.
      id: 'fixture-msg-jamie-orphan',
      authorId: jamie.uid,
      text: 'Wait, what happened to the message I was answering?',
      timestamp: at(50 * MINUTE),
      parentId: 'fixture-msg-deleted',
      rootId: 'fixture-msg-deleted',
      grandparentId: null,
      reactions: {},
    },
    // The remaining reply-quote cases: a parent message, then the reply that quotes it.
    {
      // Three photos, no text: the quote reads "3 photos" with a "+2" badge on the first photo.
      id: 'fixture-msg-jamie-three-photos',
      authorId: jamie.uid,
      text: '',
      timestamp: at(44 * MINUTE),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
      images: jamieThreePhotos,
    },
    {
      id: 'fixture-msg-alex-three-photos-reply',
      authorId: alex.uid,
      text: 'Frame the third one.',
      timestamp: at(41 * MINUTE),
      parentId: 'fixture-msg-jamie-three-photos',
      rootId: 'fixture-msg-jamie-three-photos',
      grandparentId: null,
      reactions: {},
    },
    {
      // Two photos and a GIF, no text: the quote reads "2 photos and a GIF" with a "+2" badge.
      id: 'fixture-msg-sam-photos-gif',
      authorId: sam.uid,
      text: '',
      timestamp: at(36 * MINUTE),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
      images: samPhotosAndGif,
    },
    {
      id: 'fixture-msg-jamie-photos-gif-reply',
      authorId: jamie.uid,
      text: 'The GIF at the end got me.',
      timestamp: at(33 * MINUTE),
      parentId: 'fixture-msg-sam-photos-gif',
      rootId: 'fixture-msg-sam-photos-gif',
      grandparentId: null,
      reactions: {},
    },
    {
      // Three GIFs, no text: the quote reads "3 GIFs" with a "+2" badge on a still of the first.
      id: 'fixture-msg-jamie-three-gifs',
      authorId: jamie.uid,
      text: '',
      timestamp: at(30 * MINUTE),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
      images: jamieThreeGifs,
    },
    {
      id: 'fixture-msg-sam-three-gifs-reply',
      authorId: sam.uid,
      text: 'I cannot stop watching these.',
      timestamp: at(28 * MINUTE),
      parentId: 'fixture-msg-jamie-three-gifs',
      rootId: 'fixture-msg-jamie-three-gifs',
      grandparentId: null,
      reactions: {},
    },
    {
      // Text plus two photos: the quote shows the text, with a thumbnail and a "+1" badge.
      id: 'fixture-msg-sam-text-photos',
      authorId: sam.uid,
      text: 'Sledding report: the big hill won.',
      timestamp: at(22 * MINUTE),
      parentId: null,
      rootId: null,
      grandparentId: null,
      reactions: {},
      images: samTextPhotos,
    },
    {
      id: 'fixture-msg-alex-text-photos-reply',
      authorId: alex.uid,
      text: 'Best snow day of the year.',
      timestamp: at(19 * MINUTE),
      parentId: 'fixture-msg-sam-text-photos',
      rootId: 'fixture-msg-sam-text-photos',
      grandparentId: null,
      reactions: {},
    },
  ].forEach((message) => { set(alexPostMessages.doc(message.id), message); });

  // ── Private notes ────────────────────────────────────────────────────────
  const notes = [
    {
      id: FIXTURE_IDS.jamieNote,
      postId: FIXTURE_IDS.alexPost,
      authorId: jamie.uid,
      hostId: alex.uid,
      text: 'Miss our snow walks. Call me this week?',
      timestamp: at(2.8 * HOUR),
      replies: [
        { id: 'fixture-reply-alex-1', authorId: alex.uid, text: 'Yes! Thursday after work?', timestamp: at(2.4 * HOUR), reactions: { '💛': [jamie.uid] } },
        { id: 'fixture-reply-jamie-1', authorId: jamie.uid, text: 'Thursday works 💛', timestamp: at(40 * MINUTE) },
        // An image reply in a private-note thread.
        { id: 'fixture-reply-jamie-photo', authorId: jamie.uid, text: 'Found the spot', timestamp: at(25 * MINUTE), images: [jamieThursdayPhoto] },
      ],
    },
    {
      id: FIXTURE_IDS.samNote,
      postId: FIXTURE_IDS.alexPost,
      authorId: sam.uid,
      hostId: alex.uid,
      text: 'Your photos always make my day.',
      timestamp: at(1 * HOUR),
      replies: [],
    },
    {
      id: FIXTURE_IDS.alexNote,
      postId: FIXTURE_IDS.jamiePost,
      authorId: alex.uid,
      hostId: jamie.uid,
      text: 'Frame it. Plates are just bowls that believed in themselves.',
      timestamp: at(5 * HOUR),
      replies: [
        { id: 'fixture-reply-jamie-2', authorId: jamie.uid, text: '😂 printing this on a mug', timestamp: at(30 * MINUTE) },
      ],
    },
  ];
  notes.forEach(({ replies, ...note }) => {
    const noteRef = db.collection('posts').doc(note.postId).collection('privateNotes').doc(note.id);
    set(noteRef, note);
    replies.forEach((reply) => {
      set(noteRef.collection('messages').doc(reply.id), { reactions: {}, ...reply, parentId: null });
    });
  });

  // ── Alex's unread inbox (what sendAppNotification would have written) ─────
  const inbox = db.collection('userInbox').doc(alex.uid).collection('items');
  const base = (id: string, actorId: string, createdAt: number) => {
    return { id, actorId, createdAt, readAt: null };
  };
  [
    {
      ...base(`${FIXTURE_IDS.alexPost}_post_reaction`, sam.uid, at(1.6 * HOUR)),
      type: 'post_reaction',
      surface: 'post_activity',
      postId: FIXTURE_IDS.alexPost,
      reactorFirstName: sam.firstName,
      reactorLastName: sam.lastName,
      emoji: '😍',
    },
    {
      ...base('fixture-inbox-convo-sam', sam.uid, at(1.5 * HOUR)),
      type: 'conversation_message',
      surface: 'post_activity',
      postId: FIXTURE_IDS.alexPost,
      senderFirstName: sam.firstName,
      senderLastName: sam.lastName,
      messagePreview: 'Did you get pictures??',
    },
    {
      // A reply to Alex's cocoa message; tapping it opens the conversation scrolled to the reply.
      ...base('fixture-inbox-reply-sam', sam.uid, at(1.8 * HOUR)),
      type: 'comment_reply',
      surface: 'notifications',
      postId: FIXTURE_IDS.alexPost,
      parentMessageId: 'fixture-msg-alex-1',
      messageId: 'fixture-msg-sam-2',
      senderFirstName: sam.firstName,
      senderLastName: sam.lastName,
      messagePreview: 'Count me in for the cocoa.',
    },
    {
      ...base('fixture-inbox-note-sam', sam.uid, at(1 * HOUR)),
      type: 'private_note',
      surface: 'post_activity',
      postId: FIXTURE_IDS.alexPost,
      authorFirstName: sam.firstName,
      authorLastName: sam.lastName,
    },
    {
      ...base('fixture-inbox-reply-jamie-host', jamie.uid, at(40 * MINUTE)),
      type: 'private_note_reply',
      surface: 'post_activity',
      postId: FIXTURE_IDS.alexPost,
      noteId: FIXTURE_IDS.jamieNote,
      senderFirstName: jamie.firstName,
      senderLastName: jamie.lastName,
      messagePreview: 'Thursday works 💛',
    },
    {
      ...base('fixture-inbox-reply-jamie-sender', jamie.uid, at(30 * MINUTE)),
      type: 'private_note_reply',
      surface: 'notifications',
      postId: FIXTURE_IDS.jamiePost,
      noteId: FIXTURE_IDS.alexNote,
      senderFirstName: jamie.firstName,
      senderLastName: jamie.lastName,
      messagePreview: '😂 printing this on a mug',
    },
    {
      ...base('fixture-inbox-new-post-sam', sam.uid, at(45 * MINUTE)),
      type: 'new_post',
      surface: 'notifications',
      postId: FIXTURE_IDS.samPost,
      channelId: dailyChannelId(sam.uid),
      channelName: 'Daily',
      isDaily: true,
      tier: 'worth-knowing',
      hasAttachments: false,
      authorFirstName: sam.firstName,
      authorLastName: sam.lastName,
      postTextPreview: 'Long run done. 18 miles and one very confused goose.',
    },
  ].forEach((item) => { set(inbox.doc(item.id), item); });

  await batch.commit();
  return { authUsers: 0, firestoreDocuments: documents };
}
