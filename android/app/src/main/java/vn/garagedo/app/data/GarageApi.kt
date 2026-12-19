package vn.garagedo.app.data

import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Multipart
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Part as MultipartPart
import retrofit2.http.Path
import retrofit2.http.Query

interface GarageApi {
    @GET("health")
    suspend fun health(): Health

    // Auth
    @POST("auth/register")
    suspend fun register(@Body body: RegisterRequest): AuthResponse

    @POST("auth/login")
    suspend fun login(@Body body: LoginRequest): AuthResponse

    @GET("me")
    suspend fun me(): User

    @PATCH("me")
    suspend fun updateMe(@Body body: UpdateMeRequest): User

    @GET("me/stats")
    suspend fun stats(): Stats

    @GET("me/shops")
    suspend fun shops(): List<String>

    // Catalog
    @GET("catalog/status")
    suspend fun catalogStatus(): CatalogStatus

    @GET("catalog/brands")
    suspend fun brands(): List<Brand>

    @GET("catalog/models")
    suspend fun models(
        @Query("brandId") brandId: String?,
        @Query("q") q: String?,
        @Query("style") style: String?,
    ): List<BikeModel>

    @GET("catalog/styles")
    suspend fun styles(): List<StyleCount>

    @POST("catalog/refresh")
    suspend fun refreshCatalog(): CatalogStatus

    // Bikes
    @GET("bikes")
    suspend fun bikes(): List<Bike>

    @POST("bikes")
    suspend fun createBike(@Body body: CreateBikeRequest): Bike

    @PATCH("bikes/{id}")
    suspend fun updateBike(@Path("id") id: String, @Body body: UpdateBikeRequest): Bike

    @DELETE("bikes/{id}")
    suspend fun deleteBike(@Path("id") id: String): Response<Unit>

    // Notes
    @GET("bikes/{id}/notes")
    suspend fun notes(@Path("id") bikeId: String): List<NoteSummary>

    @POST("bikes/{id}/notes")
    suspend fun createNote(@Path("id") bikeId: String, @Body body: CreateNoteRequest): Note

    @GET("notes/{id}")
    suspend fun note(@Path("id") id: String): Note

    @PATCH("notes/{id}")
    suspend fun updateNote(@Path("id") id: String, @Body body: UpdateNoteRequest): Note

    @DELETE("notes/{id}")
    suspend fun deleteNote(@Path("id") id: String): Response<Unit>

    @POST("notes/{id}/duplicate")
    suspend fun duplicateNote(@Path("id") id: String): Note

    // Parts
    @POST("notes/{id}/parts")
    suspend fun createPart(@Path("id") noteId: String, @Body body: PartRequest): Part

    @PATCH("parts/{id}")
    suspend fun updatePart(@Path("id") id: String, @Body body: PartRequest): Part

    @PATCH("parts/{id}")
    suspend fun updatePartStatus(@Path("id") id: String, @Body body: PartStatusRequest): Part

    @DELETE("parts/{id}")
    suspend fun deletePart(@Path("id") id: String): Response<Unit>

    @POST("notes/{id}/quick-add")
    suspend fun quickAdd(@Path("id") noteId: String, @Body body: QuickAddRequest): Part

    // Photos
    @Multipart
    @POST("photos")
    suspend fun uploadPhoto(
        @MultipartPart file: MultipartBody.Part,
        @MultipartPart("kind") kind: RequestBody,
        @MultipartPart("noteId") noteId: RequestBody?,
        @MultipartPart("partId") partId: RequestBody?,
        @MultipartPart("bikeId") bikeId: RequestBody?,
    ): Photo

    @DELETE("photos/{id}")
    suspend fun deletePhoto(@Path("id") id: String): Response<Unit>
}
