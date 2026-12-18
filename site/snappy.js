// SPDX-FileCopyrightText: Copyright 2026 The Policy Labs Project Contributors
// SPDX-License-Identifier: Apache-2.0

// Decompresses snappy, the format GitHub's attestation store keeps
// bundles in. This is the block format, which is all the store uses.
// https://github.com/google/snappy/blob/main/format_description.txt

// Bundles are a few kilobytes. Nothing near this size is one.
const MAX_LENGTH = 16 * 1024 * 1024;

// decompress returns the bytes a snappy block holds. It throws when the
// block is damaged.
export function decompress(src) {
  let pos = 0;

  // The length of the output comes first, as a varint.
  let length = 0;
  for (let shift = 0; ; shift += 7) {
    if (pos >= src.length || shift > 28) {
      throw new Error("damaged snappy data");
    }
    const byte = src[pos++];
    length += (byte & 0x7f) * 2 ** shift;
    if ((byte & 0x80) === 0) {
      break;
    }
  }
  if (length > MAX_LENGTH) {
    throw new Error("snappy data too large");
  }

  const dst = new Uint8Array(length);
  let end = 0;
  while (pos < src.length) {
    const tag = src[pos++];

    // A literal: bytes to take as they are.
    if ((tag & 3) === 0) {
      let size = tag >> 2;
      if (size >= 60) {
        const bytes = size - 59;
        size = little(src, pos, bytes);
        pos += bytes;
      }
      size += 1;
      if (pos + size > src.length || end + size > length) {
        throw new Error("damaged snappy data");
      }
      dst.set(src.subarray(pos, pos + size), end);
      pos += size;
      end += size;
      continue;
    }

    // A copy: bytes to repeat from what is already written.
    let size;
    let offset;
    switch (tag & 3) {
      case 1:
        size = 4 + ((tag >> 2) & 7);
        offset = (tag >> 5) * 256 + little(src, pos, 1);
        pos += 1;
        break;
      case 2:
        size = 1 + (tag >> 2);
        offset = little(src, pos, 2);
        pos += 2;
        break;
      default:
        size = 1 + (tag >> 2);
        offset = little(src, pos, 4);
        pos += 4;
    }
    if (offset === 0 || offset > end || end + size > length) {
      throw new Error("damaged snappy data");
    }
    // Byte by byte: a copy may overlap what it writes.
    for (let i = 0; i < size; i++) {
      dst[end + i] = dst[end - offset + i];
    }
    end += size;
  }

  if (end !== length) {
    throw new Error("damaged snappy data");
  }
  return dst;
}

// little reads a little-endian number of the given number of bytes.
function little(src, pos, bytes) {
  if (pos + bytes > src.length) {
    throw new Error("damaged snappy data");
  }
  let n = 0;
  for (let i = 0; i < bytes; i++) {
    n += src[pos + i] * 2 ** (8 * i);
  }
  return n;
}
