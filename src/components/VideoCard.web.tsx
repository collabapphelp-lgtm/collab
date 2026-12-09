import { createElement } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { fonts, useColors } from '@/lib/theme';

/** Web (design previews): a plain video tag. */
export function VideoCard({ url, title }: { url: string; title?: string | null }) {
  const colors = useColors();
  return (
    <View style={styles.wrap}>
      <View style={styles.frame}>
        {createElement('video', { src: `${url}#t=0.1`, controls: true, playsInline: true, preload: 'metadata', style: { width: '100%', height: '100%', objectFit: 'contain', background: '#000' } })}
      </View>
      {title ? <Text style={[styles.caption, { color: colors.textSecondary }]}>{title}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: 6 },
  frame: { width: '100%', aspectRatio: 4 / 5, borderRadius: 22, overflow: 'hidden', backgroundColor: '#000' },
  caption: { fontFamily: fonts.bodyMedium, fontSize: 14, lineHeight: 19, paddingHorizontal: 4 },
});
