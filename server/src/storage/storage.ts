// Where uploaded and generated files are kept. Today that is a folder on disk;
// an object store (S3 or similar) can replace it by offering the same three
// functions. A file is written once under its key and never changed, so a
// client's original always stays as it was uploaded.

import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

export interface StoredFile {
  size: number;
  sha256: string;
}

export interface FileStorage {
  /** Stores bytes under a new key. Refuses a key that is already taken. */
  put(key: string, source: Buffer | Readable): Promise<StoredFile>;
  read(key: string): Promise<Readable>;
  remove(key: string): Promise<void>;
}

export function createDiskStorage(root: string): FileStorage {
  const base = resolve(root);

  // Keys are made by the server, but a key must still never lead outside the folder.
  const pathFor = (key: string) => {
    if (!/^[A-Za-z0-9_-]+(\/[A-Za-z0-9_.-]+)+$/.test(key) || key.includes("..")) throw new Error("This is not a valid storage key.");
    const path = resolve(base, key);
    if (!path.startsWith(base + sep)) throw new Error("This is not a valid storage key.");
    return path;
  };

  return {
    async put(key, source) {
      const path = pathFor(key);
      if (await stat(path).then(() => true, () => false)) throw new Error("A file is already stored under this key.");
      await mkdir(dirname(path), { recursive: true });
      const hash = createHash("sha256");
      let size = 0;
      const input = Buffer.isBuffer(source) ? Readable.from([source]) : source;
      const partial = `${path}.part`;
      try {
        await pipeline(
          input,
          async function* (chunks) {
            for await (const chunk of chunks) {
              const bytes = chunk as Buffer;
              hash.update(bytes);
              size += bytes.length;
              yield bytes;
            }
          },
          createWriteStream(partial, { flags: "wx" }),
        );
        // The file appears under its real name only once it is complete.
        await rename(partial, path);
      } catch (error) {
        await rm(partial, { force: true });
        throw error;
      }
      return { size, sha256: hash.digest("hex") };
    },

    async read(key) {
      const path = pathFor(key);
      await stat(path);
      return createReadStream(path);
    },

    async remove(key) {
      await rm(pathFor(key), { force: true });
    },
  };
}
