import assert from 'node:assert/strict';
import test from 'node:test';
import { messageId, parseRawMessage } from './imap-store';

const meta = {
  id: 'inbox-1-7',
  folder: 'inbox' as const,
  size: 300,
  at: new Date('2026-02-02T10:00:00Z'),
  seen: true,
};

test('a plain message is read into the fields the inbox shows', async () => {
  const raw = Buffer.from(
    [
      'From: Bob <Bob@Gmail.test>',
      'To: Ada <ada@northwind.example>, cy@northwind.example',
      'Subject: Lunch?',
      'Date: Mon, 01 Jan 2026 09:00:00 +0000',
      'Content-Type: text/plain; charset=utf-8',
      '',
      'Are you free at noon?',
      '',
    ].join('\r\n'),
  );
  const row = await parseRawMessage(raw, meta);
  assert.equal(row.from, 'bob@gmail.test');
  assert.deepEqual(row.to, ['ada@northwind.example', 'cy@northwind.example']);
  assert.equal(row.subject, 'Lunch?');
  assert.equal(row.text, 'Are you free at noon?');
  assert.equal(row.at, '2026-01-01T09:00:00.000Z');
  assert.equal(row.seen, true);
});

test('an html-only message is shown as text and never as html', async () => {
  const raw = Buffer.from(
    [
      'From: news@shop.test',
      'To: ada@northwind.example',
      'Content-Type: text/html; charset=utf-8',
      '',
      '<p>Sale <script>alert(1)</script><b>today</b></p>',
    ].join('\r\n'),
  );
  const row = await parseRawMessage(raw, meta);
  assert.equal(row.subject, '(No subject)');
  assert.ok(row.text.includes('today'));
  assert.ok(!row.text.includes('<script>'));
});

test('message ids are stable and name the folder', () => {
  assert.equal(messageId('inbox', 1700000000, 42), 'inbox-1700000000-42');
});
