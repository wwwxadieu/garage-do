package vn.garagedo.app.ui.common

import vn.garagedo.app.data.NoteStatus
import vn.garagedo.app.data.PartStatus

data class Category(val key: String, val label: String)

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
