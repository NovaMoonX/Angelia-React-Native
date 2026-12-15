import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import {
  conversationDraftScope,
  createDraftStore,
  hasAnyPrivateNoteThreadDraft,
  hasConversationDraft,
  hasNewPrivateNoteDraft,
  hasPrivateNoteThreadDraft,
  isConfirmedGone,
  isDraftEmpty,
  shouldClearDraftsAfterRead,
  newPrivateNoteDraftScope,
  privateNoteThreadDraftScope,
  type DraftStorage,
} from '../draftStore';
import { MESSAGE_DRAFT_KEY } from '../../../models/constants';

function memoryStorage(): DraftStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: async (key) => data.get(key) ?? null,
    setItem: async (key, value) => {
      data.set(key, value);
    },
    removeItem: async (key) => {
      data.delete(key);
    },
    getAllKeys: async () => [...data.keys()],
    multiRemove: async (keys) => {
      keys.forEach((key) => data.delete(key));
    },
  };
}

const image = (uri: string) => ({
  uri,
  width: 100,
  height: 80,
  mimeType: 'image/jpeg',
  fileName: null,
});

describe('draft scopes and keys', () => {
  it('keys a conversation by post, a note thread by post and note, a new note by post', () => {
    assert.equal(conversationDraftScope('p1'), 'conversation/p1');
    assert.equal(privateNoteThreadDraftScope('p1', 'n1'), 'note/p1/n1');
    assert.equal(newPrivateNoteDraftScope('p1'), 'new_note/p1');
    assert.equal(MESSAGE_DRAFT_KEY('u1', conversationDraftScope('p1')), '@angelia/message_draft_u1/conversation/p1');
  });

  it('keeps drafts of different threads and users apart', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'conversation p1' });
    await store.save('u1', conversationDraftScope('p2'), { text: 'conversation p2' });
    await store.save('u1', privateNoteThreadDraftScope('p1', 'n1'), { text: 'note n1' });
    await store.save('u1', privateNoteThreadDraftScope('p1', 'n2'), { text: 'note n2' });
    await store.save('u1', newPrivateNoteDraftScope('p1'), { text: 'new note' });
    await store.save('u2', conversationDraftScope('p1'), { text: 'other user' });

    assert.equal((await store.load('u1', conversationDraftScope('p1')))?.text, 'conversation p1');
    assert.equal((await store.load('u1', conversationDraftScope('p2')))?.text, 'conversation p2');
    assert.equal((await store.load('u1', privateNoteThreadDraftScope('p1', 'n1')))?.text, 'note n1');
    assert.equal((await store.load('u1', privateNoteThreadDraftScope('p1', 'n2')))?.text, 'note n2');
    assert.equal((await store.load('u1', newPrivateNoteDraftScope('p1')))?.text, 'new note');
    assert.equal((await store.load('u2', conversationDraftScope('p1')))?.text, 'other user');
    assert.equal(await store.load('u2', conversationDraftScope('p2')), null);
  });
});

describe('save and load', () => {
  it('round-trips text, the reply target and the attachments with a timestamp', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true, now: () => 1234 });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: 'hello', replyToId: 'm9', images: [image('file:///a.jpg')] });

    const draft = await store.load('u1', scope);
    assert.deepEqual(draft, {
      text: 'hello',
      replyToId: 'm9',
      images: [image('file:///a.jpg')],
      updatedAt: 1234,
    });
  });

  it('keeps a draft that is only attachments', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: '', images: [image('file:///a.jpg')] });
    assert.equal((await store.load('u1', scope))?.images?.length, 1);
  });

  it('removes the stored draft when it is saved empty or as whitespace', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: 'something' });
    assert.equal(storage.data.size, 1);
    await store.save('u1', scope, { text: '   \n', images: [] });
    assert.equal(storage.data.size, 0);
    assert.equal(await store.load('u1', scope), null);
  });

  it('treats a reply target alone as empty', () => {
    assert.equal(isDraftEmpty({ text: '', replyToId: 'm1' }), true);
    assert.equal(isDraftEmpty({ text: 'hi' }), false);
    assert.equal(isDraftEmpty({ text: '', images: [image('file:///a.jpg')] }), false);
  });

  it('returns null for missing, damaged or unrelated stored values', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    const scope = conversationDraftScope('p1');
    assert.equal(await store.load('u1', scope), null);
    storage.data.set(MESSAGE_DRAFT_KEY('u1', scope), '{not json');
    assert.equal(await store.load('u1', scope), null);
    storage.data.set(MESSAGE_DRAFT_KEY('u1', scope), '42');
    assert.equal(await store.load('u1', scope), null);
  });

  it('does not throw when storage fails', async () => {
    const storage = memoryStorage();
    storage.setItem = async () => {
      throw new Error('disk full');
    };
    storage.getItem = async () => {
      throw new Error('unreadable');
    };
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'hi' });
    assert.equal(await store.load('u1', conversationDraftScope('p1')), null);
  });
});

describe('missing attachment files', () => {
  it('drops only the files that are gone and keeps the rest and the text', async () => {
    const storage = memoryStorage();
    const present = new Set(['file:///a.jpg', 'file:///c.gif']);
    const store = createDraftStore({ storage, fileExists: async (uri) => present.has(uri) });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, {
      text: 'look',
      images: [image('file:///a.jpg'), image('file:///b.jpg'), image('file:///c.gif')],
    });

    const draft = await store.load('u1', scope);
    assert.equal(draft?.text, 'look');
    assert.deepEqual(draft?.images?.map((item) => item.uri), ['file:///a.jpg', 'file:///c.gif']);
  });

  it('reports how many attachments were dropped', async () => {
    const present = new Set(['file:///a.jpg']);
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async (uri) => present.has(uri) });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: 'look', images: [image('file:///a.jpg'), image('file:///b.jpg'), image('file:///c.jpg')] });
    const loaded = await store.loadWithNotice('u1', scope);
    assert.equal(loaded.draft?.images?.length, 1);
    assert.equal(loaded.droppedAttachments, 2);
  });

  it('reports dropped attachments even when nothing is left of the draft', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => false });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: '', images: [image('file:///a.jpg')] });
    assert.deepEqual(await store.loadWithNotice('u1', scope), { draft: null, droppedAttachments: 1 });
  });

  it('reports none dropped when every file is there or there is no draft', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    const scope = conversationDraftScope('p1');
    assert.deepEqual(await store.loadWithNotice('u1', scope), { draft: null, droppedAttachments: 0 });
    await store.save('u1', scope, { text: 'hi', images: [image('file:///a.jpg')] });
    assert.equal((await store.loadWithNotice('u1', scope)).droppedAttachments, 0);
  });

  it('treats a file check that throws as missing', async () => {
    const store = createDraftStore({
      storage: memoryStorage(),
      fileExists: async () => {
        throw new Error('permission revoked');
      },
    });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: 'text stays', images: [image('content://x')] });
    const draft = await store.load('u1', scope);
    assert.equal(draft?.text, 'text stays');
    assert.deepEqual(draft?.images, []);
  });

  it('removes a draft whose only content was files that are all gone', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => false });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: '', images: [image('file:///a.jpg')] });
    assert.equal(await store.load('u1', scope), null);
    assert.equal(storage.data.size, 0);
  });
});

describe('clear', () => {
  it('removes one draft and leaves the others', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.save('u1', conversationDraftScope('p2'), { text: 'b' });
    await store.clear('u1', conversationDraftScope('p1'));
    assert.equal(await store.load('u1', conversationDraftScope('p1')), null);
    assert.equal((await store.load('u1', conversationDraftScope('p2')))?.text, 'b');
  });
});

describe('clearForPost', () => {
  it("removes every draft of that post for that user, not other posts' or users'", async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.save('u1', newPrivateNoteDraftScope('p1'), { text: 'b' });
    await store.save('u1', privateNoteThreadDraftScope('p1', 'n1'), { text: 'c' });
    await store.save('u1', privateNoteThreadDraftScope('p10', 'n1'), { text: 'other post, same prefix' });
    await store.save('u1', conversationDraftScope('p2'), { text: 'other post' });
    await store.save('u2', conversationDraftScope('p1'), { text: 'other user' });

    await store.clearForPost('u1', 'p1');
    assert.deepEqual([...storage.data.keys()].sort(), [
      '@angelia/message_draft_u1/conversation/p2',
      '@angelia/message_draft_u1/note/p10/n1',
      '@angelia/message_draft_u2/conversation/p1',
    ]);
  });
});

describe('sign-out', () => {
  let storage: ReturnType<typeof memoryStorage>;
  let store: ReturnType<typeof createDraftStore>;

  beforeEach(async () => {
    storage = memoryStorage();
    store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.save('u1', privateNoteThreadDraftScope('p1', 'n1'), { text: 'b' });
    await store.save('u1', newPrivateNoteDraftScope('p1'), { text: 'c' });
    await store.save('u2', conversationDraftScope('p1'), { text: 'someone else' });
    storage.data.set('@angelia/post_create_draft_u1', 'the post composer is not ours');
  });

  it('clears every draft of that user and nothing else', async () => {
    await store.clearAllForUser('u1');
    assert.deepEqual([...storage.data.keys()].sort(), [
      '@angelia/message_draft_u2/conversation/p1',
      '@angelia/post_create_draft_u1',
    ]);
  });

  it('does not match a user whose id merely starts with the same characters', async () => {
    await store.save('u10', conversationDraftScope('p1'), { text: 'ten' });
    await store.clearAllForUser('u1');
    assert.equal((await store.load('u10', conversationDraftScope('p1')))?.text, 'ten');
  });

  it('ignores a screen saving after sign-out until the user signs in again', async () => {
    await store.clearAllForUser('u1');
    await store.save('u1', conversationDraftScope('p1'), { text: 'written by an unmounting screen' });
    assert.equal(await store.load('u1', conversationDraftScope('p1')), null);

    store.allowUser('u1');
    await store.save('u1', conversationDraftScope('p1'), { text: 'back again' });
    assert.equal((await store.load('u1', conversationDraftScope('p1')))?.text, 'back again');
  });
});

describe('no expiry', () => {
  it('restores a draft however long ago it was saved', async () => {
    const storage = memoryStorage();
    let clock = 1_000;
    const store = createDraftStore({ storage, fileExists: async () => true, now: () => clock });
    const scope = conversationDraftScope('p1');
    await store.save('u1', scope, { text: 'still here' });
    clock = 1_000 + 10 * 365 * 24 * 60 * 60 * 1000;
    assert.equal((await store.load('u1', scope))?.text, 'still here');
  });
});

describe('shouldClearDraftsAfterRead', () => {
  it('keeps the drafts when the document exists', () => {
    assert.equal(shouldClearDraftsAfterRead({ status: 'exists' }), false);
  });

  it('clears them when the server confirms it is missing', () => {
    assert.equal(shouldClearDraftsAfterRead({ status: 'missing' }), true);
  });

  it('clears them on permission-denied (no longer allowed to see it)', () => {
    const byCode = Object.assign(new Error('Missing or insufficient permissions.'), { code: 'firestore/permission-denied' });
    const byText = new Error('[firestore/permission-denied] The caller does not have permission');
    assert.equal(shouldClearDraftsAfterRead({ status: 'error', error: byCode }), true);
    assert.equal(shouldClearDraftsAfterRead({ status: 'error', error: byText }), true);
  });

  it('keeps them on any other error, including offline', () => {
    const offline = new Error('[firestore/unavailable] Could not confirm the post while offline.');
    const timeout = Object.assign(new Error('deadline'), { code: 'firestore/deadline-exceeded' });
    assert.equal(shouldClearDraftsAfterRead({ status: 'error', error: offline }), false);
    assert.equal(shouldClearDraftsAfterRead({ status: 'error', error: timeout }), false);
    assert.equal(shouldClearDraftsAfterRead({ status: 'error', error: 'nope' }), false);
    assert.equal(shouldClearDraftsAfterRead({ status: 'error', error: undefined }), false);
  });
});

describe('isConfirmedGone', () => {
  it('maps what a read returns to the decision', async () => {
    assert.equal(await isConfirmedGone(async () => ({ id: 'p1' })), false);
    assert.equal(await isConfirmedGone(async () => null), true);
    assert.equal(await isConfirmedGone(async () => ({ id: 'p1', markedForDeletionAt: 1765800000000 })), true);
    assert.equal(await isConfirmedGone(async () => ({ id: 'p1', markedForDeletionAt: null })), false);
    assert.equal(
      await isConfirmedGone(async () => {
        throw Object.assign(new Error('denied'), { code: 'permission-denied' });
      }),
      true,
    );
    assert.equal(
      await isConfirmedGone(async () => {
        throw new Error('network');
      }),
      false,
    );
  });

  it('a post past its expiry that still exists keeps its drafts', async () => {
    assert.equal(await isConfirmedGone(async () => ({ id: 'p1', timestamp: 0 })), false);
  });
});

describe('a post confirmed gone', () => {
  it('stops a closing screen from writing its drafts back, until sign-in', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.clearForPost('u1', 'p1');
    await store.save('u1', conversationDraftScope('p1'), { text: 'written on unmount' });
    await store.save('u1', privateNoteThreadDraftScope('p1', 'n1'), { text: 'also blocked' });
    await store.save('u1', conversationDraftScope('p2'), { text: 'other post is fine' });
    assert.deepEqual([...storage.data.keys()], ['@angelia/message_draft_u1/conversation/p2']);
  });

  it('saves again once the post is seen again (allowPost), for that user and post only', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.clearForPost('u1', 'p1');
    await store.clearForPost('u1', 'p2');
    await store.clearForPost('u2', 'p1');
    store.allowPost('u1', 'p1');
    await store.save('u1', conversationDraftScope('p1'), { text: 'back in the Circle' });
    await store.save('u1', privateNoteThreadDraftScope('p1', 'n1'), { text: 'note too' });
    await store.save('u1', conversationDraftScope('p2'), { text: 'still blocked' });
    await store.save('u2', conversationDraftScope('p1'), { text: 'still blocked' });
    assert.deepEqual(
      [...storage.data.keys()].sort(),
      [
        '@angelia/message_draft_u1/conversation/p1',
        '@angelia/message_draft_u1/note/p1/n1',
      ],
    );
  });

  it('allowPost does not lift a sign-out block', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.clearAllForUser('u1');
    store.allowPost('u1', 'p1');
    await store.save('u1', conversationDraftScope('p1'), { text: 'signed out' });
    assert.equal(storage.data.size, 0);
  });
});

describe('scopesWithDrafts', () => {
  it('lists the scopes of this user only, and the helpers read them', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.save('u1', privateNoteThreadDraftScope('p2', 'n1'), { text: 'b' });
    await store.save('u1', newPrivateNoteDraftScope('p3'), { text: 'c' });
    await store.save('u2', conversationDraftScope('p9'), { text: 'someone else' });
    storage.data.set('@angelia/unrelated', 'x');

    const scopes = await store.scopesWithDrafts('u1');
    assert.deepEqual([...scopes].sort(), ['conversation/p1', 'new_note/p3', 'note/p2/n1']);
    assert.equal(hasConversationDraft(scopes, 'p1'), true);
    assert.equal(hasConversationDraft(scopes, 'p2'), false);
    assert.equal(hasNewPrivateNoteDraft(scopes, 'p3'), true);
    assert.equal(hasNewPrivateNoteDraft(scopes, 'p1'), false);
    assert.equal(hasAnyPrivateNoteThreadDraft(scopes, 'p2'), true);
    assert.equal(hasAnyPrivateNoteThreadDraft(scopes, 'p1'), false);
    assert.equal(hasPrivateNoteThreadDraft(scopes, 'p2', 'n1'), true);
    assert.equal(hasPrivateNoteThreadDraft(scopes, 'p2', 'n2'), false);
  });

  it('a post id that starts another post id does not match its note threads', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    await store.save('u1', privateNoteThreadDraftScope('p10', 'n1'), { text: 'b' });
    assert.equal(hasAnyPrivateNoteThreadDraft(await store.scopesWithDrafts('u1'), 'p1'), false);
  });

  it('is empty for a signed-out user and never throws', async () => {
    const storage = memoryStorage();
    const store = createDraftStore({ storage, fileExists: async () => true });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.clearAllForUser('u1');
    assert.equal((await store.scopesWithDrafts('u1')).size, 0);

    const broken = createDraftStore({
      storage: {
        ...storage,
        getAllKeys: async () => {
          throw new Error('storage down');
        },
      },
      fileExists: async () => true,
    });
    assert.equal((await broken.scopesWithDrafts('u2')).size, 0);
  });
});

describe('subscribe', () => {
  it('fires after a save and after a clear, and stops once unsubscribed', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    let calls = 0;
    const unsubscribe = store.subscribe(() => {
      calls += 1;
    });

    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    assert.equal(calls, 1);
    await store.clear('u1', conversationDraftScope('p1'));
    assert.equal(calls, 2);

    unsubscribe();
    await store.save('u1', conversationDraftScope('p1'), { text: 'b' });
    await store.clear('u1', conversationDraftScope('p1'));
    assert.equal(calls, 2);
  });

  it('fires when saving an emptied draft removes one, clearForPost and clearAllForUser remove some', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    await store.save('u1', conversationDraftScope('p1'), { text: '   ' });
    assert.equal(calls, 2);
    await store.save('u1', newPrivateNoteDraftScope('p1'), { text: 'a' });
    await store.clearForPost('u1', 'p1');
    assert.equal(calls, 4);
    await store.save('u1', conversationDraftScope('p2'), { text: 'a' });
    await store.clearAllForUser('u1');
    assert.equal(calls, 6);
  });

  it('stays quiet while typing rewrites a draft that already exists, and fires for a new one', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    await store.save('u1', conversationDraftScope('p1'), { text: 'h' });
    assert.equal(calls, 1);
    await store.save('u1', conversationDraftScope('p1'), { text: 'he' });
    await store.save('u1', conversationDraftScope('p1'), { text: 'hel' });
    assert.equal(calls, 1);
    assert.equal((await store.load('u1', conversationDraftScope('p1')))?.text, 'hel');
    await store.save('u1', conversationDraftScope('p2'), { text: 'new thread' });
    assert.equal(calls, 2);
    await store.save('u1', conversationDraftScope('p1'), { text: '' });
    assert.equal(calls, 3);
  });

  it('stays quiet when nothing stored changed', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    let calls = 0;
    store.subscribe(() => {
      calls += 1;
    });
    await store.save('u1', conversationDraftScope('p1'), { text: '' });
    await store.clear('u1', conversationDraftScope('p1'));
    await store.clearForPost('u1', 'p1');
    await store.clearAllForUser('u1');
    assert.equal(calls, 0);
  });

  it('a listener that throws does not stop the others or the write', async () => {
    const store = createDraftStore({ storage: memoryStorage(), fileExists: async () => true });
    let calls = 0;
    store.subscribe(() => {
      throw new Error('bad listener');
    });
    store.subscribe(() => {
      calls += 1;
    });
    await store.save('u1', conversationDraftScope('p1'), { text: 'a' });
    assert.equal(calls, 1);
    assert.equal((await store.load('u1', conversationDraftScope('p1')))?.text, 'a');
  });
});
