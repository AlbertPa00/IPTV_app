package com.iptv.feature.tvlink.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.List
import androidx.compose.material.icons.automirrored.filled.SendToMobile
import androidx.compose.material.icons.automirrored.filled.VolumeDown
import androidx.compose.material.icons.automirrored.filled.VolumeUp
import androidx.compose.material.icons.filled.Cloud
import androidx.compose.material.icons.filled.Download
import androidx.compose.material.icons.filled.Forward10
import androidx.compose.material.icons.filled.History
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.KeyboardArrowUp
import androidx.compose.material.icons.filled.LinkOff
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.Timer
import androidx.compose.material3.Card
import androidx.compose.material3.FilledTonalButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.iptv.core.designsystem.components.IptvAsyncImage
import com.iptv.core.designsystem.tv.tvFocusAffordance
import com.iptv.feature.tvlink.R

/** Subvista del mando cuando hay conexión: portada, catálogo o fuentes. */
internal enum class LinkPanel { NONE, CATALOG, SOURCES }

@Composable
internal fun RemotePanel(
    viewModel: TvLinkViewModel,
    deviceName: String,
    hasLocalContent: Boolean,
    onDisconnect: () -> Unit,
    onSleepTimer: () -> Unit,
    onOpenPanel: (LinkPanel) -> Unit,
) {
    val remote = viewModel.remote.collectAsStateWithLifecycle().value ?: return
    val now by remote.nowPlaying.collectAsStateWithLifecycle()
    val info by remote.info.collectAsStateWithLifecycle()
    val position by remote.positionMs.collectAsStateWithLifecycle()
    val duration by remote.durationMs.collectAsStateWithLifecycle()
    val playing by remote.isPlaying.collectAsStateWithLifecycle()

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp)) {
            Text(
                stringResource(R.string.tvlink_connected_to, deviceName),
                style = MaterialTheme.typography.labelMedium,
                color = MaterialTheme.colorScheme.primary,
            )
            Spacer(Modifier.height(8.dp))
            Row(verticalAlignment = Alignment.CenterVertically) {
                IptvAsyncImage(
                    model = now?.logoUrl,
                    contentDescription = null,
                    modifier = Modifier
                        .size(56.dp)
                        .background(
                            MaterialTheme.colorScheme.surfaceVariant,
                            RoundedCornerShape(8.dp),
                        ),
                )
                Spacer(Modifier.size(12.dp))
                Column(Modifier.weight(1f)) {
                    Text(
                        now?.name ?: stringResource(R.string.tvlink_nothing_playing),
                        style = MaterialTheme.typography.titleMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        when {
                            now == null -> ""
                            now!!.isLive -> stringResource(R.string.tvlink_live)
                            else -> formatPosition(position)
                        },
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
            info.error?.let {
                Spacer(Modifier.height(6.dp))
                Text(
                    it.name,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.error,
                )
            }

            // Línea temporal arrastrable: sólo bajo demanda (el directo no
            // tiene duración). Al soltar va un seek absoluto al host.
            if (now != null && !now!!.isLive && duration > 0) {
                var dragPos by remember { mutableStateOf<Float?>(null) }
                val shownPos = (dragPos ?: position.toFloat())
                    .coerceIn(0f, duration.toFloat())
                Spacer(Modifier.height(8.dp))
                Slider(
                    value = shownPos,
                    onValueChange = { dragPos = it },
                    onValueChangeFinished = {
                        dragPos?.let { remote.seekTo(it.toLong()) }
                        dragPos = null
                    },
                    valueRange = 0f..duration.toFloat(),
                    modifier = Modifier.fillMaxWidth().tvFocusAffordance(),
                )
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Text(
                        formatPosition(shownPos.toLong()),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                    Text(
                        formatPosition(duration),
                        style = MaterialTheme.typography.labelSmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            Spacer(Modifier.height(12.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                RemoteButton(Icons.Filled.KeyboardArrowDown, "CH−") { remote.zap(-1) }
                RemoteButton(Icons.Filled.Replay10, "−10 s") { remote.seekBy(-10_000) }
                IconButton(
                    onClick = { if (playing) remote.pause() else remote.resume() },
                    modifier = Modifier.tvFocusAffordance(shape = CircleShape),
                ) {
                    Icon(
                        if (playing) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                        contentDescription = null,
                        modifier = Modifier.size(40.dp),
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
                RemoteButton(Icons.Filled.Forward10, "+10 s") {
                    remote.seekBy(10_000)
                }
                RemoteButton(Icons.Filled.KeyboardArrowUp, "CH+") { remote.zap(+1) }
            }

            Spacer(Modifier.height(4.dp))
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
            ) {
                val btn = Modifier.tvFocusAffordance(shape = CircleShape)
                IconButton(onClick = { remote.volumeBy(-1) }, modifier = btn) {
                    Icon(Icons.AutoMirrored.Filled.VolumeDown, contentDescription = null)
                }
                IconButton(onClick = { remote.volumeBy(+1) }, modifier = btn) {
                    Icon(Icons.AutoMirrored.Filled.VolumeUp, contentDescription = null)
                }
                IconButton(onClick = { remote.zapToPrevious() }, modifier = btn) {
                    Icon(Icons.Filled.History, contentDescription = null)
                }
                IconButton(onClick = onSleepTimer, modifier = btn) {
                    Icon(Icons.Filled.Timer, contentDescription = null)
                }
                IconButton(onClick = viewModel::takeHere, modifier = btn) {
                    Icon(Icons.Filled.Download, contentDescription = null)
                }
                IconButton(
                    onClick = viewModel::sendLocalToTv,
                    enabled = hasLocalContent,
                    modifier = btn,
                ) {
                    Icon(Icons.AutoMirrored.Filled.SendToMobile, contentDescription = null)
                }
                IconButton(onClick = onDisconnect, modifier = btn) {
                    Icon(
                        Icons.Filled.LinkOff,
                        contentDescription = null,
                        tint = MaterialTheme.colorScheme.error,
                    )
                }
            }

            Spacer(Modifier.height(10.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                FilledTonalButton(
                    onClick = { onOpenPanel(LinkPanel.CATALOG) },
                    modifier = Modifier
                        .weight(1f)
                        .tvFocusAffordance(),
                ) {
                    Icon(
                        Icons.AutoMirrored.Filled.List,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.size(6.dp))
                    Text(stringResource(R.string.tvlink_catalog))
                }
                FilledTonalButton(
                    onClick = { onOpenPanel(LinkPanel.SOURCES) },
                    modifier = Modifier
                        .weight(1f)
                        .tvFocusAffordance(),
                ) {
                    Icon(
                        Icons.Filled.Cloud,
                        contentDescription = null,
                        modifier = Modifier.size(18.dp),
                    )
                    Spacer(Modifier.size(6.dp))
                    Text(stringResource(R.string.tvlink_sources))
                }
            }
        }
    }
}

@Composable
private fun RemoteButton(
    icon: androidx.compose.ui.graphics.vector.ImageVector,
    label: String,
    onClick: () -> Unit,
) {
    Column(horizontalAlignment = Alignment.CenterHorizontally) {
        IconButton(
            onClick = onClick,
            modifier = Modifier.tvFocusAffordance(shape = CircleShape),
        ) {
            Icon(icon, contentDescription = label)
        }
        Text(label, style = MaterialTheme.typography.labelSmall)
    }
}

internal fun formatPosition(ms: Long): String {
    val totalSec = (ms / 1_000).coerceAtLeast(0)
    val h = totalSec / 3_600
    val m = (totalSec % 3_600) / 60
    val s = totalSec % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}
