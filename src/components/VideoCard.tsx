import { useRef, useState, type ComponentRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { videoAspect, videoHtml } from '@/lib/video-html';
import { fonts, useColors } from '@/lib/theme';

// Only one video plays at a time across the screen.
let pauseCurrent: (() => void) | null = null;

/** An uploaded video: first-frame preview, plays right here in the app. */
export function VideoCard({ url, title }: { url: string; title?: string | null }) {
  const colors = useColors();
  const ref = useRef<ComponentRef<typeof WebView>>(null);
  const [aspect, setAspect] = useState(4 / 5);
  return (
    <View style={styles.wrap}>
      <View style={[styles.frame, { aspectRatio: aspect }]}>
        <WebView
          ref={ref}
          source={{ html: videoHtml(url), baseUrl: 'https://collab-609ac.web.app' }}
          originWhitelist={['*']}
          allowsInlineMediaPlayback
          allowsFullscreenVideo
          mediaPlaybackRequiresUserAction={false}
          scrollEnabled={false}
          style={styles.web}
          onMessage={(e) => {
            try {
              const m = JSON.parse(e.nativeEvent.data);
              if (m === 'play') {
                const me = () => ref.current?.injectJavaScript('document.getElementById("v").pause();true;');
                if (pauseCurrent && pauseCurrent !== me) pauseCurrent();
                pauseCurrent = me;
              } else if (m?.w && m?.h) setAspect(videoAspect(m.w, m.h));
            } catch {}
          }}
        />
      </View>
      {title ? <Text style={[styles.caption, { color: colors.textSecondary }]}>{title}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  frame: { width: '100%', borderRadius: 22, overflow: 'hidden', backgroundColor: '#000' },
  web: { backgroundColor: '#000' },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 19, paddingHorizontal: 4 },
});
