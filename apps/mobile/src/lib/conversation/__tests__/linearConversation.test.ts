import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildConversationRows,
  getReplyQuoteLabel,
  getRepliesToMessage,
  resolveReplyQuote,
  sortMessagesByTime,
} from '../linearConversation';
import type { Message, MessageImage } from '../../../models/types';

const msg = (
  id: string,
  timestamp: number,
  parentId: string | null = null,
  extra: Partial<Message> = {},
): Message => ({ id, authorId: 'a', text: id, timestamp, parentId, reactions: {}, ...extra });

const image = (url: string): MessageImage => ({ url, storagePath: url, width: 10, height: 10, mimeType: 'image/jpeg' });

const ids = (messages: Message[]) => buildConversationRows(messages).map((row) => row.message.id);

describe('ordering', () => {
  it('lists every message in time order, replies included', () => {
    const rows = ids([
      msg('r2', 5, 'root'),
      msg('root', 1),
      msg('r1', 3, 'root'),
      msg('rr', 4, 'r1', { rootId: 'root', grandparentId: 'root' }),
      msg('other', 9),
    ]);
    assert.deepEqual(rows, ['root', 'r1', 'rr', 'r2', 'other']);
  });

  it('breaks timestamp ties by id and does not mutate the input', () => {
    const input = [msg('b', 1), msg('a', 1)];
    assert.deepEqual(sortMessagesByTime(input).map((m) => m.id), ['a', 'b']);
    assert.deepEqual(input.map((m) => m.id), ['b', 'a']);
  });

  it('has no depth limit: a long chain of replies stays in order with a quote each', () => {
    const chain: Message[] = [msg('m0', 1)];
    for (let i = 1; i <= 6; i++) {
      chain.push(msg(`m${i}`, i + 1, `m${i - 1}`));
    }
    const rows = buildConversationRows(chain);
    assert.deepEqual(rows.map((r) => r.message.id), ['m0', 'm1', 'm2', 'm3', 'm4', 'm5', 'm6']);
    assert.equal(rows[0].quote, null);
    rows.slice(1).forEach((row, i) => {
      assert.equal(row.quote?.kind, 'message');
      assert.equal(row.quote?.kind === 'message' ? row.quote.messageId : '', `m${i}`);
    });
  });
});

describe('reply quotes', () => {
  it('has no quote on a message that is not a reply', () => {
    const rows = buildConversationRows([msg('a', 1)]);
    assert.equal(rows[0].quote, null);
  });

  it('quotes the author and one line of the parent text', () => {
    const rows = buildConversationRows([
      msg('p', 1, null, { authorId: 'jamie', text: 'Line one\n   and   more' }),
      msg('r', 2, 'p', { authorId: 'alex' }),
    ]);
    assert.deepEqual(rows[1].quote, {
      kind: 'message',
      messageId: 'p',
      authorId: 'jamie',
      text: 'Line one and more',
      imageCount: 0,
      thumbnailUrl: null,
    });
  });

  it('shortens a long parent text', () => {
    const quote = resolveReplyQuote(msg('r', 2, 'p'), new Map([['p', msg('p', 1, null, { text: 'x'.repeat(400) })]]));
    assert.equal(quote?.kind === 'message' ? quote.text?.length : 0, 120);
  });

  it('shows Photo for a photo-only parent, with a thumbnail', () => {
    const rows = buildConversationRows([
      msg('p', 1, null, { text: '', images: [image('u1')] }),
      msg('r', 2, 'p'),
    ]);
    const quote = rows[1].quote!;
    assert.equal(quote.kind === 'message' ? quote.thumbnailUrl : null, 'u1');
    assert.equal(getReplyQuoteLabel(quote), 'Photo');
  });

  it('shows the count for several photos and the text when there is both', () => {
    const several = resolveReplyQuote(msg('r', 2, 'p'), new Map([['p', msg('p', 1, null, { text: '', images: [image('a'), image('b')] })]]));
    assert.equal(getReplyQuoteLabel(several!), '2 photos');
    const both = resolveReplyQuote(msg('r', 2, 'p'), new Map([['p', msg('p', 1, null, { text: 'look', images: [image('a')] })]]));
    assert.equal(getReplyQuoteLabel(both!), 'look');
  });

  it('says the original was deleted when the parent is gone, and keeps the reply in place', () => {
    const rows = buildConversationRows([msg('before', 1), msg('reply', 3, 'gone', { rootId: 'gone', grandparentId: null }), msg('after', 4)]);
    assert.deepEqual(rows.map((r) => r.message.id), ['before', 'reply', 'after']);
    assert.deepEqual(rows[1].quote, { kind: 'deleted' });
    assert.equal(getReplyQuoteLabel(rows[1].quote!), 'Original message was deleted');
  });

  it('reads the parent live: once it is deleted the quote no longer carries its text', () => {
    const reply = msg('r', 3, 'p');
    const before = buildConversationRows([msg('p', 1, null, { text: 'secret' }), reply])[1].quote;
    const after = buildConversationRows([reply])[0].quote;
    assert.equal(before?.kind === 'message' ? before.text : null, 'secret');
    assert.deepEqual(after, { kind: 'deleted' });
    assert.equal(JSON.stringify(reply).includes('secret'), false);
  });

  it('does not loop on a message that names itself as its parent', () => {
    assert.deepEqual(ids([msg('x', 1, 'x')]), ['x']);
    assert.deepEqual(buildConversationRows([msg('x', 1, 'x')])[0].quote, { kind: 'deleted' });
  });
});

describe('bursts', () => {
  it('groups a burst of messages from one person', () => {
    const rows = buildConversationRows([msg('a', 1000), msg('b', 2000), msg('c', 3000)]);
    assert.deepEqual(rows.map((r) => r.isContinuation), [false, true, true]);
    assert.deepEqual(rows.map((r) => r.isFollowedByContinuation), [true, true, false]);
  });

  it('lets a reply join the burst and keeps its quote', () => {
    const rows = buildConversationRows([
      msg('theirs', 500, null, { authorId: 'b' }),
      msg('a', 1000),
      msg('reply', 2000, 'theirs'),
      msg('c', 3000),
    ]);
    assert.deepEqual(rows.map((r) => r.isContinuation), [false, false, true, true]);
    assert.equal(rows[2].quote?.kind, 'message');
  });

  it('starts a new burst for a different author or after the window', () => {
    const rows = buildConversationRows([
      msg('a', 1000),
      msg('b', 2000, null, { authorId: 'b' }),
      msg('c', 2000 + 6 * 60 * 1000, null, { authorId: 'b' }),
    ]);
    assert.deepEqual(rows.map((r) => r.isContinuation), [false, false, false]);
  });

  it('does not continue a burst with a system message', () => {
    const rows = buildConversationRows([msg('a', 1000), msg('join', 2000, null, { isSystem: true })]);
    assert.equal(rows[1].isContinuation, false);
  });
});

describe('getRepliesToMessage', () => {
  it('returns the direct replies to a message, oldest first, at any depth', () => {
    const all = [msg('p', 1), msg('r2', 5, 'p'), msg('r1', 3, 'p'), msg('deep', 4, 'r1'), msg('x', 6)];
    assert.deepEqual(getRepliesToMessage(all, 'p').map((m) => m.id), ['r1', 'r2']);
    assert.deepEqual(getRepliesToMessage(all, 'r1').map((m) => m.id), ['deep']);
  });
});
