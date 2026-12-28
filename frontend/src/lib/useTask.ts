import { useCallback, useState } from 'react';

/** 通信中の表示とエラー表示をまとめる。同時に実行できる処理は1つ。 */
export function useTask() {
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');

  const run = useCallback(async (label: string, fn: () => Promise<void>) => {
    setBusy(label);
    setError('');
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : '処理に失敗しました');
    } finally {
      setBusy('');
    }
  }, []);

  return { busy, error, run, clearError: () => setError('') };
}
