import * as arrow from "apache-arrow-ipc";
import { AsyncByteQueue } from "apache-arrow-ipc/io/stream";
import { Footer } from "apache-arrow-ipc/ipc/metadata/file";
import { Message } from "apache-arrow-ipc/ipc/metadata/message";
import lz4 from "lz4js";

// Kept separate from Arrow 17 used by DuckDB and legacy browser/byte adapters.
// IPC BUFFER prefixes are *uncompressed* lengths (Message.fbs). Arrow JS 21.2.0
// writes compressed lengths. Repair only that defect in this pinned subclass;
// a raw-metadata fixture independently checks it. No outer compression envelope.
arrow.compressionRegistry.set(arrow.CompressionType.LZ4_FRAME, {
  encode: lz4.compress,
  decode: lz4.decompress,
});
export { arrow };
// Arrow's -1 fallback vectors otherwise retain views into the serialized batch
// body, pinning compressed siblings too. Detach only decoded buffers before
// publishing the vector store; no canonical row/string reconstruction cache.
export const ownDecodedBuffer = (buffer) =>
  !buffer || (buffer.byteOffset === 0 && buffer.byteLength === buffer.buffer.byteLength)
    ? buffer
    : new buffer.constructor(buffer);
export function ownDecodedBatch(batch) {
  const own = (data) =>
    data.clone(
      data.type,
      data.offset,
      data.length,
      data.nullCount,
      data.buffers.map(ownDecodedBuffer),
      data.children.map(own),
    );
  return new arrow.RecordBatch(batch.schema, own(batch.data));
}
export const ipcCodec = Object.freeze({
  name: "LZ4_FRAME",
  level: null,
  settings: "lz4js 0.2.0 fixed fast encoder; per-buffer fallback -1 when larger",
});
class FileWriter extends arrow.RecordBatchFileWriter {
  _compressBodyBuffers(buffers) {
    const result = super._compressBodyBuffers(buffers);
    for (let i = 0; i < buffers.length; i++) {
      const prefix = result.buffers[i * 2];
      if (
        prefix.byteLength &&
        new DataView(prefix.buffer, prefix.byteOffset).getBigInt64(0, true) >= 0n
      )
        new DataView(prefix.buffer, prefix.byteOffset).setBigInt64(
          0,
          BigInt(buffers[i].byteLength),
          true,
        );
    }
    return result;
  }
}

// Flush one record batch at a time. Never queue a serialized whole file.
export function ipcWriter(write) {
  const sink = new AsyncByteQueue();
  sink.write = (chunk) => write(chunk);
  const writer = new FileWriter({ compressionType: arrow.CompressionType.LZ4_FRAME });
  writer.reset(sink);
  let started = false;
  return {
    write(table) {
      if (!started) {
        writer.reset(sink, table.schema);
        started = true;
      }
      for (const batch of table.batches) writer.write(batch);
    },
    close() {
      writer.finish();
    },
  };
}

// Positional footer/message/buffer verification; also rejects truncated files,
// invalid framing, missing codec and invalid advertised decompression lengths.
export function inspectIPC(readAt, size) {
  const tail = readAt(size - 10, 10);
  if (
    new TextDecoder().decode(readAt(0, 6)) !== "ARROW1" ||
    new TextDecoder().decode(tail.subarray(4)) !== "ARROW1"
  )
    throw new Error("Invalid Arrow file magic");
  const footerLength = new DataView(tail.buffer, tail.byteOffset).getInt32(0, true);
  if (footerLength < 1 || footerLength > size - 18) throw new Error("Invalid Arrow footer");
  const footer = Footer.decode(readAt(size - 10 - footerLength, footerLength));
  let compressedBuffers = 0,
    storedBuffers = 0,
    decodedBytes = 0,
    maxBodyBytes = 0;
  for (let i = 0; i < footer.numRecordBatches; i++) {
    const block = footer.getRecordBatch(i),
      offset = Number(block.offset);
    const prefix = readAt(offset, 8),
      metaLength = new DataView(prefix.buffer, prefix.byteOffset).getInt32(4, true);
    if (metaLength + 8 !== block.metaDataLength) throw new Error("Invalid Arrow block length");
    const message = Message.decode(readAt(offset + 8, metaLength)),
      header = message.header();
    if (header.compression?.type !== arrow.CompressionType.LZ4_FRAME)
      throw new Error("Arrow LZ4_FRAME required");
    if (message.bodyLength !== Number(block.bodyLength))
      throw new Error("Invalid Arrow body length");
    maxBodyBytes = Math.max(maxBodyBytes, message.bodyLength);
    for (const region of header.buffers) {
      if (!region.length) continue;
      if (
        region.offset < 0 ||
        region.length < 8 ||
        region.offset + region.length > message.bodyLength
      )
        throw new Error("Invalid Arrow buffer bounds");
      const b = readAt(offset + block.metaDataLength + region.offset, region.length);
      const length = Number(new DataView(b.buffer, b.byteOffset).getBigInt64(0, true));
      if (length === -1) {
        storedBuffers++;
        decodedBytes += b.length - 8;
      } else {
        if (!Number.isSafeInteger(length) || length < 0 || length > 1073741824)
          throw new Error("Invalid Arrow decompression length");
        // lz4js 0.2.0 decompress() clips its returned array to this allocation on
        // overflow. The frame decoder returns the logical byte count even when
        // writes exceed the bounded destination; compare that count, not its size.
        const decodedLength = lz4.decompressFrame(b.subarray(8), new Uint8Array(length));
        if (decodedLength !== length) throw new Error("Arrow uncompressed length mismatch");
        compressedBuffers++;
        decodedBytes += length;
      }
    }
  }
  return {
    recordBatches: footer.numRecordBatches,
    metadataVersion: footer.schema.metadataVersion,
    compressedBuffers,
    storedBuffers,
    decodedBytes,
    maxBodyBytes,
  };
}
