/** Runs a task once and shares the result. If it fails, the next call tries again. */
export function runOnce(task: () => Promise<unknown>) {
  let result: Promise<unknown> | undefined;
  return async () => {
    result ??= task().catch((error) => {
      result = undefined;
      throw error;
    });
    await result;
  };
}
