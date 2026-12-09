package dev.pomofocus.ui

import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableLongStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.drawBehind
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.pomofocus.AppViewModel
import dev.pomofocus.R
import dev.pomofocus.Screen
import dev.pomofocus.UiState
import dev.pomofocus.data.STAGES
import dev.pomofocus.data.STAGE_LABEL
import dev.pomofocus.data.Task
import kotlinx.coroutines.delay
import java.time.Instant
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import kotlin.math.ceil

fun mmss(ms: Long): String {
    val total = ceil(ms / 1000.0).toLong()
    return "%02d:%02d".format(total / 60, total % 60)
}

@Composable
fun TimerScreen(state: UiState, vm: AppViewModel) {
    val dark = state.settings.darkModeWhenRunning && state.timer.running
    val target = if (dark) Color(0xFF222222) else themeColor(state.settings.colorThemes[state.timer.stage])
    val bg by animateColorAsState(target, tween(500), label = "bg")

    // Tick while running.
    var now by remember { mutableLongStateOf(System.currentTimeMillis()) }
    LaunchedEffect(state.timer.running, state.timer.roundId) {
        while (state.timer.running) {
            now = System.currentTimeMillis()
            delay(250)
        }
        now = System.currentTimeMillis()
    }
    val remaining = state.remainingMs(now)

    var editing by remember { mutableStateOf<Task?>(null) }
    var adding by remember { mutableStateOf(false) }
    var roundDialog by remember { mutableStateOf(false) }

    Box(Modifier.fillMaxSize().background(bg)) {
        LazyColumn(
            Modifier.fillMaxSize().safeDrawingPadding(),
            horizontalAlignment = Alignment.CenterHorizontally,
            contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 16.dp, vertical = 8.dp),
        ) {
            item { Header(state, vm) }
            item {
                val progress = if (state.timer.durationMs > 0) 1f - remaining.toFloat() / state.timer.durationMs else 0f
                Box(Modifier.fillMaxWidth().height(1.dp).background(Color.Black.copy(alpha = 0.1f))) {
                    Box(Modifier.fillMaxWidth(progress.coerceIn(0f, 1f)).height(3.dp).offset(y = (-1).dp).background(Color.White))
                }
                Spacer(Modifier.height(24.dp))
            }
            item { TimerCard(state, remaining, bg, vm) }
            item {
                Column(Modifier.padding(vertical = 20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        "#${state.timer.round}",
                        color = Color.White.copy(alpha = 0.6f),
                        modifier = Modifier.clickable { roundDialog = true }.padding(4.dp),
                    )
                    val msg = if (state.timer.stage == "pomodoro") state.currentTask?.title ?: "Time to focus!" else "Time for a break!"
                    Text(msg, color = Color.White, fontSize = 18.sp)
                }
            }
            item { TasksHeader(state, vm) }
            items(state.tasks.filter { !it.hidden }, key = { it.id }) { task ->
                TaskRow(
                    task = task,
                    active = task.id == state.timer.currentTaskId,
                    project = state.projects.firstOrNull { it.id == task.projectId },
                    accent = bg,
                    onSelect = { vm.selectTask(task.id) },
                    onToggle = { vm.updateTask(task.id, "done" to !task.done) },
                    onEdit = { editing = task },
                )
            }
            item {
                val hidden = state.tasks.count { it.hidden }
                if (hidden > 0) {
                    TextButton(onClick = vm::unhideAll) { Text("$hidden hidden task(s) · show", color = Color.White.copy(alpha = 0.8f)) }
                }
                AddTaskButton { adding = true }
            }
            item { Footer(state) }
        }

        state.error?.let { err ->
            Text(
                err,
                color = Color.White,
                modifier = Modifier
                    .align(Alignment.BottomCenter)
                    .safeDrawingPadding()
                    .padding(16.dp)
                    .clip(RoundedCornerShape(6.dp))
                    .background(Color(0xFF222222))
                    .padding(horizontal = 16.dp, vertical = 12.dp),
            )
        }
    }

    if (adding) TaskDialog(null, state, onDismiss = { adding = false }, vm = vm)
    editing?.let { t -> TaskDialog(t, state, onDismiss = { editing = null }, vm = vm) }
    if (roundDialog) RoundDialog(state.timer.round, onDismiss = { roundDialog = false }, onSave = vm::setRound)
}

@Composable
private fun Header(state: UiState, vm: AppViewModel) {
    Row(
        Modifier.fillMaxWidth().padding(vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(R.drawable.ic_check), null, tint = Color.White, modifier = Modifier.size(22.dp))
        Spacer(Modifier.width(6.dp))
        Text("Pomofocus", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)
        if (!state.connected) {
            Spacer(Modifier.width(8.dp))
            Text("offline", color = Color.White.copy(alpha = 0.7f), fontSize = 12.sp)
        }
        Spacer(Modifier.weight(1f))
        HeaderButton(R.drawable.ic_report, "Report") { vm.go(Screen.Report) }
        Spacer(Modifier.width(8.dp))
        HeaderButton(R.drawable.ic_settings, "Setting") { vm.go(Screen.Settings) }
    }
}

@Composable
private fun TimerCard(state: UiState, remaining: Long, accent: Color, vm: AppViewModel) {
    var confirmSwitch by remember { mutableStateOf<String?>(null) }
    var confirmSkip by remember { mutableStateOf(false) }
    Column(
        Modifier
            .widthIn(max = 480.dp)
            .fillMaxWidth()
            .clip(RoundedCornerShape(6.dp))
            .background(Color.White.copy(alpha = 0.1f))
            .padding(vertical = 20.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
            STAGES.forEach { s ->
                val selected = s == state.timer.stage
                Text(
                    STAGE_LABEL.getValue(s),
                    color = Color.White,
                    fontSize = 14.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Normal,
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(if (selected) Color.Black.copy(alpha = 0.15f) else Color.Transparent)
                        .clickable {
                            if (!selected) {
                                if (state.timer.status == "idle") vm.setStage(s) else confirmSwitch = s
                            }
                        }
                        .padding(horizontal = 10.dp, vertical = 4.dp),
                )
            }
        }
        Text(mmss(remaining), color = Color.White, fontSize = 96.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 12.dp))
        Box(Modifier.fillMaxWidth().padding(top = 12.dp), contentAlignment = Alignment.Center) {
            val pressed = state.timer.running
            Box(
                Modifier
                    .offset(y = if (pressed) 6.dp else 0.dp)
                    .drawBehind {
                        if (!pressed) drawRoundRect(
                            Color(0xFFEBEBEB),
                            topLeft = Offset(0f, 6.dp.toPx()),
                            cornerRadius = androidx.compose.ui.geometry.CornerRadius(4.dp.toPx()),
                        )
                    }
                    .clip(RoundedCornerShape(4.dp))
                    .background(Color.White)
                    .clickable(onClick = vm::toggle)
                    .width(200.dp)
                    .height(55.dp),
                contentAlignment = Alignment.Center,
            ) {
                Text(if (pressed) "PAUSE" else "START", color = accent, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            }
            if (state.timer.status != "idle") {
                Icon(
                    painterResource(R.drawable.ic_skip),
                    "Finish the round",
                    tint = Color.White,
                    modifier = Modifier
                        .align(Alignment.CenterEnd)
                        .padding(end = 24.dp)
                        .size(30.dp)
                        .clickable { if (state.timer.stage == "pomodoro") confirmSkip = true else vm.skip() },
                )
            }
        }
    }
    confirmSwitch?.let { s ->
        ConfirmDialog("The timer is still running, are you sure you want to switch?", onDismiss = { confirmSwitch = null }) { vm.setStage(s) }
    }
    if (confirmSkip) {
        ConfirmDialog(
            "Are you sure you want to finish the round early? (The remaining time will not be counted in the report.)",
            onDismiss = { confirmSkip = false },
        ) { vm.skip() }
    }
}

@Composable
private fun TasksHeader(state: UiState, vm: AppViewModel) {
    var menu by remember { mutableStateOf(false) }
    var confirmClearAll by remember { mutableStateOf(false) }
    Row(
        Modifier
            .widthIn(max = 480.dp)
            .fillMaxWidth()
            .drawBehind {
                drawLine(Color.White.copy(alpha = 0.6f), Offset(0f, size.height), Offset(size.width, size.height), 2.dp.toPx())
            }
            .padding(bottom = 10.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("Tasks", color = Color.White, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
        Box {
            Box(
                Modifier.clip(RoundedCornerShape(4.dp)).background(Translucent).clickable { menu = true }.padding(6.dp),
            ) { Icon(painterResource(R.drawable.ic_more), "Task options", tint = Color.White, modifier = Modifier.size(20.dp)) }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(text = { Text("Clear finished tasks") }, onClick = { menu = false; vm.clearFinished() })
                DropdownMenuItem(text = { Text("Clear act pomodoros") }, onClick = { menu = false; vm.clearAct() })
                if (state.templates.isNotEmpty()) {
                    HorizontalDivider()
                    state.templates.forEach { t ->
                        DropdownMenuItem(text = { Text("Add template: ${t.name}") }, onClick = { menu = false; vm.applyTemplate(t.id) })
                    }
                }
                HorizontalDivider()
                DropdownMenuItem(text = { Text("Clear all tasks", color = Color(0xFFC0392B)) }, onClick = { menu = false; confirmClearAll = true })
            }
        }
    }
    Spacer(Modifier.height(12.dp))
    if (confirmClearAll) ConfirmDialog("Delete all tasks?", onDismiss = { confirmClearAll = false }) { vm.clearAll() }
}

@Composable
private fun TaskRow(
    task: Task,
    active: Boolean,
    project: dev.pomofocus.data.Project?,
    accent: Color,
    onSelect: () -> Unit,
    onToggle: () -> Unit,
    onEdit: () -> Unit,
) {
    Column(
        Modifier
            .widthIn(max = 480.dp)
            .fillMaxWidth()
            .padding(top = 8.dp)
            .clip(RoundedCornerShape(4.dp))
            .background(Color.White)
            .drawBehind { if (active) drawRect(Color(0xFF222222), size = size.copy(width = 6.dp.toPx())) }
            .clickable(onClick = onSelect)
            .padding(start = 18.dp, end = 12.dp, top = 16.dp, bottom = 16.dp),
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(
                painterResource(R.drawable.ic_check),
                if (task.done) "Mark as not done" else "Mark as done",
                tint = if (task.done) accent else Color(0xFFDFDFDF),
                modifier = Modifier.size(26.dp).clickable(onClick = onToggle),
            )
            Spacer(Modifier.width(10.dp))
            Text(
                task.title,
                color = if (task.done) Color(0xFF999999) else TextGray,
                fontWeight = FontWeight.Bold,
                textDecoration = if (task.done) TextDecoration.LineThrough else null,
                modifier = Modifier.weight(1f),
            )
            Text("${task.act}", color = Color(0xFFAAAAAA), fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Text(" / ${task.est}", color = Color(0xFFAAAAAA), fontWeight = FontWeight.Bold, fontSize = 14.sp)
            Spacer(Modifier.width(8.dp))
            Box(
                Modifier
                    .size(28.dp)
                    .border(BorderStroke(1.dp, Color(0xFFDFDFDF)), RoundedCornerShape(4.dp))
                    .clickable(onClick = onEdit),
                contentAlignment = Alignment.Center,
            ) { Icon(painterResource(R.drawable.ic_more), "Edit task", tint = Color(0xFFAAAAAA), modifier = Modifier.size(18.dp)) }
        }
        if (project != null || task.note.isNotBlank()) {
            Column(Modifier.padding(start = 36.dp, top = 8.dp)) {
                project?.let {
                    Text("# ${it.name}", color = runCatching { Color(android.graphics.Color.parseColor(it.color)) }.getOrDefault(TextGray), fontSize = 13.sp, fontWeight = FontWeight.Bold)
                }
                if (task.note.isNotBlank()) {
                    Text(
                        task.note,
                        color = TextGray,
                        fontSize = 14.sp,
                        modifier = Modifier
                            .padding(top = 6.dp)
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(Color(0xFFFCF8DE))
                            .padding(10.dp),
                    )
                }
            }
        }
    }
}

@Composable
private fun AddTaskButton(onClick: () -> Unit) {
    Box(
        Modifier
            .widthIn(max = 480.dp)
            .fillMaxWidth()
            .padding(top = 12.dp)
            .height(60.dp)
            .clip(RoundedCornerShape(8.dp))
            .background(Color.Black.copy(alpha = 0.1f))
            .border(BorderStroke(2.dp, Color.White.copy(alpha = 0.4f)), RoundedCornerShape(8.dp))
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        Row(verticalAlignment = Alignment.CenterVertically) {
            Icon(painterResource(R.drawable.ic_add), null, tint = Color.White.copy(alpha = 0.8f), modifier = Modifier.size(18.dp))
            Spacer(Modifier.width(6.dp))
            Text("Add Task", color = Color.White.copy(alpha = 0.8f), fontWeight = FontWeight.Bold)
        }
    }
}

/** Pomos and "Finish At" summary, with breaks in between as Pomofocus computes it. */
@Composable
private fun Footer(state: UiState) {
    val visible = state.tasks.filter { !it.hidden }
    if (visible.isEmpty()) return
    val left = visible.filter { !it.done }.sumOf { maxOf(0, it.est - it.act) }
    val s = state.settings
    var minutes = 0.0
    var since = state.timer.sinceLongBreak
    for (i in 0 until left) {
        minutes += s.pomodoroMinutes
        if (i < left - 1) {
            since++
            if (since >= s.longBreakInterval) { minutes += s.longBreakMinutes; since = 0 } else minutes += s.shortBreakMinutes
        }
    }
    val pattern = if (s.hourFormat == "24") "HH:mm" else "hh:mm"
    val finish = Instant.ofEpochMilli(System.currentTimeMillis() + (minutes * 60_000).toLong())
        .atZone(ZoneId.systemDefault()).format(DateTimeFormatter.ofPattern(pattern))
    Row(
        Modifier
            .widthIn(max = 480.dp)
            .fillMaxWidth()
            .padding(top = 28.dp, bottom = 24.dp)
            .background(Color.White.copy(alpha = 0.1f))
            .padding(vertical = 20.dp, horizontal = 12.dp),
        horizontalArrangement = Arrangement.SpaceEvenly,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text("Pomos: ${visible.sumOf { it.act }} / ${visible.sumOf { it.est }}", color = Color.White, fontWeight = FontWeight.Bold)
        if (left > 0) Text("Finish At: $finish (${"%.1f".format(minutes / 60)}h)", color = Color.White, fontWeight = FontWeight.Bold)
    }
}

@Composable
fun ConfirmDialog(text: String, onDismiss: () -> Unit, onConfirm: () -> Unit) {
    AlertDialog(
        onDismissRequest = onDismiss,
        text = { Text(text) },
        confirmButton = { TextButton(onClick = { onDismiss(); onConfirm() }) { Text("OK") } },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } },
    )
}

@Composable
private fun RoundDialog(round: Int, onDismiss: () -> Unit, onSave: (Int) -> Unit) {
    var value by remember { mutableStateOf(round.toString()) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Edit Pomodoro Count") },
        text = {
            OutlinedTextField(value, { value = it.filter(Char::isDigit) }, keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number), singleLine = true)
        },
        confirmButton = { TextButton(onClick = { onDismiss(); onSave(value.toIntOrNull()?.coerceAtLeast(1) ?: 1) }) { Text("Save") } },
        dismissButton = { TextButton(onClick = { onDismiss(); onSave(1) }) { Text("Reset to #1") } },
    )
}
