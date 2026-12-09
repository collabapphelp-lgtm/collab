import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useEventListener } from 'expo';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { videoAspect } from '@/lib/video-html';
import { fonts, useColors } from '@/lib/theme';

// Only one video plays at a time across the screen.
let current: VideoPlayer | null = null;

/** An uploaded video: first-frame preview, plays right here with the phone's own video controls. */
export function VideoCard({ url, title }: { url: string; title?: string | null }) {
  const colors = useColors();
  const [aspect, setAspect] = useState(4 / 5);
  const player = useVideoPlayer(url, (p) => {
    p.loop = false;
  });

  useEventListener(player, 'sourceLoad', ({ availableVideoTracks }) => {
    const size = availableVideoTracks[0]?.size;
    if (size) setAspect(videoAspect(size.width, size.height));
  });
  useEventListener(player, 'playingChange', ({ isPlaying }) => {
    if (!isPlaying) return;
    if (current && current !== player) {
      try {
        current.pause();
      } catch {}
    }
    current = player;
  });

  return (
    <View style={styles.wrap}>
      <View style={[styles.frame, { aspectRatio: aspect }]}>
        <VideoView player={player} style={styles.video} nativeControls contentFit="contain" fullscreenOptions={{ enable: true }} />
      </View>
      {title ? <Text style={[styles.caption, { color: colors.textSecondary }]}>{title}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  frame: { width: '100%', borderRadius: 22, overflow: 'hidden', backgroundColor: '#000' },
  video: { width: '100%', height: '100%' },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 19, paddingHorizontal: 4 },
});
