import { describe, expect, it } from "vitest";
import { wavDurationSeconds } from "@/lib/sarvam/audio";

/** Build a minimal PCM WAV header + silent samples. */
function wavBase64(seconds: number, sampleRate = 8000): string {
  const samples = Math.round(sampleRate * seconds);
  const buffer = Buffer.alloc(44 + samples);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + samples, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28); // byte rate (8-bit mono)
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(samples, 40);
  return buffer.toString("base64");
}

describe("wavDurationSeconds", () => {
  it("reads the duration from the WAV header", () => {
    expect(wavDurationSeconds(wavBase64(1))).toBeCloseTo(1, 2);
    expect(wavDurationSeconds(wavBase64(0.5))).toBeCloseTo(0.5, 2);
    expect(wavDurationSeconds(wavBase64(2, 16000))).toBeCloseTo(2, 2);
  });

  it("returns null for non-WAV bytes and empty input", () => {
    expect(wavDurationSeconds("")).toBeNull();
    expect(wavDurationSeconds(Buffer.from("not a wav file at all").toString("base64"))).toBeNull();
    expect(wavDurationSeconds("!!!not-base64!!!")).toBeNull();
  });
});
