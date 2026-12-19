package vn.garagedo.app.ui

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.WindowInsetsSides
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.only
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Description
import androidx.compose.material.icons.outlined.Home
import androidx.compose.material.icons.outlined.Person
import androidx.compose.material.icons.outlined.Speed
import androidx.compose.material.icons.outlined.TwoWheeler
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.NavigationRail
import androidx.compose.material3.NavigationRailItem
import androidx.compose.material3.NavigationRailItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.windowsizeclass.WindowSizeClass
import androidx.compose.material3.windowsizeclass.WindowWidthSizeClass
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.compose.viewModel
import androidx.navigation.NavDestination.Companion.hierarchy
import androidx.navigation.NavGraph.Companion.findStartDestination
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.currentBackStackEntryAsState
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import vn.garagedo.app.ui.account.AccountScreen
import vn.garagedo.app.ui.adaptive.FoldInfo
import vn.garagedo.app.ui.adaptive.ListDetailLayout
import vn.garagedo.app.ui.auth.AuthScreen
import vn.garagedo.app.ui.catalog.CatalogScreen
import vn.garagedo.app.ui.common.EmptyBox
import vn.garagedo.app.ui.common.LocalActivityVmOwner
import vn.garagedo.app.ui.common.ShellScopeViewModel
import vn.garagedo.app.ui.common.appContainer
import vn.garagedo.app.ui.garage.GarageScreen
import vn.garagedo.app.ui.note.NoteDetailScreen
import vn.garagedo.app.ui.notes.AllNotesScreen
import vn.garagedo.app.ui.theme.GarageColors

object Routes {
    const val GARAGE = "garage"
    const val NOTES = "notes"
    const val CATALOG = "catalog"
    const val ACCOUNT = "account"
    const val NOTE = "note/{noteId}"
    const val ADD_BIKE = "addBike"
    fun note(id: String) = "note/$id"
}

private data class TopDest(val route: String, val label: String, val icon: ImageVector)

private val topDestinations = listOf(
    TopDest(Routes.GARAGE, "Garage", Icons.Outlined.Home),
    TopDest(Routes.NOTES, "Ghi chú", Icons.Outlined.Description),
    TopDest(Routes.CATALOG, "Model xe", Icons.Outlined.TwoWheeler),
    TopDest(Routes.ACCOUNT, "Tài khoản", Icons.Outlined.Person),
)

@Composable
fun AppRoot(windowSizeClass: WindowSizeClass, foldInfo: FoldInfo) {
    val container = appContainer()
    val session by container.session.session.collectAsStateWithLifecycle()
    val shellScope: ShellScopeViewModel = viewModel()
    val s = session

    Box(Modifier.fillMaxSize().background(GarageColors.Background)) {
        if (s == null) {
            // DataStore still loading: plain background.
        } else if (!s.isLoggedIn) {
            LaunchedEffect(Unit) { shellScope.reset() }
            AuthScreen()
        } else {
            val sessionKey = s.token.orEmpty()
            val owner = remember(sessionKey) { shellScope.ownerFor(sessionKey) }
            CompositionLocalProvider(LocalActivityVmOwner provides owner) {
                MainShell(windowSizeClass, foldInfo)
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun MainShell(windowSizeClass: WindowSizeClass, fold: FoldInfo) {
    val large = windowSizeClass.widthSizeClass != WindowWidthSizeClass.Compact
    val nav = rememberNavController()
    var selectedNoteId by rememberSaveable { mutableStateOf<String?>(null) }
    val backStack by nav.currentBackStackEntryAsState()
    val currentRoute = backStack?.destination?.route

    // Keep the open note when the layout flips (fold ⇄ unfold).
    LaunchedEffect(large) {
        val route = nav.currentBackStackEntry?.destination?.route
        val selected = selectedNoteId
        if (large && route == Routes.NOTE) {
            nav.popBackStack()
        } else if (!large && selected != null && (route == Routes.GARAGE || route == Routes.NOTES)) {
            nav.navigate(Routes.note(selected))
        }
    }

    val navigateTop: (String) -> Unit = { route ->
        nav.navigate(route) {
            popUpTo(nav.graph.findStartDestination().id) { saveState = true }
            launchSingleTop = true
            restoreState = true
        }
    }
    val openNote: (String) -> Unit = { id ->
        selectedNoteId = id
        if (!large) nav.navigate(Routes.note(id))
    }
    val closeNote: () -> Unit = {
        selectedNoteId = null
        if (!large && nav.currentBackStackEntry?.destination?.route == Routes.NOTE) nav.popBackStack()
    }

    val showBottomBar = !large && topDestinations.any { it.route == currentRoute }

    // One stable tree for both layouts so the NavHost keeps its identity across fold/unfold.
    Row(Modifier.fillMaxSize()) {
        if (large) {
            NavigationRail(
                containerColor = GarageColors.Surface,
                contentColor = GarageColors.OnSurface,
                header = {
                    Box(
                        Modifier
                            .padding(vertical = 12.dp)
                            .size(44.dp)
                            .background(GarageColors.Orange, RoundedCornerShape(12.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Outlined.Speed, contentDescription = "Garage Độ", tint = GarageColors.OnOrange)
                    }
                },
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    topDestinations.forEach { dest ->
                        val selected = backStack?.destination?.hierarchy?.any { it.route == dest.route } == true
                        NavigationRailItem(
                            selected = selected,
                            onClick = { navigateTop(dest.route) },
                            icon = { Icon(dest.icon, contentDescription = null) },
                            label = { Text(dest.label) },
                            colors = NavigationRailItemDefaults.colors(
                                selectedIconColor = GarageColors.OnOrange,
                                indicatorColor = GarageColors.Orange,
                                selectedTextColor = GarageColors.Orange,
                                unselectedIconColor = GarageColors.Muted,
                                unselectedTextColor = GarageColors.Muted,
                            ),
                        )
                    }
                }
            }
        }
        Scaffold(
            modifier = Modifier
                .weight(1f)
                .then(
                    if (large) Modifier.consumeWindowInsets(WindowInsets.systemBars.only(WindowInsetsSides.Start))
                    else Modifier,
                ),
            containerColor = GarageColors.Background,
            contentWindowInsets = WindowInsets(0, 0, 0, 0),
            bottomBar = {
                if (showBottomBar) {
                    NavigationBar(containerColor = GarageColors.Surface, contentColor = GarageColors.OnSurface) {
                        topDestinations.forEach { dest ->
                            val selected = backStack?.destination?.hierarchy?.any { it.route == dest.route } == true
                            NavigationBarItem(
                                selected = selected,
                                onClick = { navigateTop(dest.route) },
                                icon = { Icon(dest.icon, contentDescription = null) },
                                label = { Text(dest.label, style = MaterialTheme.typography.labelMedium) },
                                colors = NavigationBarItemDefaults.colors(
                                    selectedIconColor = GarageColors.OnOrange,
                                    indicatorColor = GarageColors.Orange,
                                    selectedTextColor = GarageColors.Orange,
                                    unselectedIconColor = GarageColors.Muted,
                                    unselectedTextColor = GarageColors.Muted,
                                ),
                            )
                        }
                    }
                }
            },
        ) { padding ->
            ShellNavHost(
                nav = nav,
                large = large,
                fold = fold,
                selectedNoteId = selectedNoteId,
                openNote = openNote,
                closeNote = closeNote,
                navigateTop = navigateTop,
                modifier = Modifier
                    .padding(padding)
                    .consumeWindowInsets(padding),
            )
        }
    }
}

@Composable
private fun ShellNavHost(
    nav: NavHostController,
    large: Boolean,
    fold: FoldInfo,
    selectedNoteId: String?,
    openNote: (String) -> Unit,
    closeNote: () -> Unit,
    navigateTop: (String) -> Unit,
    modifier: Modifier,
) {
    val detailPane: @Composable () -> Unit = {
        val id = selectedNoteId
        if (id == null) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                EmptyBox("Chọn một ghi chú bên trái để xem và chỉnh sửa.")
            }
        } else {
            androidx.compose.runtime.key(id) {
                NoteDetailScreen(
                    noteId = id,
                    largeScreen = true,
                    fold = fold,
                    onBack = null,
                    onNoteDeleted = closeNote,
                    onOpenNote = openNote,
                )
            }
        }
    }

    NavHost(
        navController = nav,
        startDestination = Routes.GARAGE,
        modifier = modifier,
    ) {
        composable(Routes.GARAGE) {
            val list: @Composable () -> Unit = {
                GarageScreen(
                    onOpenNote = openNote,
                    onAddBike = { nav.navigate(Routes.ADD_BIKE) },
                    onOpenAccount = { navigateTop(Routes.ACCOUNT) },
                    selectedNoteId = if (large) selectedNoteId else null,
                )
            }
            if (large) ListDetailLayout(fold = fold, list = list, detail = detailPane) else list()
        }
        composable(Routes.NOTES) {
            val list: @Composable () -> Unit = {
                AllNotesScreen(
                    onOpenNote = openNote,
                    selectedNoteId = if (large) selectedNoteId else null,
                )
            }
            if (large) ListDetailLayout(fold = fold, list = list, detail = detailPane) else list()
        }
        composable(Routes.CATALOG) {
            CatalogScreen(
                title = "Model xe",
                onBack = null,
                onAdded = { navigateTop(Routes.GARAGE) },
            )
        }
        composable(Routes.ACCOUNT) {
            AccountScreen(onBack = null)
        }
        composable(Routes.ADD_BIKE) {
            CatalogScreen(
                title = "Thêm xe",
                onBack = { nav.popBackStack() },
                onAdded = { nav.popBackStack() },
            )
        }
        composable(
            route = Routes.NOTE,
            arguments = listOf(navArgument("noteId") { type = NavType.StringType }),
        ) { entry ->
            val id = entry.arguments?.getString("noteId").orEmpty()
            BackHandler { closeNote() }
            NoteDetailScreen(
                noteId = id,
                largeScreen = large,
                fold = fold,
                onBack = closeNote,
                onNoteDeleted = closeNote,
                onOpenNote = openNote,
            )
        }
    }
}
