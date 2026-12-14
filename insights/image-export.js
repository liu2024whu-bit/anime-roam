/* Image encoding and ZIP assembly run in the same local worker. */
(() => {
  "use strict";

  async function thumbnail(file, longEdge, format) {
    const bitmap = await createImageBitmap(file);
    try {
      if (bitmap.width * bitmap.height > 40_000_000) throw new Error("图片尺寸过大");
      const scale = Math.min(1, longEdge / Math.max(bitmap.width, bitmap.height));
      const width = Math.max(1, Math.round(bitmap.width * scale));
      const height = Math.max(1, Math.round(bitmap.height * scale));
      const offscreen = typeof OffscreenCanvas === "function" && typeof OffscreenCanvas.prototype.convertToBlob === "function";
      const canvas = offscreen ? new OffscreenCanvas(width, height) : document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext("2d");
      context.imageSmoothingQuality = "high";
      context.drawImage(bitmap, 0, 0, width, height);
      const blob = offscreen ? await canvas.convertToBlob({ type: format, quality: .82 })
        : await new Promise((resolve) => canvas.toBlob(resolve, format, .82));
      if (!blob?.size || !["image/png", "image/webp"].includes(blob.type)) throw new Error("图片未能导出");
      return { blob, width, height, originalWidth: bitmap.width, originalHeight: bitmap.height };
    } finally {
      bitmap.close();
    }
  }

  const table = Uint32Array.from({ length: 256 }, (_, code) => {
    for (let bit = 0; bit < 8; bit++) code = (code >>> 1) ^ (code & 1 ? 0xedb88320 : 0);
    return code >>> 0;
  });
  function crc32(bytes) {
    let value = 0xffffffff;
    for (const byte of bytes) value = (value >>> 8) ^ table[(value ^ byte) & 255];
    return (value ^ 0xffffffff) >>> 0;
  }

  // ZIP uses method 0 here because the images already have their own compression.
  async function archive(entries) {
    const parts = [], directory = [], encoder = new TextEncoder();
    let offset = 0, length = 0;
    const utf8Name = 0x0800, dosDate = 0x21;
    for (const { name, blob } of entries) {
      const file = encoder.encode(name);
      const bytes = new Uint8Array(await blob.arrayBuffer());
      const crc = crc32(bytes);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, utf8Name, true);
      local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, bytes.length, true);
      local.setUint32(22, bytes.length, true);
      local.setUint16(26, file.length, true);
      const entry = new DataView(new ArrayBuffer(46));
      entry.setUint32(0, 0x02014b50, true);
      entry.setUint16(4, 20, true);
      entry.setUint16(6, 20, true);
      entry.setUint16(8, utf8Name, true);
      entry.setUint16(14, dosDate, true);
      entry.setUint32(16, crc, true);
      entry.setUint32(20, bytes.length, true);
      entry.setUint32(24, bytes.length, true);
      entry.setUint16(28, file.length, true);
      entry.setUint32(42, offset, true);
      parts.push(local.buffer, file, blob);
      directory.push(entry.buffer, file);
      offset += local.byteLength + file.length + bytes.length;
      length += entry.byteLength + file.length;
    }
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true);
    end.setUint16(8, entries.length, true);
    end.setUint16(10, entries.length, true);
    end.setUint32(12, length, true);
    end.setUint32(16, offset, true);
    return new Blob([...parts, ...directory, end.buffer], { type: "application/zip" });
  }

  const operations = { thumbnail, archive };
  if (typeof document !== "undefined") window.RoamImageExport = operations;
  else self.onmessage = async ({ data: { action, args } }) => {
    try { self.postMessage({ result: await operations[action](...args) }); }
    catch { self.postMessage({ error: true }); }
  };
})();
