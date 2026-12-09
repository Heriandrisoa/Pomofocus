package dev.pomofocus.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.safeDrawingPadding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import dev.pomofocus.AppViewModel
import dev.pomofocus.R
import dev.pomofocus.UiState

/** First screen: where is the Pomofocus server? (shown until the first successful load) */
@Composable
fun ServerSetupScreen(state: UiState, vm: AppViewModel) {
    var url by remember { mutableStateOf(state.serverUrl.ifBlank { "http://192.168.1.10:47615" }) }
    Column(
        Modifier.fillMaxSize().background(themeColor("pomodoro")).safeDrawingPadding().padding(24.dp),
        verticalArrangement = Arrangement.Center,
        horizontalAlignment = Alignment.CenterHorizontally,
    ) {
        Icon(painterResource(R.drawable.ic_check), null, tint = Color.White, modifier = Modifier.size(56.dp))
        Spacer(Modifier.height(12.dp))
        Text("Pomofocus", color = Color.White, fontSize = 28.sp, fontWeight = FontWeight.Bold)
        Spacer(Modifier.height(8.dp))
        Text(
            "Address of your Pomofocus server (same Wi-Fi network). It is shown in the server's console when it starts.",
            color = Color.White.copy(alpha = 0.85f),
        )
        Spacer(Modifier.height(20.dp))
        OutlinedTextField(
            url, { url = it },
            singleLine = true,
            label = { Text("Server URL") },
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Uri, imeAction = ImeAction.Go),
            keyboardActions = KeyboardActions(onGo = { vm.connect(url) }),
            colors = OutlinedTextFieldDefaults.colors(
                focusedTextColor = Color.White, unfocusedTextColor = Color.White,
                focusedBorderColor = Color.White, unfocusedBorderColor = Color.White.copy(alpha = 0.6f),
                focusedLabelColor = Color.White, unfocusedLabelColor = Color.White.copy(alpha = 0.8f),
                cursorColor = Color.White,
            ),
            modifier = Modifier.fillMaxWidth(),
        )
        Spacer(Modifier.height(16.dp))
        Button(
            onClick = { vm.connect(url) },
            colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = themeColor("pomodoro")),
            modifier = Modifier.fillMaxWidth().height(52.dp),
        ) { Text("CONNECT", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
        state.error?.let {
            Spacer(Modifier.height(16.dp))
            Text("Cannot reach the server: $it", color = Color.White)
        }
    }
}
