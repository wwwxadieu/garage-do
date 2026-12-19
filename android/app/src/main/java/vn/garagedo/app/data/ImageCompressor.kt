package vn.garagedo.app.data

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.media.ExifInterface
import android.net.Uri
import java.io.ByteArrayOutputStream
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

/** Downscales a picked image to ≤ [maxSide]px (long side), fixes EXIF rotation, encodes JPEG q85. */
object ImageCompressor {
    suspend fun compress(context: Context, uri: Uri, maxSide: Int = 1600, quality: Int = 85): ByteArray =
        withContext(Dispatchers.IO) {
            val resolver = context.contentResolver

            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val w = bounds.outWidth
            val h = bounds.outHeight
            if (w <= 0 || h <= 0) throw ApiFailure(ApiResult.Err("Không đọc được ảnh đã chọn.", "image"))

            var sample = 1
            while (maxOf(w, h) / (sample * 2) >= maxSide) sample *= 2

            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val decoded = resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, opts) }
                ?: throw ApiFailure(ApiResult.Err("Không đọc được ảnh đã chọn.", "image"))

            val rotation = runCatching {
                resolver.openInputStream(uri)?.use { input ->
                    when (ExifInterface(input).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)) {
                        ExifInterface.ORIENTATION_ROTATE_90 -> 90f
                        ExifInterface.ORIENTATION_ROTATE_180 -> 180f
                        ExifInterface.ORIENTATION_ROTATE_270 -> 270f
                        else -> 0f
                    }
                } ?: 0f
            }.getOrDefault(0f)

            val longSide = maxOf(decoded.width, decoded.height)
            val scale = if (longSide > maxSide) maxSide.toFloat() / longSide else 1f
            val matrix = Matrix().apply {
                if (scale != 1f) postScale(scale, scale)
                if (rotation != 0f) postRotate(rotation)
            }
            val finalBitmap = if (scale != 1f || rotation != 0f) {
                Bitmap.createBitmap(decoded, 0, 0, decoded.width, decoded.height, matrix, true)
            } else {
                decoded
            }
            val out = ByteArrayOutputStream()
            finalBitmap.compress(Bitmap.CompressFormat.JPEG, quality, out)
            if (finalBitmap !== decoded) decoded.recycle()
            finalBitmap.recycle()
            out.toByteArray()
        }
}
