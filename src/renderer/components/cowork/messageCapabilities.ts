type Bridge = Window['electron'];

// iPad shares the conversation view but exposes only the supported bridge methods.
export function messageCapabilities(bridge: {
  messageSpeech?: Partial<Bridge['messageSpeech']>;
  cowork?: Partial<Bridge['cowork']>;
}) {
  const { messageSpeech, cowork } = bridge;
  return {
    speech: typeof messageSpeech?.onEvent === 'function' && typeof messageSpeech.onReset === 'function'
      && typeof messageSpeech.start === 'function' && typeof messageSpeech.stop === 'function',
    edit: typeof cowork?.getMessageEdit === 'function' && typeof cowork.checkMessageEdit === 'function'
      && typeof cowork.editMessage === 'function' && typeof cowork.recoverMessageEdit === 'function'
      && typeof cowork.switchMessageVersion === 'function',
  };
}
