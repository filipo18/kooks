import { drawWave, partsOf } from './waves.ts';

// Runs beside the game, so making the next wave never holds up a picture.
const scope = self as unknown as { onmessage: (event: MessageEvent<number>) => void; postMessage(message: unknown, handOver: Transferable[]): void };
scope.onmessage = ({ data: seed }) => {
  const sheet = drawWave(seed);
  scope.postMessage({ seed, sheet }, partsOf(sheet));
};
