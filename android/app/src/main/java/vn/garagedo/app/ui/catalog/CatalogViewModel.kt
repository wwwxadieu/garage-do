package vn.garagedo.app.ui.catalog

import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import vn.garagedo.app.data.ApiResult
import vn.garagedo.app.data.BikeStyles
import vn.garagedo.app.data.BikeModel
import vn.garagedo.app.data.Brand
import vn.garagedo.app.data.CatalogStatus
import vn.garagedo.app.data.CreateBikeRequest
import vn.garagedo.app.data.GarageRepository
import vn.garagedo.app.data.StyleCount
import vn.garagedo.app.ui.common.Labels
import vn.garagedo.app.ui.common.StyleOption

class CatalogViewModel(private val repo: GarageRepository) : ViewModel() {
    var status by mutableStateOf<CatalogStatus?>(null)
        private set
    var brands by mutableStateOf<List<Brand>>(emptyList())
        private set
    var selectedBrandId by mutableStateOf<String?>(null)
        private set
    var query by mutableStateOf("")
        private set
    /** GET /catalog/styles (null until loaded / on error → style row hidden). */
    var styles by mutableStateOf<List<StyleCount>?>(null)
        private set
    /** Style filter for the model list (null = all). Combined with brand + search. */
    var selectedStyle by mutableStateOf<String?>(null)
        private set
    var models by mutableStateOf<List<BikeModel>>(emptyList())
        private set
    var modelsLoading by mutableStateOf(false)
        private set
    var error by mutableStateOf<String?>(null)
        private set
    var refreshing by mutableStateOf(false)
        private set
    var message by mutableStateOf<String?>(null)

    // Selection / form
    var selectedModel by mutableStateOf<BikeModel?>(null)
        private set
    var manualMode by mutableStateOf(false)
    var manualBrand by mutableStateOf("")
    var manualModel by mutableStateOf("")
    var manualStyle by mutableStateOf(BikeStyles.OTHER)
    var year by mutableStateOf("")
    var color by mutableStateOf("")
    var nickname by mutableStateOf("")
    var saving by mutableStateOf(false)
        private set

    private var searchJob: Job? = null

    init {
        loadStatus()
        loadBrands()
        loadStyles()
        searchModels(immediate = true)
    }

    private fun loadStyles() {
        viewModelScope.launch {
            styles = (repo.styles() as? ApiResult.Ok)?.value
        }
    }

    /** Chips: styles with count > 0, plus the selected one; labels from [Labels] (API enum order kept). */
    val styleOptions: List<StyleOption>
        get() = styles.orEmpty()
            .filter { it.count > 0 || it.key == selectedStyle }
            .map { sc ->
                StyleOption(
                    key = sc.key,
                    label = Labels.styles.firstOrNull { it.key == sc.key }?.label ?: sc.label.ifBlank { sc.key },
                    count = sc.count,
                )
            }

    fun selectStyle(key: String?) {
        if (selectedStyle == key) return
        selectedStyle = key
        searchModels(immediate = true)
    }

    private fun loadStatus() {
        viewModelScope.launch {
            val r = repo.catalogStatus()
            if (r is ApiResult.Ok) status = r.value
        }
    }

    private fun loadBrands() {
        viewModelScope.launch {
            when (val r = repo.brands()) {
                is ApiResult.Ok -> brands = r.value
                is ApiResult.Err -> error = r.message
            }
        }
    }

    fun onQueryChange(q: String) {
        query = q
        searchModels(immediate = false)
    }

    fun selectBrand(id: String?) {
        selectedBrandId = if (selectedBrandId == id) null else id
        searchModels(immediate = true)
    }

    fun searchModels(immediate: Boolean) {
        searchJob?.cancel()
        searchJob = viewModelScope.launch {
            if (!immediate) delay(300)
            modelsLoading = true
            when (val r = repo.models(selectedBrandId, query, selectedStyle)) {
                is ApiResult.Ok -> {
                    models = r.value
                    error = null
                }
                is ApiResult.Err -> error = r.message
            }
            modelsLoading = false
        }
    }

    fun refreshCatalog() {
        if (refreshing) return
        refreshing = true
        viewModelScope.launch {
            when (val r = repo.refreshCatalog()) {
                is ApiResult.Ok -> {
                    status = r.value
                    message = "Đã cập nhật danh sách: ${r.value.brandCount} hãng · ${r.value.modelCount} model"
                    loadBrands()
                    loadStyles()
                    searchModels(immediate = true)
                }
                is ApiResult.Err -> message = r.message
            }
            refreshing = false
        }
    }

    fun selectModel(m: BikeModel?) {
        selectedModel = if (selectedModel?.id == m?.id) null else m
        if (selectedModel != null) manualMode = false
    }

    fun enterManual() {
        manualMode = true
        selectedModel = null
        if (manualBrand.isBlank()) {
            manualBrand = brands.firstOrNull { it.id == selectedBrandId }?.name ?: ""
        }
        if (manualModel.isBlank()) manualModel = query.trim()
    }

    val canSave: Boolean
        get() = !saving && (selectedModel != null || (manualMode && manualBrand.isNotBlank() && manualModel.isNotBlank()))

    fun save(onDone: () -> Unit) {
        if (!canSave) return
        val model = selectedModel
        val req = if (model != null) {
            CreateBikeRequest(
                brandName = model.brandName ?: brands.firstOrNull { it.id == model.brandId }?.name ?: "",
                modelName = model.name,
                modelId = model.id,
                year = year.toIntOrNull(),
                color = color.trim().ifBlank { null },
                nickname = nickname.trim().ifBlank { null },
            )
        } else {
            CreateBikeRequest(
                brandName = manualBrand.trim(),
                modelName = manualModel.trim(),
                modelId = null,
                year = year.toIntOrNull(),
                color = color.trim().ifBlank { null },
                nickname = nickname.trim().ifBlank { null },
                style = manualStyle,
            )
        }
        saving = true
        viewModelScope.launch {
            when (val r = repo.createBike(req)) {
                is ApiResult.Ok -> {
                    message = "Đã thêm ${r.value.displayName} vào garage"
                    resetForm()
                    onDone()
                }
                is ApiResult.Err -> message = r.message
            }
            saving = false
        }
    }

    private fun resetForm() {
        selectedModel = null
        manualMode = false
        manualBrand = ""
        manualModel = ""
        manualStyle = BikeStyles.OTHER
        year = ""
        color = ""
        nickname = ""
    }
}
