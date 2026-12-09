package dev.pomofocus

import android.app.AlarmManager
import android.app.Application
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import androidx.core.app.NotificationCompat
import androidx.core.app.NotificationManagerCompat
import dev.pomofocus.data.ApiClient
import dev.pomofocus.data.STAGE_LABEL
import dev.pomofocus.data.TimerState
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withTimeoutOrNull

const val CHANNEL_ALARM = "alarm"
const val CHANNEL_TIMER = "timer"
private const val NOTIF_TIMER = 1
private const val NOTIF_ALARM = 2

class PomofocusApp : Application() {
    override fun onCreate() {
        super.onCreate()
        val nm = getSystemService(NotificationManager::class.java)
        val alarm = NotificationChannel(CHANNEL_ALARM, "End of round", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Rings when a pomodoro or a break ends"
            setSound(
                RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM),
                AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build(),
            )
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 400, 200, 400, 200, 400)
        }
        val timer = NotificationChannel(CHANNEL_TIMER, "Running timer", NotificationManager.IMPORTANCE_LOW).apply {
            description = "Countdown while a round is running"
            setShowBadge(false)
        }
        nm.createNotificationChannels(listOf(alarm, timer))
    }
}

/**
 * Keeps the system in step with the server's timer: an exact alarm at the end of
 * the running round (so it rings even if the app is closed) and an ongoing countdown
 * notification.
 */
object TimerAlarm {
    private fun pending(context: Context, roundId: String?, stage: String?, serverUrl: String?): PendingIntent {
        val intent = Intent(context, TimerAlarmReceiver::class.java)
            .putExtra("roundId", roundId)
            .putExtra("stage", stage)
            .putExtra("serverUrl", serverUrl)
        return PendingIntent.getBroadcast(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
    }

    private fun openApp(context: Context) = PendingIntent.getActivity(
        context, 0,
        Intent(context, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )

    fun sync(context: Context, timer: TimerState, clockOffset: Long, taskTitle: String?, serverUrl: String) {
        val am = context.getSystemService(AlarmManager::class.java)
        val nm = NotificationManagerCompat.from(context)
        val endsAt = timer.endsAt
        if (!timer.running || endsAt == null) {
            am.cancel(pending(context, null, null, null))
            nm.cancel(NOTIF_TIMER)
            return
        }
        val localEnd = endsAt - clockOffset
        val pi = pending(context, timer.roundId, timer.stage, serverUrl)
        val canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms()
        if (canExact) {
            am.setAlarmClock(AlarmManager.AlarmClockInfo(localEnd, openApp(context)), pi)
        } else {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, localEnd, pi)
        }

        if (!nm.areNotificationsEnabled()) return
        val label = if (timer.stage == "pomodoro") taskTitle ?: "Time to focus!" else "Time for a break!"
        val n = NotificationCompat.Builder(context, CHANNEL_TIMER)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle("${STAGE_LABEL[timer.stage]} · #${timer.round}")
            .setContentText(label)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setWhen(localEnd)
            .setShowWhen(true)
            .setUsesChronometer(true)
            .setChronometerCountDown(true)
            .setContentIntent(openApp(context))
            .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
            .build()
        try {
            nm.notify(NOTIF_TIMER, n)
        } catch (_: SecurityException) {
            // Notification permission revoked meanwhile.
        }
    }

    fun ring(context: Context, finishedStage: String) {
        val nm = NotificationManagerCompat.from(context)
        nm.cancel(NOTIF_TIMER)
        if (!nm.areNotificationsEnabled()) return
        val (title, text) = if (finishedStage == "pomodoro") "Pomodoro finished" to "Time for a break!" else "Break is over" to "Time to focus!"
        val n = NotificationCompat.Builder(context, CHANNEL_ALARM)
            .setSmallIcon(R.drawable.ic_notification)
            .setContentTitle(title)
            .setContentText(text)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setAutoCancel(true)
            .setContentIntent(openApp(context))
            .build()
        try {
            nm.notify(NOTIF_ALARM, n)
        } catch (_: SecurityException) {
        }
    }
}

/** Fires at the scheduled end of a round. Checks with the server that the round really ended there. */
class TimerAlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val roundId = intent.getStringExtra("roundId")
        val stage = intent.getStringExtra("stage") ?: "pomodoro"
        val url = intent.getStringExtra("serverUrl")
        val result = goAsync()
        CoroutineScope(Dispatchers.IO).launch {
            try {
                // If the round was paused or skipped elsewhere, stay quiet. If the server is unreachable, ring anyway.
                val ring = if (url.isNullOrBlank() || roundId == null) true else withTimeoutOrNull(5_000) {
                    runCatching { ApiClient(url).timer() }.getOrNull()
                }?.let { t -> t.lastFinish?.roundId == roundId || (t.roundId == roundId && t.running) } ?: true
                if (ring) TimerAlarm.ring(context, stage)
            } finally {
                result.finish()
            }
        }
    }
}
