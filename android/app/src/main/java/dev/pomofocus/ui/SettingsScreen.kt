package dev.pomofocus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Switch
import androidx.compose.material3.SwitchDefaults
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.pomofocus.AppViewModel
import dev.pomofocus.Screen
import dev.pomofocus.UiState
import dev.pomofocus.data.STAGES
import dev.pomofocus.data.STAGE_LABEL
import dev.pomofocus.data.THEME_COLORS
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

@Composable
private fun Section(title: String, content: @Composable () -> Unit) {
    Column(Modifier.padding(vertical = 8.dp)) {
        Text(title.uppercase(), color = Color(0xFFAAAAAA), fontWeight = FontWeight.Bold, letterSpacing = 1.sp, modifier = Modifier.padding(vertical = 8.dp))
        content()
        HorizontalDivider(Modifier.padding(top = 8.dp), color = Color(0xFFEEEEEE))
    }
}

@Composable
private fun SettingRow(label: String, hint: String? = null, control: @Composable () -> Unit) {
    Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
        Column(Modifier.weight(1f)) {
            Text(label, color = TextGray, fontWeight = FontWeight.Bold)
            if (hint != null) Text(hint, color = Color(0xFFAAAAAA), fontSize = 12.sp)
        }
        control()
    }
}

@Composable
private fun ToggleRow(label: String, checked: Boolean, hint: String? = null, onChange: (Boolean) -> Unit) {
    SettingRow(label, hint) {
        Switch(checked, onChange, colors = SwitchDefaults.colors(checkedTrackColor = Color(0xFF84C733), checkedThumbColor = Color.White))
    }
}

/** Number field that saves when the value is valid. */
@Composable
private fun NumberSetting(value: Double, min: Double, modifier: Modifier = Modifier.width(90.dp), onCommit: (Double) -> Unit) {
    val shown = if (value % 1.0 == 0.0) value.toLong().toString() else value.toString()
    var text by remember(shown) { mutableStateOf(shown) }
    OutlinedTextField(
        text,
        { s ->
            text = s
            s.replace(',', '.').toDoubleOrNull()?.takeIf { it >= min }?.let { if (it != value) onCommit(it) }
        },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        modifier = modifier,
    )
}

@Composable
private fun <T> Choice(options: List<Pair<T, String>>, selected: T, onSelect: (T) -> Unit) {
    Row(Modifier.clip(RoundedCornerShape(6.dp)).border(1.dp, Color(0xFFDFDFDF), RoundedCornerShape(6.dp))) {
        options.forEach { (v, label) ->
            Text(
                label,
                color = if (v == selected) Color.White else Color(0xFF888888),
                fontSize = 13.sp,
                modifier = Modifier
                    .background(if (v == selected) Color(0xFF222222) else Color.Transparent)
                    .clickable { onSelect(v) }
                    .padding(horizontal = 10.dp, vertical = 8.dp),
            )
        }
    }
}

@Composable
fun SettingsScreen(state: UiState, vm: AppViewModel) {
    val s = state.settings
    var picker by remember { mutableStateOf<String?>(null) }
    var token by remember { mutableStateOf("") }
    var webhook by remember(s.webhookUrl) { mutableStateOf(s.webhookUrl) }

    Column(Modifier.fillMaxSize().background(Color.White).safeDrawingPadding()) {
        TopBar("Setting", themeColor(s.colorThemes[state.timer.stage])) { vm.go(Screen.Timer) }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Section("Timer") {
                Text("Time (minutes)", color = TextGray, fontWeight = FontWeight.Bold)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(vertical = 8.dp)) {
                    listOf(
                        Triple("Pomodoro", "pomodoroMinutes", s.pomodoroMinutes),
                        Triple("Short Break", "shortBreakMinutes", s.shortBreakMinutes),
                        Triple("Long Break", "longBreakMinutes", s.longBreakMinutes),
                    ).forEach { (label, key, v) ->
                        Column(Modifier.weight(1f)) {
                            Text(label, color = Color(0xFFAAAAAA), fontSize = 12.sp, fontWeight = FontWeight.Bold)
                            NumberSetting(v, if (key == "pomodoroMinutes") 0.1 else 0.0, Modifier.fillMaxWidth()) { vm.updateSettings(key to it) }
                        }
                    }
                }
                ToggleRow("Auto Start Breaks", s.autoStartBreaks) { vm.updateSettings("autoStartBreaks" to it) }
                ToggleRow("Auto Start Pomodoros", s.autoStartPomodoros) { vm.updateSettings("autoStartPomodoros" to it) }
                SettingRow("Long Break interval") {
                    NumberSetting(s.longBreakInterval.toDouble(), 1.0) { vm.updateSettings("longBreakInterval" to it.toInt()) }
                }
            }

            Section("Task") {
                ToggleRow("Auto Check Tasks", s.autoCheckTasks, "Check a task when its act pomodoros reach the estimate") { vm.updateSettings("autoCheckTasks" to it) }
                ToggleRow("Auto Switch Tasks", s.autoSwitchTasks, "Select the next task when the current one is done") { vm.updateSettings("autoSwitchTasks" to it) }
                ToggleRow("Check to Bottom", s.checkToBottom, "Move checked tasks to the bottom") { vm.updateSettings("checkToBottom" to it) }
            }

            Section("Sound") {
                Text(
                    "On the phone the alarm uses the \"End of round\" notification channel: change its sound and vibration in Android's notification settings. The options below drive the web client.",
                    color = Color(0xFFAAAAAA), fontSize = 12.sp,
                )
                SettingRow("Alarm Sound") {
                    Choice(listOf("bell", "bird", "digital", "kitchen", "wood").map { it to it.replaceFirstChar(Char::uppercase) }, s.alarmSound) {
                        vm.updateSettings("alarmSound" to it)
                    }
                }
                SliderRow("Alarm volume", s.alarmVolume) { vm.updateSettings("alarmVolume" to it) }
                SettingRow("Repeat") { NumberSetting(s.alarmRepeat.toDouble(), 1.0) { vm.updateSettings("alarmRepeat" to it.toInt()) } }
                SettingRow("Focus Sound") {
                    Choice(
                        listOf("none" to "None", "ticking-fast" to "Fast", "ticking-slow" to "Slow", "white" to "White", "brown" to "Brown"),
                        s.focusSound,
                    ) { vm.updateSettings("focusSound" to it) }
                }
            }

            Section("Theme") {
                SettingRow("Color Themes") {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        STAGES.forEach { stage ->
                            Box(Modifier.size(32.dp).clip(RoundedCornerShape(8.dp)).background(themeColor(s.colorThemes[stage])).clickable { picker = stage })
                        }
                    }
                }
                picker?.let { stage ->
                    Column(Modifier.fillMaxWidth().clip(RoundedCornerShape(8.dp)).background(Color(0xFFF7F7F7)).padding(12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Text("Pick a color for ${STAGE_LABEL[stage]}", fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                            TextButton(onClick = { picker = null }) { Text("Close") }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            THEME_COLORS.keys.forEach { id ->
                                Box(
                                    Modifier
                                        .size(34.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(themeColor(id))
                                        .then(if (s.colorThemes[stage] == id) Modifier.border(3.dp, TextGray, RoundedCornerShape(8.dp)) else Modifier)
                                        .clickable {
                                            val themes = s.colorThemes + (stage to id)
                                            vm.updateSettings(buildJsonObject { put("colorThemes", buildJsonObject { themes.forEach { (k, v) -> put(k, JsonPrimitive(v)) } }) })
                                            picker = null
                                        },
                                )
                            }
                        }
                    }
                }
                SettingRow("Hour Format") { Choice(listOf("12" to "12-hour", "24" to "24-hour"), s.hourFormat) { vm.updateSettings("hourFormat" to it) } }
                ToggleRow("Dark Mode when running", s.darkModeWhenRunning) { vm.updateSettings("darkModeWhenRunning" to it) }
            }

            Section("Notification") {
                SettingRow("Reminder", "Web client only · 0 to turn off") {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        Choice(listOf("last" to "Last", "every" to "Every"), s.reminderType) { vm.updateSettings("reminderType" to it) }
                        NumberSetting(s.reminderMinutes.toDouble(), 0.0, Modifier.width(70.dp)) { vm.updateSettings("reminderMinutes" to it.toInt()) }
                    }
                }
                SettingRow("Start of the week") {
                    Choice(listOf("monday" to "Monday", "sunday" to "Sunday"), s.weekStart) { vm.updateSettings("weekStart" to it) }
                }
            }

            Section("Integration") {
                SettingRow("Todoist", if (s.todoistConnected) "Connected" else "Personal API token (import tasks from the web client)") {
                    if (s.todoistConnected) OutlinedButton(onClick = { vm.updateSettings("todoistToken" to "") }) { Text("Disconnect") }
                }
                if (!s.todoistConnected) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        OutlinedTextField(token, { token = it }, placeholder = { Text("API token") }, singleLine = true, modifier = Modifier.weight(1f))
                        OutlinedButton(enabled = token.isNotBlank(), onClick = { vm.updateSettings("todoistToken" to token.trim()); token = "" }) { Text("Connect") }
                    }
                }
                Spacer(Modifier.height(8.dp))
                Text("Webhook", color = TextGray, fontWeight = FontWeight.Bold)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(webhook, { webhook = it }, placeholder = { Text("Paste webhook endpoint here") }, singleLine = true, modifier = Modifier.weight(1f))
                    OutlinedButton(enabled = webhook != s.webhookUrl, onClick = { vm.updateSettings("webhookUrl" to webhook.trim()) }) { Text("Save") }
                }
            }

            Section("Server") {
                SettingRow(state.serverUrl, if (state.connected) "Connected" else "Not connected") {
                    OutlinedButton(onClick = vm::disconnect) { Text("Change") }
                }
            }
            Spacer(Modifier.height(32.dp))
        }
    }
}

@Composable
private fun SliderRow(label: String, value: Double, onCommit: (Double) -> Unit) {
    var v by remember { mutableFloatStateOf(value.toFloat()) }
    LaunchedEffect(value) { v = value.toFloat() }
    SettingRow(label) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Slider(v, { v = it }, valueRange = 0f..100f, onValueChangeFinished = { onCommit(v.toDouble().let { Math.round(it).toDouble() }) }, modifier = Modifier.width(150.dp))
            Text("${v.toInt()}", color = Color(0xFFAAAAAA), fontSize = 12.sp, modifier = Modifier.width(28.dp))
        }
    }
}
