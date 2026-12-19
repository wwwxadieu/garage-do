package vn.garagedo.app.data

import java.lang.reflect.Type
import kotlinx.serialization.KSerializer
import kotlinx.serialization.json.Json
import kotlinx.serialization.serializer
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.ResponseBody
import retrofit2.Converter
import retrofit2.Retrofit

/**
 * Minimal kotlinx.serialization converter for Retrofit (keeps the dependency surface small).
 * Only handles types that are @Serializable (or lists of them / String lists).
 */
class JsonConverterFactory(private val json: Json) : Converter.Factory() {

    private val mediaType = "application/json; charset=utf-8".toMediaType()

    override fun responseBodyConverter(
        type: Type,
        annotations: Array<out Annotation>,
        retrofit: Retrofit,
    ): Converter<ResponseBody, *>? {
        if (type == Unit::class.java || type == Void::class.java) return null
        val serializer: KSerializer<Any?> = runCatching {
            @Suppress("UNCHECKED_CAST")
            json.serializersModule.serializer(type) as KSerializer<Any?>
        }.getOrNull() ?: return null
        return Converter<ResponseBody, Any?> { body ->
            body.use { json.decodeFromString(serializer, it.string()) }
        }
    }

    override fun requestBodyConverter(
        type: Type,
        parameterAnnotations: Array<out Annotation>,
        methodAnnotations: Array<out Annotation>,
        retrofit: Retrofit,
    ): Converter<*, RequestBody>? {
        if (type == RequestBody::class.java) return null
        val serializer: KSerializer<Any?> = runCatching {
            @Suppress("UNCHECKED_CAST")
            json.serializersModule.serializer(type) as KSerializer<Any?>
        }.getOrNull() ?: return null
        return Converter<Any?, RequestBody> { value ->
            json.encodeToString(serializer, value).toRequestBody(mediaType)
        }
    }
}
