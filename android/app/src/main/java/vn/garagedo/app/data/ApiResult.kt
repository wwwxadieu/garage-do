package vn.garagedo.app.data

import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import retrofit2.HttpException

sealed interface ApiResult<out T> {
    data class Ok<T>(val value: T) : ApiResult<T>
    data class Err(val message: String, val code: String = "internal", val httpStatus: Int = 0) : ApiResult<Nothing>
}

inline fun <T> ApiResult<T>.onOk(block: (T) -> Unit): ApiResult<T> {
    if (this is ApiResult.Ok) block(value)
    return this
}

inline fun <T> ApiResult<T>.onErr(block: (ApiResult.Err) -> Unit): ApiResult<T> {
    if (this is ApiResult.Err) block(this)
    return this
}

fun <T> ApiResult<T>.getOrNull(): T? = (this as? ApiResult.Ok)?.value

class ApiFailure(val err: ApiResult.Err) : Exception(err.message)

internal fun httpErrorMessage(status: Int): String = when (status) {
    400 -> "Dữ liệu chưa hợp lệ."
    401 -> "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
    403 -> "Bạn không có quyền thực hiện thao tác này."
    404 -> "Không tìm thấy dữ liệu."
    409 -> "Dữ liệu bị trùng."
    413 -> "Ảnh quá lớn (tối đa 5 MB)."
    429 -> "Thao tác quá nhanh, vui lòng thử lại sau ít phút."
    503 -> "Máy chủ đang khởi động hoặc cơ sở dữ liệu chưa sẵn sàng. Thử lại sau giây lát."
    in 500..599 -> "Máy chủ đang gặp sự cố. Thử lại sau."
    else -> "Có lỗi xảy ra (mã $status)."
}

internal fun Throwable.toApiErr(json: Json): ApiResult.Err = when (this) {
    is ApiFailure -> err
    is HttpException -> {
        val status = code()
        val raw = runCatching { response()?.errorBody()?.string() }.getOrNull()
        val parsed = raw?.let { runCatching { json.decodeFromString(ErrorEnvelope.serializer(), it) }.getOrNull() }
        val body = parsed?.error
        ApiResult.Err(
            message = body?.message?.takeIf { it.isNotBlank() } ?: httpErrorMessage(status),
            code = body?.code ?: "http_$status",
            httpStatus = status,
        )
    }
    is SerializationException -> ApiResult.Err("Dữ liệu từ máy chủ không đúng định dạng.", "parse")
    is IOException -> ApiResult.Err(
        "Không kết nối được máy chủ. Kiểm tra mạng hoặc địa chỉ server trong Tài khoản.",
        "network",
    )
    else -> ApiResult.Err(message ?: "Có lỗi không xác định.", "internal")
}

internal suspend fun <T> safeCall(json: Json, block: suspend () -> T): ApiResult<T> = try {
    ApiResult.Ok(block())
} catch (e: CancellationException) {
    throw e
} catch (e: Throwable) {
    e.toApiErr(json)
}
