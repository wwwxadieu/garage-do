package vn.garagedo.app.ui.common

import java.time.Duration
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale

object Fmt {
    /** 18450000 -> "18.450.000" */
    fun thousands(value: Long): String {
        val negative = value < 0
        val digits = kotlin.math.abs(value).toString()
        val sb = StringBuilder()
        digits.forEachIndexed { i, c ->
            if (i > 0 && (digits.length - i) % 3 == 0) sb.append('.')
            sb.append(c)
        }
        return if (negative) "-$sb" else sb.toString()
    }

    /** 18450000 -> "18.450.000đ" */
    fun money(value: Long): String = thousands(value) + "đ"

    /** Short form for tight places: 1.250.000 -> "1,25tr", 350000 -> "350k". */
    fun moneyShort(value: Long): String = when {
        value >= 1_000_000 -> {
            val tr = value / 1_000_000.0
            val s = if (tr >= 100) String.format(Locale.US, "%.0f", tr) else String.format(Locale.US, "%.2f", tr).trimEnd('0').trimEnd('.')
            s.replace('.', ',') + "tr"
        }
        value >= 1_000 -> "${value / 1000}k"
        else -> money(value)
    }

    private val timeFmt = DateTimeFormatter.ofPattern("HH:mm")
    private val dateFmt = DateTimeFormatter.ofPattern("dd/MM/yyyy")

    fun parseInstant(iso: String?): Instant? = iso?.let { runCatching { Instant.parse(it) }.getOrNull() }

    /** "vừa xong", "5 phút trước", "hôm nay 14:20", "hôm qua 09:10", "12/11/2026" */
    fun relative(iso: String?, now: Instant = Instant.now()): String {
        val t = parseInstant(iso) ?: return ""
        return relative(t, now)
    }

    fun relative(t: Instant, now: Instant = Instant.now()): String {
        val zone = ZoneId.systemDefault()
        val secs = Duration.between(t, now).seconds
        if (secs < 45) return "vừa xong"
        if (secs < 3600) return "${(secs / 60).coerceAtLeast(1)} phút trước"
        val day = t.atZone(zone).toLocalDate()
        val today = now.atZone(zone).toLocalDate()
        return when (day) {
            today -> "hôm nay " + timeFmt.format(t.atZone(zone))
            today.minusDays(1) -> "hôm qua " + timeFmt.format(t.atZone(zone))
            else -> dateFmt.format(t.atZone(zone))
        }
    }

    fun clock(t: Instant): String = timeFmt.format(t.atZone(ZoneId.systemDefault()))
}
