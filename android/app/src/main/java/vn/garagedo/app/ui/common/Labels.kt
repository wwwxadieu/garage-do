package vn.garagedo.app.ui.common

import vn.garagedo.app.data.BikeStyles
import vn.garagedo.app.data.NoteStatus
import vn.garagedo.app.data.PartStatus

data class Category(val key: String, val label: String)

/** A bike style option; [count] is shown in filter chips when non-null. */
data class StyleOption(val key: String, val label: String, val count: Int? = null)

object Labels {
    val categories: List<Category> = listOf(
        Category("exhaust", "Pô & hút gió"),
        Category("suspension", "Phuộc & khung"),
        Category("brakes", "Phanh"),
        Category("wheels", "Lốp & mâm"),
        Category("controls", "Điều khiển"),
        Category("electrical", "Đèn & điện"),
        Category("body", "Ngoại hình"),
        Category("engine", "Động cơ"),
        Category("other", "Khác"),
    )

    /** Bike styles in API enum order (API.md v1.1), Vietnamese labels. */
    val styles: List<StyleOption> = listOf(
        StyleOption("sport", "Sport"),
        StyleOption("naked", "Naked"),
        StyleOption("scooter", "Tay ga"),
        StyleOption("underbone", "Xe số / Côn tay"),
        StyleOption("adventure", "Adventure"),
        StyleOption("touring", "Touring"),
        StyleOption("cruiser", "Cruiser"),
        StyleOption("classic", "Classic / Cafe racer"),
        StyleOption("offroad", "Cào cào / Offroad"),
        StyleOption(BikeStyles.OTHER, "Khác"),
    )

    fun style(key: String?): String {
        val k = BikeStyles.normalize(key)
        return styles.firstOrNull { it.key == k }?.label ?: "Khác"
    }

    fun category(key: String?): String = categories.firstOrNull { it.key == key }?.label ?: "Khác"

    fun partStatus(status: String): String = when (status) {
        PartStatus.INSTALLED -> "Đã lắp"
        PartStatus.BOUGHT -> "Đã mua"
        else -> "Dự định"
    }

    fun noteStatus(status: String): String = when (status) {
        NoteStatus.DONE -> "Hoàn thành"
        NoteStatus.IN_PROGRESS -> "Đang lắp"
        else -> "Lên kế hoạch"
    }
}
