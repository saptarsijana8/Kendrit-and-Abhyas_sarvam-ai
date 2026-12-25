/**
 * Read the duration of a base64 WAV file from its header (no decoding of the
 * audio itself). Returns null when the bytes are not a RIFF/WAVE file or the
 * header has no byte rate. Used by the Bulbul lab to show audio duration;
 * other codecs (mp3, opus) return null and the UI says "not returned".
 */
export function wavDurationSeconds(base64: string): number | null {
  if (!base64) return null;
  try {
    // The header lives in the first few hundred bytes; decode a prefix only.
    const prefix = base64.slice(0, 4096);
    const binary = atob(prefix);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    if (bytes.length < 44) return null;

    const tag = (offset: number) => String.fromCharCode(bytes[offset] ?? 0, bytes[offset + 1] ?? 0, bytes[offset + 2] ?? 0, bytes[offset + 3] ?? 0);
    if (tag(0) !== "RIFF" || tag(8) !== "WAVE") return null;

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let byteRate = 0;
    let dataSize = 0;

    let offset = 12;
    while (offset + 8 <= bytes.length) {
      const id = tag(offset);
      const size = view.getUint32(offset + 4, true);
      if (id === "fmt ") {
        // fmt chunk body: format(2) channels(2) sampleRate(4) byteRate(4) → byteRate at +16.
        byteRate = view.getUint32(offset + 16, true);
      } else if (id === "data") {
        dataSize = size;
        break;
      }
      offset += 8 + size + (size % 2);
    }

    if (byteRate <= 0 || dataSize <= 0) return null;
    return Math.round((dataSize / byteRate) * 100) / 100;
  } catch {
    return null;
  }
}
