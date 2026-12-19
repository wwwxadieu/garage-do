package vn.garagedo.app.data

import java.util.concurrent.TimeUnit
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch
import kotlinx.serialization.json.Json
import okhttp3.Interceptor
import okhttp3.OkHttpClient
import okhttp3.Response
import okhttp3.logging.HttpLoggingInterceptor
import retrofit2.Retrofit
import vn.garagedo.app.BuildConfig

/** Retrofit is built against this placeholder; [BaseUrlInterceptor] rewrites it to the live server URL. */
const val PLACEHOLDER_BASE_URL = "http://garage.placeholder/"

/** Rewrites placeholder requests to the currently configured server (supports a path prefix). */
class BaseUrlInterceptor(private val session: SessionStore) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        if (request.url.host != "garage.placeholder") return chain.proceed(request)
        val base = session.baseUrl
        val prefix = base.encodedPath.trimEnd('/')
        val newUrl = request.url.newBuilder()
            .scheme(base.scheme)
            .host(base.host)
            .port(base.port)
            .encodedPath(prefix + request.url.encodedPath)
            .build()
        return chain.proceed(request.newBuilder().url(newUrl).build())
    }
}

/** Adds the bearer token to requests going to our server, and logs out on 401. */
class AuthInterceptor(
    private val session: SessionStore,
    private val scope: CoroutineScope,
) : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response {
        val request = chain.request()
        val token = session.token
        val isOurServer = request.url.host == session.baseUrl.host
        val isAuthCall = request.url.encodedPath.contains("/auth/")
        val authed = if (token != null && isOurServer && !isAuthCall) {
            request.newBuilder().header("Authorization", "Bearer $token").build()
        } else {
            request
        }
        val response = chain.proceed(authed)
        if (response.code == 401 && token != null && isOurServer && !isAuthCall) {
            scope.launch { session.logout() }
        }
        return response
    }
}

/**
 * Identifies the app on every request. Wikimedia (model images) rejects/throttles generic
 * library user agents such as "okhttp/4.x", so set an explicit one.
 */
class UserAgentInterceptor : Interceptor {
    override fun intercept(chain: Interceptor.Chain): Response =
        chain.proceed(
            chain.request().newBuilder()
                .header("User-Agent", "GarageDo-Android/${BuildConfig.VERSION_NAME} (personal motorbike notes app)")
                .build(),
        )
}

class Network(session: SessionStore, scope: CoroutineScope) {
    val json: Json = Json {
        ignoreUnknownKeys = true
        coerceInputValues = true
        explicitNulls = false
        encodeDefaults = false
        isLenient = true
    }

    /**
     * Shared client — also used by Coil for /photos/{id} AND external model images (Wikimedia).
     * [AuthInterceptor] only attaches the bearer token when the host is our API host, so the token
     * never leaks to third-party image hosts.
     */
    val baseClient: OkHttpClient = OkHttpClient.Builder()
        .connectTimeout(20, TimeUnit.SECONDS)
        .readTimeout(30, TimeUnit.SECONDS)
        .writeTimeout(60, TimeUnit.SECONDS)
        .addInterceptor(UserAgentInterceptor())
        .addInterceptor(AuthInterceptor(session, scope))
        .build()

    private val apiClient: OkHttpClient = baseClient.newBuilder().apply {
        interceptors().add(0, BaseUrlInterceptor(session))
        if (BuildConfig.DEBUG) {
            addInterceptor(HttpLoggingInterceptor().apply { level = HttpLoggingInterceptor.Level.BASIC })
        }
    }.build()

    val api: GarageApi = Retrofit.Builder()
        .baseUrl(PLACEHOLDER_BASE_URL)
        .client(apiClient)
        .addConverterFactory(JsonConverterFactory(json))
        .build()
        .create(GarageApi::class.java)
}
