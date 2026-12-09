package dev.pomofocus.ui

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.pomofocus.AppViewModel
import dev.pomofocus.Screen
import dev.pomofocus.UiState
import java.time.LocalDate
import java.time.format.TextStyle
import java.util.Locale

private val NoProject = Color(0xFFC8C8C8)

private fun hhmm(seconds: Long): String {
    val m = Math.round(seconds / 60.0)
    return "%02d:%02d".format(m / 60, m % 60)
}

private fun parse(hex: String?) = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrNull()

@Composable
fun ReportScreen(state: UiState, vm: AppViewModel) {
    val accent = themeColor(state.settings.colorThemes[state.timer.stage])
    LaunchedEffect(state.reportVersion) { vm.loadReport() }
    val colorOf = { pid: String -> parse(state.projects.firstOrNull { it.id.toString() == pid }?.color) ?: NoProject }

    Column(Modifier.fillMaxSize().background(Color.White).safeDrawingPadding()) {
        TopBar("Report", accent) { vm.go(Screen.Timer) }
        Column(Modifier.verticalScroll(rememberScrollState()).padding(horizontal = 20.dp)) {
            Text("Activity Summary", color = TextGray, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(vertical = 12.dp))
            val sm = state.summary
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(
                    (sm?.let { "%.1f".format(it.focusSeconds / 3600.0) } ?: "--") to "hours focused",
                    (sm?.daysAccessed?.toString() ?: "--") to "days accessed",
                    (sm?.dayStreak?.toString() ?: "--") to "day streak",
                ).forEach { (value, label) ->
                    Column(
                        Modifier.weight(1f).clip(RoundedCornerShape(8.dp)).background(accent.copy(alpha = 0.1f)).padding(12.dp),
                        horizontalAlignment = Alignment.End,
                    ) {
                        Text(value, color = accent, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                        Text(label, color = Color(0xFFAAAAAA), fontSize = 12.sp)
                    }
                }
            }

            Text("Focus Hours · this week", color = TextGray, fontSize = 18.sp, fontWeight = FontWeight.Bold, modifier = Modifier.padding(top = 24.dp, bottom = 12.dp))
            val week = state.week
            val today = LocalDate.now()
            val start = if (state.settings.weekStart == "sunday") today.minusDays((today.dayOfWeek.value % 7).toLong())
            else today.minusDays((today.dayOfWeek.value - 1).toLong())
            val days = (0..6).map { start.plusDays(it.toLong()) }
            val maxH = maxOf(1.0, days.maxOf { (week?.buckets?.get(it.toString())?.seconds ?: 0) / 3600.0 })
            val top = Math.ceil(maxH)
            Canvas(Modifier.fillMaxWidth().height(180.dp)) {
                val bw = size.width / 7
                for (i in 0..top.toInt()) {
                    val y = size.height * (1 - i / top).toFloat()
                    drawLine(Color(0xFFEEEEEE), Offset(0f, y), Offset(size.width, y), 1f)
                }
                days.forEachIndexed { i, d ->
                    var acc = 0.0
                    week?.buckets?.get(d.toString())?.byProject?.forEach { (pid, sec) ->
                        val h0 = acc
                        acc += sec / 3600.0
                        val yTop = size.height * (1 - acc / top).toFloat()
                        val yBottom = size.height * (1 - h0 / top).toFloat()
                        drawRoundRect(
                            colorOf(pid),
                            topLeft = Offset(i * bw + bw * 0.2f, yTop),
                            size = Size(bw * 0.6f, yBottom - yTop),
                            cornerRadius = CornerRadius(3f),
                        )
                    }
                }
            }
            Row(Modifier.fillMaxWidth().padding(top = 4.dp)) {
                days.forEach { d ->
                    Text(
                        "${d.dayOfWeek.getDisplayName(TextStyle.SHORT, Locale.ENGLISH)}\n${d.dayOfMonth}",
                        color = Color(0xFFAAAAAA), fontSize = 11.sp, textAlign = TextAlign.Center, modifier = Modifier.weight(1f),
                    )
                }
            }

            Row(Modifier.fillMaxWidth().padding(top = 20.dp, bottom = 6.dp)) {
                Text("PROJECT", color = Color(0xFFAAAAAA), fontSize = 12.sp, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                Text("TIME(HH:MM)", color = Color(0xFFAAAAAA), fontSize = 12.sp, fontWeight = FontWeight.Bold)
            }
            HorizontalDivider(color = Color(0xFFEEEEEE))
            if (week != null && week.projects.isEmpty()) {
                Text("No focus time this week.", color = Color(0xFFAAAAAA), modifier = Modifier.padding(vertical = 16.dp))
            }
            week?.projects?.forEach { p ->
                Row(Modifier.fillMaxWidth().padding(vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(Modifier.size(10.dp).clip(CircleShape).background(colorOf((p.projectId ?: 0).toString())))
                    Spacer(Modifier.width(8.dp))
                    Text(p.name.ifBlank { "No project" }, color = TextGray, modifier = Modifier.weight(1f))
                    Text(hhmm(p.seconds), color = TextGray)
                }
            }
            if (week != null && week.projects.isNotEmpty()) {
                Row(Modifier.fillMaxWidth().padding(vertical = 8.dp)) {
                    Text("Total", color = TextGray, fontWeight = FontWeight.Bold, modifier = Modifier.weight(1f))
                    Text(hhmm(week.totalSeconds), color = TextGray, fontWeight = FontWeight.Bold)
                }
            }
            Text(
                "Detailed records, editing, monthly/yearly charts and CSV export are in the web client.",
                color = Color(0xFFAAAAAA), fontSize = 12.sp, modifier = Modifier.padding(vertical = 24.dp),
            )
        }
    }
}
