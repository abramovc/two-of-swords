import sharp from "sharp";
import { crc32 } from "node:zlib";

export type DocumentImageFixture = { name: string; mime: string; bytes: Buffer<ArrayBuffer>; valid: boolean };

export async function documentImageFixtures(): Promise<DocumentImageFixture[]> {
  const png = Buffer.from(await sharp({ create: { width: 1, height: 1, channels: 4, background: "white" } }).png().toBuffer());
  const jpeg = Buffer.from(await sharp({ create: { width: 64, height: 64, channels: 3, background: "white" } }).jpeg().toBuffer());
  const tinyJpeg = Buffer.from(await sharp({ create: { width: 1, height: 1, channels: 3, background: "white" } }).jpeg().toBuffer());
  const corruptPng = Buffer.from(png);
  const idat = corruptPng.indexOf("IDAT");
  corruptPng[idat + 4] ^= 0xff;
  // Sharp checks the declared dimensions before trying to decompress pixels.
  const tooLargePng = Buffer.from(png);
  tooLargePng.writeUInt32BE(100_000, 16);
  tooLargePng.writeUInt32BE(100_000, 20);
  tooLargePng.writeUInt32BE(crc32(tooLargePng.subarray(12, 29)), 29);
  const chunk = (type: string, data: Buffer) => {
    const result = Buffer.alloc(data.length + 12);
    result.writeUInt32BE(data.length); result.write(type, 4); data.copy(result, 8);
    result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
    return result;
  };
  const animation = Buffer.alloc(8); animation.writeUInt32BE(2);
  const frame = Buffer.alloc(26);
  frame.writeUInt32BE(1, 4); frame.writeUInt32BE(1, 8);
  frame.writeUInt16BE(1, 20); frame.writeUInt16BE(1, 22);
  const nextFrame = Buffer.from(frame); nextFrame.writeUInt32BE(1);
  const sequence = Buffer.alloc(4); sequence.writeUInt32BE(2);
  const pixels = png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4));
  const animatedPng = (secondFrame: Buffer) => Buffer.concat([
    png.subarray(0, 33), chunk("acTL", animation), chunk("fcTL", frame),
    chunk("IDAT", pixels), chunk("fcTL", nextFrame),
    chunk("fdAT", Buffer.concat([sequence, secondFrame])), chunk("IEND", Buffer.alloc(0)),
  ]);
  return [
    { name: "tiny.png", mime: "image/png", bytes: png, valid: true },
    { name: "document.jpg", mime: "image/jpeg", bytes: jpeg, valid: true },
    { name: "tiny.jpeg", mime: "image/jpeg", bytes: tinyJpeg, valid: true },
    { name: "signature-only.png", mime: "image/png", bytes: Buffer.concat([png.subarray(0, 8), Buffer.alloc(32)]), valid: false },
    { name: "truncated.png", mime: "image/png", bytes: png.subarray(0, idat + 6), valid: false },
    { name: "corrupt.png", mime: "image/png", bytes: corruptPng, valid: false },
    { name: "signature-only.jpg", mime: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff, 0]), valid: false },
    { name: "truncated.jpg", mime: "image/jpeg", bytes: jpeg.subarray(0, jpeg.length - 20), valid: false },
    { name: "oversized.png", mime: "image/png", bytes: tooLargePng, valid: false },
    { name: "animated.png", mime: "image/png", bytes: animatedPng(pixels), valid: false },
    { name: "corrupt-second-frame.png", mime: "image/png", bytes: animatedPng(Buffer.from("INVALID-ZLIB-STREAM")), valid: false },
  ];
}
