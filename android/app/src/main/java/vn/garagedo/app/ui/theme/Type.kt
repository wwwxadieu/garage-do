package vn.garagedo.app.ui.theme

import androidx.compose.material3.Typography
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.googlefonts.Font
import androidx.compose.ui.text.googlefonts.GoogleFont
import androidx.compose.ui.unit.sp
import vn.garagedo.app.R

private val fontProvider = GoogleFont.Provider(
    providerAuthority = "com.google.android.gms.fonts",
    providerPackage = "com.google.android.gms",
    certificates = R.array.com_google_android_gms_fonts_certs,
)

private val barlowCondensedFont = GoogleFont("Barlow Condensed")
private val barlowFont = GoogleFont("Barlow")
private val jetBrainsMonoFont = GoogleFont("JetBrains Mono")

/** Headings (uppercase, bold). Falls back to the system font if Play Services fonts are unavailable. */
val HeadingFamily = FontFamily(
    Font(googleFont = barlowCondensedFont, fontProvider = fontProvider, weight = FontWeight.Bold),
    Font(googleFont = barlowCondensedFont, fontProvider = fontProvider, weight = FontWeight.SemiBold),
)

val BodyFamily = FontFamily(
    Font(googleFont = barlowFont, fontProvider = fontProvider, weight = FontWeight.Normal),
    Font(googleFont = barlowFont, fontProvider = fontProvider, weight = FontWeight.Medium),
    Font(googleFont = barlowFont, fontProvider = fontProvider, weight = FontWeight.SemiBold),
    Font(googleFont = barlowFont, fontProvider = fontProvider, weight = FontWeight.Bold),
)

val MonoFamily = FontFamily(
    Font(googleFont = jetBrainsMonoFont, fontProvider = fontProvider, weight = FontWeight.Normal),
    Font(googleFont = jetBrainsMonoFont, fontProvider = fontProvider, weight = FontWeight.Medium),
    Font(googleFont = jetBrainsMonoFont, fontProvider = fontProvider, weight = FontWeight.Bold),
)

private val heading = TextStyle(fontFamily = HeadingFamily, fontWeight = FontWeight.Bold, letterSpacing = 0.5.sp)
private val body = TextStyle(fontFamily = BodyFamily, fontWeight = FontWeight.Normal)

val GarageTypography = Typography(
    displaySmall = heading.copy(fontSize = 40.sp, lineHeight = 42.sp),
    headlineLarge = heading.copy(fontSize = 34.sp, lineHeight = 36.sp),
    headlineMedium = heading.copy(fontSize = 28.sp, lineHeight = 30.sp),
    headlineSmall = heading.copy(fontSize = 24.sp, lineHeight = 26.sp),
    titleLarge = heading.copy(fontSize = 22.sp, lineHeight = 26.sp),
    titleMedium = body.copy(fontSize = 17.sp, lineHeight = 22.sp, fontWeight = FontWeight.SemiBold),
    titleSmall = body.copy(fontSize = 15.sp, lineHeight = 20.sp, fontWeight = FontWeight.SemiBold),
    bodyLarge = body.copy(fontSize = 16.sp, lineHeight = 23.sp),
    bodyMedium = body.copy(fontSize = 14.sp, lineHeight = 20.sp),
    bodySmall = body.copy(fontSize = 12.sp, lineHeight = 16.sp),
    labelLarge = heading.copy(fontSize = 16.sp, lineHeight = 20.sp, letterSpacing = 1.sp),
    labelMedium = body.copy(fontSize = 13.sp, lineHeight = 16.sp, fontWeight = FontWeight.Medium),
    labelSmall = heading.copy(fontSize = 12.sp, lineHeight = 14.sp, letterSpacing = 1.2.sp, fontWeight = FontWeight.SemiBold),
)

object GarageText {
    val mono = TextStyle(fontFamily = MonoFamily, fontWeight = FontWeight.Medium, fontSize = 14.sp)
    val monoLarge = TextStyle(fontFamily = MonoFamily, fontWeight = FontWeight.Bold, fontSize = 24.sp)
    val section = TextStyle(
        fontFamily = HeadingFamily,
        fontWeight = FontWeight.Bold,
        fontSize = 14.sp,
        letterSpacing = 1.6.sp,
    )
}
