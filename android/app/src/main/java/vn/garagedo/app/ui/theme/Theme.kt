package vn.garagedo.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Shapes
import androidx.compose.material3.darkColorScheme
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.ui.unit.dp

private val GarageColorScheme = darkColorScheme(
    primary = GarageColors.Orange,
    onPrimary = GarageColors.OnOrange,
    primaryContainer = GarageColors.Orange,
    onPrimaryContainer = GarageColors.OnOrange,
    secondary = GarageColors.Blue,
    onSecondary = GarageColors.Background,
    secondaryContainer = GarageColors.SurfaceVariant,
    onSecondaryContainer = GarageColors.OnSurface,
    tertiary = GarageColors.Blue,
    background = GarageColors.Background,
    onBackground = GarageColors.OnSurface,
    surface = GarageColors.Surface,
    onSurface = GarageColors.OnSurface,
    surfaceVariant = GarageColors.SurfaceVariant,
    onSurfaceVariant = GarageColors.Muted,
    surfaceTint = GarageColors.Surface,
    outline = GarageColors.Outline,
    outlineVariant = GarageColors.Outline,
    error = GarageColors.Error,
    onError = GarageColors.Background,
    inverseSurface = GarageColors.OnSurface,
    inverseOnSurface = GarageColors.Background,
    inversePrimary = GarageColors.Orange,
    surfaceContainerLowest = GarageColors.Background,
    surfaceContainerLow = GarageColors.Surface,
    surfaceContainer = GarageColors.Surface,
    surfaceContainerHigh = GarageColors.SurfaceVariant,
    surfaceContainerHighest = GarageColors.SurfaceVariant,
)

private val GarageShapes = Shapes(
    extraSmall = RoundedCornerShape(6.dp),
    small = RoundedCornerShape(8.dp),
    medium = RoundedCornerShape(12.dp),
    large = RoundedCornerShape(16.dp),
    extraLarge = RoundedCornerShape(24.dp),
)

@Composable
fun GarageTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = GarageColorScheme,
        typography = GarageTypography,
        shapes = GarageShapes,
        content = content,
    )
}
