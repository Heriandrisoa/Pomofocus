package dev.pomofocus.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import dev.pomofocus.AppViewModel
import dev.pomofocus.UiState
import dev.pomofocus.data.Task

/** Add or edit a task: title, act / est pomodoros, note and project. */
@Composable
fun TaskDialog(task: Task?, state: UiState, onDismiss: () -> Unit, vm: AppViewModel) {
    var title by remember { mutableStateOf(task?.title ?: "") }
    var est by remember { mutableIntStateOf(task?.est ?: 1) }
    var act by remember { mutableIntStateOf(task?.act ?: 0) }
    var note by remember { mutableStateOf(task?.note ?: "") }
    var projectId by remember { mutableStateOf(task?.projectId) }
    var projectMenu by remember { mutableStateOf(false) }
    var confirmDelete by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text(if (task == null) "Add Task" else "Edit Task") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                OutlinedTextField(
                    title, { title = it },
                    placeholder = { Text("What are you working on?") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(if (task == null) "Est Pomodoros" else "Act / Est Pomodoros", fontWeight = FontWeight.Bold)
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (task != null) {
                        NumberBox(act) { act = it }
                        Text("/")
                    }
                    NumberBox(est) { est = it }
                    OutlinedButton(onClick = { est = (est + 1).coerceAtMost(999) }) { Text("+") }
                    OutlinedButton(onClick = { est = (est - 1).coerceAtLeast(0) }) { Text("−") }
                }
                OutlinedTextField(note, { note = it }, placeholder = { Text("Some notes...") }, modifier = Modifier.fillMaxWidth(), minLines = 2)
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text("Project: ", fontWeight = FontWeight.Bold)
                    TextButton(onClick = { projectMenu = true }) {
                        Text(state.projects.firstOrNull { it.id == projectId }?.name ?: "No project")
                    }
                    DropdownMenu(projectMenu, onDismissRequest = { projectMenu = false }) {
                        DropdownMenuItem(text = { Text("No project") }, onClick = { projectId = null; projectMenu = false })
                        state.projects.filter { !it.archived || it.id == projectId }.forEach { p ->
                            DropdownMenuItem(text = { Text(p.name) }, onClick = { projectId = p.id; projectMenu = false })
                        }
                    }
                }
            }
        },
        confirmButton = {
            TextButton(enabled = title.isNotBlank(), onClick = {
                if (task == null) vm.addTask(title.trim(), est, note, projectId)
                else vm.updateTask(task.id, "title" to title.trim(), "est" to est, "act" to act, "note" to note, "projectId" to projectId)
                onDismiss()
            }) { Text("Save") }
        },
        dismissButton = {
            Row {
                if (task != null) TextButton(onClick = { confirmDelete = true }) { Text("Delete", color = Color(0xFFC0392B)) }
                TextButton(onClick = onDismiss) { Text("Cancel") }
            }
        },
    )
    if (confirmDelete && task != null) {
        ConfirmDialog("Delete \"${task.title}\"?", onDismiss = { confirmDelete = false }) {
            vm.deleteTask(task.id)
            onDismiss()
        }
    }
}

@Composable
private fun NumberBox(value: Int, onChange: (Int) -> Unit) {
    OutlinedTextField(
        value.toString(),
        { s -> onChange((s.filter(Char::isDigit).take(3).toIntOrNull() ?: 0)) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
        modifier = Modifier.width(72.dp),
    )
}
