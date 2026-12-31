// One checked full-resolution scene or sprite transfer at a time per tab.
// Each attempt takes its own turn, so retry backoff never holds up other art.
// Room traffic and protected voice requests never wait on this queue.
let tail = Promise.resolve();
export async function imageTurn() {
  const previous = tail;
  let release!: () => void;
  tail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await previous;
  return release;
}
