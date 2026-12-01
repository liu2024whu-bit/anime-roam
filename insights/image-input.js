/* Inspect only the headers before asking the browser to decode a local picture. */
(() => {
  "use strict";
  const png = [137, 80, 78, 71, 13, 10, 26, 10];
  const tag = (bytes, start, name) => [...name].every((letter, index) => bytes[start + index] === letter.charCodeAt(0));

  function jpeg(bytes) {
    const view = new DataView(bytes.buffer);
    for (let offset = 2; offset + 3 < bytes.length;) {
      if (bytes[offset++] !== 255) return null;
      while (bytes[offset] === 255) offset++;
      const marker = bytes[offset++];
      if (marker === 0xda || marker === 0xd9 || offset + 2 > bytes.length) return null;
      if (marker === 1 || (marker >= 0xd0 && marker <= 0xd7)) continue;
      const length = view.getUint16(offset);
      if (length < 2 || offset + length > bytes.length) return null;
      if (length >= 8 && marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
        return [view.getUint16(offset + 5), view.getUint16(offset + 3)];
      }
      offset += length;
    }
    return null;
  }

  function webp(bytes, view) {
    if (bytes.length >= 30 && tag(bytes, 12, "VP8X")) {
      const u24 = (i) => bytes[i] + 256 * bytes[i + 1] + 65536 * bytes[i + 2];
      return [u24(24) + 1, u24(27) + 1];
    }
    if (bytes.length >= 25 && tag(bytes, 12, "VP8L") && bytes[20] === 0x2f) {
      const sizes = view.getUint32(21, true);
      return [(sizes & 0x3fff) + 1, ((sizes >>> 14) & 0x3fff) + 1];
    }
    if (bytes.length >= 30 && tag(bytes, 12, "VP8 ") && bytes[23] === 0x9d && bytes[24] === 1 && bytes[25] === 0x2a) {
      return [view.getUint16(26, true) & 0x3fff, view.getUint16(28, true) & 0x3fff];
    }
    return null;
  }

  async function inspect(file) {
    const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
    const view = new DataView(bytes.buffer);
    if (bytes.length >= 24 && png.every((value, i) => bytes[i] === value) && tag(bytes, 12, "IHDR")) {
      return { type: "image/png", size: [view.getUint32(16), view.getUint32(20)] };
    }
    if (tag(bytes, 0, "RIFF") && tag(bytes, 8, "WEBP")) {
      return { type: "image/webp", size: webp(bytes, view) };
    }
    if (bytes[0] === 255 && bytes[1] === 216) {
      const header = await file.slice(0, 128 * 1024).arrayBuffer();
      const size = jpeg(new Uint8Array(header)) ||
        (header.byteLength < file.size && jpeg(new Uint8Array(await file.arrayBuffer())));
      return { type: "image/jpeg", size };
    }
    return {};
  }

  async function check(file, { maxMB, maxPixels }) {
    if (!file?.size) throw new Error("图片为空，请重新选择");
    if (file.size > maxMB * 1024 ** 2) throw new Error("图片文件超过 " + maxMB + " MB");
    const { type, size } = await inspect(file);
    if (!type) throw new Error("请选择 JPG、PNG 或 WebP 图片");
    if (!size?.[0] || !size[1]) throw new Error("无法读取图片尺寸，文件可能不完整");
    const [width, height] = size;
    if (width * height > maxPixels) throw new Error("图片像素过大，请缩小后再试");
    // Clipboard items and files with the wrong extension often have no useful MIME type.
    const source = file.type === type ? file : file.slice(0, file.size, type);
    return { source, width, height };
  }

  window.RoamImageInput = { check };
})();
