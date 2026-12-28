import "server-only";
import { crc32 } from "node:zlib";

// ZIP sem compressão (STORE) gerado em streaming: fotos e PDFs já são comprimidos,
// e o streaming evita o limite de 4,5 MB de resposta das funções da Vercel.
/** `data` pode devolver null para pular a entrada (ex.: arquivo que não existe mais). */
export type ZipEntry = { name: string; date: Date; data: () => Promise<Buffer | null> };

function dosTime(d: Date) {
  // Horário de São Paulo, como o RH vê no computador.
  const l = new Date(d.getTime() - 3 * 3600000);
  const time = (l.getUTCHours() << 11) | (l.getUTCMinutes() << 5) | Math.floor(l.getUTCSeconds() / 2);
  const date = ((Math.max(1980, l.getUTCFullYear()) - 1980) << 9) | ((l.getUTCMonth() + 1) << 5) | l.getUTCDate();
  return { time, date };
}

export function zipStream(entries: ZipEntry[]): ReadableStream<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  let i = 0;
  let count = 0;
  return new ReadableStream({
    async pull(controller) {
      let e: ZipEntry | undefined;
      let data: Buffer | null = null;
      while (i < entries.length && !data) {
        e = entries[i++];
        data = await e.data();
      }
      if (e && data) {
        const name = Buffer.from(e.name, "utf8");
        const crc = crc32(data);
        const { time, date } = dosTime(e.date);
        const local = Buffer.alloc(30);
        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(20, 4);
        local.writeUInt16LE(0x0800, 6); // nomes em UTF-8
        local.writeUInt16LE(0, 8); // STORE
        local.writeUInt16LE(time, 10);
        local.writeUInt16LE(date, 12);
        local.writeUInt32LE(crc, 14);
        local.writeUInt32LE(data.length, 18);
        local.writeUInt32LE(data.length, 22);
        local.writeUInt16LE(name.length, 26);
        local.writeUInt16LE(0, 28);
        const cd = Buffer.alloc(46);
        cd.writeUInt32LE(0x02014b50, 0);
        cd.writeUInt16LE(20, 4);
        cd.writeUInt16LE(20, 6);
        cd.writeUInt16LE(0x0800, 8);
        cd.writeUInt16LE(0, 10);
        cd.writeUInt16LE(time, 12);
        cd.writeUInt16LE(date, 14);
        cd.writeUInt32LE(crc, 16);
        cd.writeUInt32LE(data.length, 20);
        cd.writeUInt32LE(data.length, 24);
        cd.writeUInt16LE(name.length, 28);
        cd.writeUInt32LE(offset, 42);
        central.push(cd, name);
        controller.enqueue(new Uint8Array(Buffer.concat([local, name, data])));
        offset += 30 + name.length + data.length;
        count++;
        return;
      }
      const dir = Buffer.concat(central);
      const end = Buffer.alloc(22);
      end.writeUInt32LE(0x06054b50, 0);
      end.writeUInt16LE(count, 8);
      end.writeUInt16LE(count, 10);
      end.writeUInt32LE(dir.length, 12);
      end.writeUInt32LE(offset, 16);
      controller.enqueue(new Uint8Array(Buffer.concat([dir, end])));
      controller.close();
    },
  });
}

/** Nome seguro para arquivo/pasta dentro do ZIP (Windows inclusive). */
export function safeName(s: string, max = 80) {
  return s.normalize("NFC").replace(/[\\/:*?"<>|\x00-\x1f]/g, "").replace(/\s+/g, " ").trim().slice(0, max) || "arquivo";
}
