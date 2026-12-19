import test from 'node:test';
import assert from 'node:assert/strict';
import { replySnippet } from '../src/replies.js';

test('reply snippets collapse whitespace and truncate long text', () => {
  assert.equal(replySnippet({content:'  words\n more words'},7),'words m…');
  assert.equal(replySnippet({content:''}),'(files)');
});
