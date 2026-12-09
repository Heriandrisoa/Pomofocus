package dev.pomofocus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.pomofocus.data.THEME_COLORS

@Composable
fun PomofocusTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(primary = Color(0xFF222222), onPrimary = Color.White),
        content = content,
    )
}

fun themeColor(id: String?): Color = Color(THEME_COLORS[id] ?: THEME_COLORS.getValue("pomodoro"))

val Translucent = Color.White.copy(alpha = 0.2f)
val TextGray = Color(0xFF555555)

/** Header button like Pomofocus' "Report" / "Setting" buttons. */
@Composable
fun HeaderButton(icon: Int, label: String?, onClick: () -> Unit) {
    Row(
        Modifier
            .clip(RoundedCornerShape(4.dp))
            .background(Translucent)
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Icon(painterResource(icon), contentDescription = label, tint = Color.White, modifier = Modifier.size(18.dp))
        if (label != null) {
            Spacer(Modifier.width(4.dp))
            Text(label, color = Color.White, fontSize = 13.sp)
        }
    }
}

@Composable
fun TopBar(title: String, color: Color, onBack: () -> Unit) {
    Row(
        Modifier
            .fillMaxWidth()
            .padding(horizontal = 8.dp, vertical = 8.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Box(
            Modifier
                .clip(RoundedCornerShape(4.dp))
                .background(color)
                .clickable(onClick = onBack)
                .padding(8.dp),
        ) {
            Icon(painterResource(dev.pomofocus.R.drawable.ic_back), "Back", tint = Color.White, modifier = Modifier.size(20.dp))
        }
        Text(title, fontSize = 20.sp, fontWeight = FontWeight.Bold, color = TextGray)
    }
}

