/**
 * Keeps the screen on. Someone using their head never touches the mouse or keyboard, so to the computer
 * it looks as though nobody is there. Returns a way to let it sleep again.
 */
export function keepAwake(): () => void {
  let lock: WakeLockSentinel | null = null;
  let wanted = true;
  const ask = async () => {
    if (!wanted || document.visibilityState !== 'visible') return;
    try {
      lock = await navigator.wakeLock.request('screen');
    } catch {
      lock = null; // low battery, usually
    }
  };
  // The lock is dropped whenever the page is hidden, so it has to be asked for again.
  document.addEventListener('visibilitychange', ask);
  void ask();
  return () => {
    wanted = false;
    document.removeEventListener('visibilitychange', ask);
    void lock?.release();
  };
}
