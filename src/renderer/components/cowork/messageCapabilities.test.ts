import { expect, test, vi } from 'vitest';

import { messageCapabilities } from './messageCapabilities';

test('a conversation can open without speech and edit recovery on iPad', () => {
  expect(messageCapabilities({ cowork: {} })).toEqual({ speech: false, edit: false });
  expect(messageCapabilities({
    cowork: { getMessageEdit: vi.fn() }, messageSpeech: { onEvent: vi.fn() },
  })).toEqual({ speech: false, edit: false });
});

test('desktop speech and edit capabilities are independent', () => {
  const messageSpeech = { onEvent: vi.fn(), onReset: vi.fn(), start: vi.fn(), stop: vi.fn() };
  const cowork = {
    getMessageEdit: vi.fn(), checkMessageEdit: vi.fn(), editMessage: vi.fn(),
    recoverMessageEdit: vi.fn(), switchMessageVersion: vi.fn(),
  };
  expect(messageCapabilities({ cowork })).toEqual({ speech: false, edit: true });
  expect(messageCapabilities({ messageSpeech })).toEqual({ speech: true, edit: false });
  expect(messageCapabilities({ messageSpeech, cowork })).toEqual({ speech: true, edit: true });
});
