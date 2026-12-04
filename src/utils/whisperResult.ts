type Chunk = { timestamp: [number, number | null]; text: string };
export type Recognition = { text: string; chunks?: Chunk[] };

/** Timestamp estimates stay within the window that produced the text. */
export function timedRecognition(result: Recognition, duration: number): Recognition {
  if (!Number.isFinite(duration) || duration <= 0) return { text: '', chunks: [] };
  const chunks: Chunk[] = [];
  for (const chunk of result.chunks ?? []) {
    const [start, end] = chunk.timestamp ?? [];
    if (!chunk.text.trim() || !Number.isFinite(start) || start < 0 || start >= duration) continue;
    chunks.push({
      text: chunk.text,
      timestamp: [
        start,
        end !== null && Number.isFinite(end) && end > start ? Math.min(end, duration) : null,
      ],
    });
  }
  if (!chunks.length && result.text.trim())
    chunks.push({ text: result.text.trim(), timestamp: [0, duration] });
  return { text: result.text, chunks };
}
