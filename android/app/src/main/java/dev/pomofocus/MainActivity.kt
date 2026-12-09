package dev.pomofocus

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.runtime.getValue
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.pomofocus.ui.PomofocusTheme
import dev.pomofocus.ui.ReportScreen
import dev.pomofocus.ui.ServerSetupScreen
import dev.pomofocus.ui.SettingsScreen
import dev.pomofocus.ui.TimerScreen

class MainActivity : ComponentActivity() {
    private val vm: AppViewModel by viewModels()
    private val askNotifications = registerForActivityResult(ActivityResultContracts.RequestPermission()) {}

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        if (Build.VERSION.SDK_INT >= 33 &&
            checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
        ) {
            askNotifications.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            val state by vm.state.collectAsStateWithLifecycle()
            PomofocusTheme {
                when {
                    !state.loaded -> ServerSetupScreen(state, vm)
                    state.screen == Screen.Settings -> {
                        BackHandler { vm.go(Screen.Timer) }
                        SettingsScreen(state, vm)
                    }
                    state.screen == Screen.Report -> {
                        BackHandler { vm.go(Screen.Timer) }
                        ReportScreen(state, vm)
                    }
                    else -> TimerScreen(state, vm)
                }
            }
        }
    }

    override fun onResume() {
        super.onResume()
        vm.onResume()
    }
}
