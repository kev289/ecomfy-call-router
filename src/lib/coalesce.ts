export function coalesce(task: () => Promise<unknown>) {
  let requested = false;
  let running: Promise<void> | undefined;

  async function drain() {
    try {
      while (requested) {
        requested = false;
        await task().catch((error) => console.error(error));
      }
    } finally {
      running = undefined;
    }
  }

  return function request() {
    requested = true;
    return (running ??= drain());
  };
}
