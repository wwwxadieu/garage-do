import type { FastifyPluginAsync } from 'fastify';
import type { Sql } from '../db.js';
import { ApiError, badRequest, notFound } from '../errors.js';
import { imageSize, sniffMime } from '../photos/image.js';
import { idParam, isUuid } from '../validate.js';
import { toPhoto, type PhotoRow } from './serializers.js';
import { touchNote } from './notes.js';

export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
const KINDS = ['before', 'after', 'part', 'bike', 'receipt'] as const;
type Kind = (typeof KINDS)[number];

const PHOTO_COLS = ['id', 'note_id', 'part_id', 'kind', 'width', 'height', 'created_at'];

export const photoRoutes: FastifyPluginAsync<{ sql: Sql }> = async (app, { sql }) => {
  app.post('/photos', async (req, reply) => {
    if (!req.isMultipart()) throw badRequest('Cần gửi ảnh dạng multipart/form-data');
    const fields: Record<string, string> = {};
    let file: Buffer | null = null;
    for await (const part of req.parts()) {
      if (part.type === 'file') {
        if (part.fieldname !== 'file' || file) {
          await part.toBuffer(); // drain
          continue;
        }
        file = await part.toBuffer(); // throws 413 past MAX_PHOTO_BYTES
      } else {
        fields[part.fieldname] = String(part.value ?? '').trim();
      }
    }
    if (!file || file.length === 0) throw badRequest('Thiếu file ảnh');
    if (file.length > MAX_PHOTO_BYTES) throw new ApiError(413, 'too_large', 'Ảnh quá lớn (tối đa 5 MB)');
    const mime = sniffMime(file);
    if (!mime) throw badRequest('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP');

    const kind = fields.kind as Kind;
    if (!KINDS.includes(kind)) throw badRequest('Loại ảnh không hợp lệ');
    const ids: Record<'noteId' | 'partId' | 'bikeId', string | null> = { noteId: null, partId: null, bikeId: null };
    for (const k of ['noteId', 'partId', 'bikeId'] as const) {
      const v = fields[k];
      if (v) {
        if (!isUuid(v)) throw notFound();
        ids[k] = v.toLowerCase();
      }
    }

    let noteId: string | null = null;
    let partId: string | null = null;
    let bikeId: string | null = null;
    const uid = req.userId;
    if (kind === 'before' || kind === 'after') {
      if (!ids.noteId) throw badRequest('Thiếu noteId cho ảnh trước/sau');
      const [n] = await sql`SELECT 1 FROM notes WHERE id = ${ids.noteId} AND owner_id = ${uid}`;
      if (!n) throw notFound('Không tìm thấy ghi chú');
      noteId = ids.noteId;
    } else if (kind === 'part' || kind === 'receipt') {
      if (!ids.partId)
        throw badRequest(kind === 'part' ? 'Thiếu partId cho ảnh món đồ' : 'Thiếu partId cho ảnh hoá đơn / bảo hành');
      const [p] = await sql<{ note_id: string }[]>`SELECT note_id FROM parts WHERE id = ${ids.partId} AND owner_id = ${uid}`;
      if (!p) throw notFound('Không tìm thấy món đồ');
      partId = ids.partId;
      noteId = p.note_id;
    } else {
      if (!ids.bikeId) throw badRequest('Thiếu bikeId cho ảnh xe');
      const [b] = await sql`SELECT 1 FROM bikes WHERE id = ${ids.bikeId} AND owner_id = ${uid}`;
      if (!b) throw notFound('Không tìm thấy xe');
      bikeId = ids.bikeId;
    }

    const size = imageSize(file, mime);
    const row = await sql.begin(async (tx) => {
      if (kind === 'before' || kind === 'after') {
        await tx`DELETE FROM photos WHERE note_id = ${noteId} AND kind = ${kind} AND owner_id = ${uid}`;
      }
      const [r] = await tx<PhotoRow[]>`
        INSERT INTO photos (owner_id, note_id, part_id, bike_id, kind, mime, size, width, height, data)
        VALUES (${uid}, ${noteId}, ${partId}, ${bikeId}, ${kind}, ${mime}, ${file!.length},
                ${size?.width ?? null}, ${size?.height ?? null}, ${file})
        RETURNING ${tx(PHOTO_COLS)}`;
      if (kind === 'bike') {
        await tx`UPDATE bikes SET cover_photo_id = ${r.id}, updated_at = now() WHERE id = ${bikeId} AND owner_id = ${uid}`;
        // Only one cover per bike: drop the previous ones.
        await tx`DELETE FROM photos WHERE bike_id = ${bikeId} AND kind = 'bike' AND id <> ${r.id} AND owner_id = ${uid}`;
      }
      return r;
    });
    if (noteId) await touchNote(sql, uid, noteId);
    return reply.status(201).send(toPhoto(row));
  });

  app.get('/photos/:id', async (req, reply) => {
    const id = idParam(req.params);
    const [p] = await sql<{ mime: string; data: Buffer }[]>`
      SELECT mime, data FROM photos WHERE id = ${id} AND owner_id = ${req.userId}`;
    if (!p) throw notFound('Không tìm thấy ảnh');
    return reply
      .header('content-type', p.mime)
      .header('cache-control', 'private, max-age=31536000, immutable')
      .header('x-content-type-options', 'nosniff')
      .send(p.data);
  });

  app.delete('/photos/:id', async (req, reply) => {
    const id = idParam(req.params);
    const [p] = await sql<{ note_id: string | null }[]>`
      DELETE FROM photos WHERE id = ${id} AND owner_id = ${req.userId} RETURNING note_id`;
    if (!p) throw notFound('Không tìm thấy ảnh');
    if (p.note_id) await touchNote(sql, req.userId, p.note_id);
    return reply.status(204).send();
  });
};
