/**
 * v1.6 — member sample photos for catalog models (API.md "v1.6").
 *   POST   /catalog/models/:id/image                          multipart `file` (≤ 10 MB)
 *   DELETE /catalog/models/:id/image                          uploader only
 *   POST   /bikes/:id/photos/:photoId/use-as-model-image      bike owner, one of that bike's photos
 * GET /catalog/models/:id/image (public, resized WebP) lives in catalog.ts and serves these too.
 */
import type { FastifyPluginAsync, FastifyReply } from 'fastify';
import type { Sql } from '../db.js';
import type { CatalogService } from '../catalog/service.js';
import { ApiError, badRequest, notFound } from '../errors.js';
import { idParam } from '../validate.js';
import {
  MEMBER_MAX_UPLOAD_BYTES,
  MemberImageError,
  UploadLimiter,
  processMemberImage,
  removeMemberImage,
  setMemberImage,
} from '../catalog/member-images.js';
import { getModel } from './catalog.js';
import { getBike } from './bikes.js';
import { toBike } from './serializers.js';

const TOO_LARGE = 'Ảnh quá lớn (tối đa 10 MB)';
const CONFLICT = 'Mẫu xe này đã có ảnh chính hãng hoặc Wikimedia, không thể thay';
/** Bike photos that show the bike itself (receipts/part close-ups are never published). */
const BIKE_PHOTO_KINDS = ['bike', 'before', 'after'];

export const modelImageRoutes: FastifyPluginAsync<{ sql: Sql; catalog: CatalogService; limiter?: UploadLimiter }> = async (
  app,
  { sql, catalog, limiter = new UploadLimiter() },
) => {
  const limit = (userId: string, reply: FastifyReply) => {
    const wait = limiter.take(userId);
    if (wait) {
      reply.header('Retry-After', String(wait));
      throw new ApiError(429, 'rate_limited', 'Bạn đã đặt quá nhiều ảnh mẫu trong 1 giờ, thử lại sau');
    }
  };

  /** Process + store; maps the outcome to the API errors. Returns the fresh model DTO. */
  const apply = async (modelId: string, userId: string, input: Buffer) => {
    let img;
    try {
      img = await catalog.thumbs.withSlot(() => processMemberImage(input));
    } catch (e) {
      if (e instanceof MemberImageError) throw badRequest(e.message);
      throw e;
    }
    const res = await setMemberImage(sql, modelId, userId, img);
    if (!res.ok) {
      if (res.reason === 'not_found') throw notFound('Không tìm thấy mẫu xe');
      throw new ApiError(409, 'conflict', CONFLICT);
    }
    catalog.warmThumbs([modelId]);
    return (await getModel(sql, modelId, userId))!;
  };

  app.post('/catalog/models/:id/image', async (req, reply) => {
    const id = idParam(req.params);
    if (!req.isMultipart()) throw badRequest('Cần gửi ảnh dạng multipart/form-data');
    // Cheap checks before reading the body: unknown model → 404, official/Wikimedia → 409.
    const [m] = await sql<{ image_kind: string | null; image_url: string | null }[]>`
      SELECT image_kind, image_url FROM catalog_models WHERE id = ${id}`;
    if (!m) throw notFound('Không tìm thấy mẫu xe');
    if (m.image_kind !== 'user' && (m.image_url || m.image_kind)) throw new ApiError(409, 'conflict', CONFLICT);
    limit(req.userId, reply);
    let file: Buffer | null = null;
    try {
      for await (const part of req.parts({ limits: { fileSize: MEMBER_MAX_UPLOAD_BYTES, files: 1 } })) {
        if (part.type !== 'file') continue;
        if (part.fieldname !== 'file' || file) {
          await part.toBuffer();
          continue;
        }
        file = await part.toBuffer();
      }
    } catch (e) {
      const err = e as { code?: string; statusCode?: number };
      if (err.code === 'FST_REQ_FILE_TOO_LARGE' || err.statusCode === 413) throw new ApiError(413, 'too_large', TOO_LARGE);
      throw e;
    }
    if (!file || !file.length) throw badRequest('Thiếu file ảnh');
    return apply(id, req.userId, file);
  });

  app.delete('/catalog/models/:id/image', async (req) => {
    const id = idParam(req.params);
    const r = await removeMemberImage(sql, id, req.userId);
    if (r === 'not_found') throw notFound('Mẫu xe này không có ảnh thành viên');
    if (r === 'forbidden') throw new ApiError(403, 'forbidden', 'Chỉ người đặt ảnh mới gỡ được ảnh này');
    // Back to "no image": look it up again right away (priority), like a model someone is viewing.
    catalog.images.enqueue([id], { priority: true });
    return (await getModel(sql, id, req.userId))!;
  });

  app.post('/bikes/:id/photos/:photoId/use-as-model-image', async (req, reply) => {
    const bikeId = idParam(req.params);
    const photoId = idParam(req.params, 'photoId');
    const uid = req.userId;
    const bike = await getBike(sql, uid, bikeId);
    if (!bike) throw notFound('Không tìm thấy xe');
    if (!bike.model_id) throw badRequest('Xe này chưa gắn với mẫu xe trong danh mục');
    const [p] = await sql<{ data: Buffer }[]>`
      SELECT p.data FROM photos p
      WHERE p.id = ${photoId} AND p.owner_id = ${uid} AND p.kind IN ${sql(BIKE_PHOTO_KINDS)}
        AND (p.bike_id = ${bikeId}
             OR p.note_id IN (SELECT n.id FROM notes n WHERE n.bike_id = ${bikeId} AND n.owner_id = ${uid}))`;
    if (!p) throw notFound('Không tìm thấy ảnh của xe này');
    const [m] = await sql<{ image_kind: string | null; image_url: string | null }[]>`
      SELECT image_kind, image_url FROM catalog_models WHERE id = ${bike.model_id}`;
    if (!m) throw notFound('Không tìm thấy mẫu xe');
    if (m.image_kind !== 'user' && (m.image_url || m.image_kind)) throw new ApiError(409, 'conflict', CONFLICT);
    limit(uid, reply);
    const model = await apply(bike.model_id, uid, Buffer.from(p.data));
    return { model, bike: toBike((await getBike(sql, uid, bikeId))!) };
  });
};
