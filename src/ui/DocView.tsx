import { Fragment, useState, type ReactNode } from 'react';
import { Image, PixelRatio, Pressable, ScrollView, StyleSheet, Text, View, type TextStyle } from 'react-native';

import { openExternal } from '../core/links';
import { nodeAttr, nodeIntAttr, resolveMedia, type Doc, type DocNode, type MediaResolver } from '../models/doc';
import { Txt } from './common';
import { useAgent44Ui } from './context';
import { format } from './strings';

/**
 * Draws rich content from agent44 (changelog updates, posts, What's New) natively:
 * headings, paragraphs with bold/italic/underline/strike/code/links, lists, quotes, code,
 * images, callouts, video embeds (a thumbnail that opens the video) and tables. Unknown
 * nodes are skipped.
 */
export function DocView({ doc, media }: { doc: Doc; media: MediaResolver }) {
  return <View style={styles.doc}>{doc.content.map((node, i) => <Block key={i} node={node} media={media} />)}</View>;
}

function Block({ node, media, depth = 0 }: { node: DocNode; media: MediaResolver; depth?: number }): ReactNode {
  const { palette } = useAgent44Ui();
  switch (node.type) {
    case 'paragraph':
      return node.content.length === 0 ? <View style={{ height: 4 }} /> : <Inline nodes={node.content} />;
    case 'heading': {
      const level = nodeIntAttr(node, 'level') ?? 2;
      return <Inline nodes={node.content} variant={level <= 2 ? 'heading' : 'subheading'} header />;
    }
    case 'bulletList':
    case 'orderedList': {
      const ordered = node.type === 'orderedList';
      const start = nodeIntAttr(node, 'start') ?? 1;
      return (
        <View style={styles.list}>
          {node.content.map((item, i) => (
            <View key={i} style={styles.listItem}>
              <Txt style={styles.marker}>{ordered ? `${start + i}.` : depth % 2 === 0 ? '•' : '◦'}</Txt>
              <View style={styles.fill}>
                {item.content.map((child, j) => (
                  <Block key={j} node={child} media={media} depth={depth + 1} />
                ))}
              </View>
            </View>
          ))}
        </View>
      );
    }
    case 'listItem':
      return (
        <View>
          {node.content.map((child, j) => (
            <Block key={j} node={child} media={media} depth={depth} />
          ))}
        </View>
      );
    case 'blockquote':
      return (
        <View style={[styles.quote, { borderStartColor: palette.border }]}>
          {node.content.map((child, j) => (
            <Block key={j} node={child} media={media} depth={depth} />
          ))}
        </View>
      );
    case 'codeBlock':
      return (
        <ScrollView horizontal style={[styles.code, { backgroundColor: palette.chip }]}>
          <Text selectable style={[styles.codeText, { color: palette.text }]}>
            {node.content.map((n) => n.text ?? '').join('')}
          </Text>
        </ScrollView>
      );
    case 'horizontalRule':
      return <View style={[styles.rule, { backgroundColor: palette.divider }]} />;
    case 'image':
      return <DocImage node={node} media={media} />;
    case 'callout':
      return <Callout node={node} media={media} />;
    case 'embed':
      return <Embed node={node} />;
    case 'table':
      return <Table node={node} />;
    case 'variant':
      // The API resolves variants; draw the content if one ever arrives.
      return (
        <View>
          {node.content.map((child, j) => (
            <Block key={j} node={child} media={media} depth={depth} />
          ))}
        </View>
      );
    default:
      return null;
  }
}

function Inline({ nodes, variant = 'body', header }: { nodes: DocNode[]; variant?: 'body' | 'heading' | 'subheading'; header?: boolean }) {
  const ui = useAgent44Ui();
  return (
    <Txt variant={variant} accessibilityRole={header ? 'header' : undefined} selectable>
      {nodes.map((n, i) => {
        if (n.type === 'hardBreak') return <Fragment key={i}>{'\n'}</Fragment>;
        if (n.type !== 'text') return null;
        const style: TextStyle = {};
        const decorations: string[] = [];
        let href: string | undefined;
        for (const mark of n.marks) {
          switch (mark.type) {
            case 'bold':
              style.fontWeight = '700';
              break;
            case 'italic':
              style.fontStyle = 'italic';
              break;
            case 'underline':
              decorations.push('underline');
              break;
            case 'strike':
              decorations.push('line-through');
              break;
            case 'code':
              style.fontFamily = 'Menlo';
              style.backgroundColor = ui.palette.chip;
              break;
            case 'link':
              href = typeof mark.attrs.href === 'string' ? mark.attrs.href : undefined;
              break;
          }
        }
        if (href) {
          style.color = ui.palette.brandText;
          decorations.push('underline');
        }
        if (decorations.length) style.textDecorationLine = decorations.join(' ') as TextStyle['textDecorationLine'];
        const target = href;
        return (
          <Text key={i} style={style} onPress={target ? () => ui.openLink(target) : undefined} accessibilityRole={target ? 'link' : undefined}>
            {n.text}
          </Text>
        );
      })}
    </Txt>
  );
}

function DocImage({ node, media }: { node: DocNode; media: MediaResolver }) {
  const { palette } = useAgent44Ui();
  const [width, setWidth] = useState(0);
  const [ratio, setRatio] = useState<number | undefined>(() => {
    const w = nodeIntAttr(node, 'width');
    const h = nodeIntAttr(node, 'height');
    return w && h ? w / h : undefined;
  });
  const url = width > 0 ? resolveMedia(media, nodeAttr(node, 'src'), width, PixelRatio.get()) : undefined;
  const full = resolveMedia(media, nodeAttr(node, 'src'), 2048);
  const alt = nodeAttr(node, 'alt') ?? nodeAttr(node, 'title');
  return (
    <Pressable
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      onPress={full ? () => void openExternal(full) : undefined}
      accessibilityRole="image"
      accessibilityLabel={alt}
    >
      {url ? (
        <Image
          source={{ uri: url }}
          style={[styles.image, { aspectRatio: ratio ?? 16 / 9, backgroundColor: palette.chip }]}
          resizeMode="contain"
          onLoad={(e) => {
            const s = e.nativeEvent.source;
            if (s?.width && s?.height) setRatio(s.width / s.height);
          }}
        />
      ) : (
        <View style={[styles.image, { aspectRatio: ratio ?? 16 / 9 }]} />
      )}
    </Pressable>
  );
}

function Callout({ node, media }: { node: DocNode; media: MediaResolver }) {
  const { palette } = useAgent44Ui();
  const tone = nodeAttr(node, 'tone');
  const accent = tone === 'tip' ? '#2FA36B' : tone === 'warning' ? '#E0A100' : tone === 'danger' ? palette.danger : palette.brandText;
  return (
    <View style={[styles.callout, { backgroundColor: palette.chip, borderStartColor: accent }]}>
      {node.content.map((child, j) => (
        <Block key={j} node={child} media={media} />
      ))}
    </View>
  );
}

function Embed({ node }: { node: DocNode }) {
  const ui = useAgent44Ui();
  const id = nodeAttr(node, 'id');
  const provider = nodeAttr(node, 'provider');
  if (!id || !provider) return null;
  const target =
    provider === 'youtube'
      ? { url: `https://www.youtube.com/watch?v=${encodeURIComponent(id)}`, thumb: `https://img.youtube.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`, label: 'YouTube' }
      : provider === 'vimeo'
        ? { url: `https://vimeo.com/${encodeURIComponent(id)}`, label: 'Vimeo' }
        : provider === 'loom'
          ? { url: `https://www.loom.com/share/${encodeURIComponent(id)}`, label: 'Loom' }
          : undefined;
  if (!target) return null;
  return (
    <Pressable
      onPress={() => void openExternal(target.url)}
      accessibilityRole="button"
      accessibilityLabel={format.playVideo(ui.strings, target.label)}
      style={[styles.embed, { backgroundColor: ui.palette.strong }]}
    >
      {'thumb' in target && target.thumb ? <Image source={{ uri: target.thumb }} style={StyleSheet.absoluteFill} resizeMode="cover" /> : null}
      <View style={styles.play}>
        <Text style={styles.playIcon}>▶</Text>
      </View>
    </Pressable>
  );
}

function Table({ node }: { node: DocNode }) {
  const { palette } = useAgent44Ui();
  return (
    <ScrollView horizontal>
      <View style={[styles.table, { borderColor: palette.border }]}>
        {node.content.map((row, r) => (
          <View key={r} style={styles.tableRow}>
            {row.content.map((cell, c) => (
              <View
                key={c}
                style={[
                  styles.cell,
                  { borderColor: palette.border, backgroundColor: cell.type === 'tableHeader' ? palette.chip : undefined },
                ]}
              >
                {cell.content.map((p, k) => (
                  <Inline key={k} nodes={p.content} />
                ))}
              </View>
            ))}
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  doc: { gap: 12 },
  fill: { flex: 1 },
  list: { gap: 6 },
  listItem: { flexDirection: 'row', gap: 8 },
  marker: { minWidth: 18, textAlign: 'right' },
  quote: { borderStartWidth: 3, paddingStart: 12, gap: 8 },
  code: { borderRadius: 10, padding: 12 },
  codeText: { fontFamily: 'Menlo', fontSize: 13, lineHeight: 19 },
  rule: { height: StyleSheet.hairlineWidth, marginVertical: 8 },
  image: { width: '100%', borderRadius: 12 },
  callout: { borderRadius: 12, borderStartWidth: 4, padding: 12, gap: 8 },
  embed: { width: '100%', aspectRatio: 16 / 9, borderRadius: 12, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' },
  play: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' },
  playIcon: { color: '#fff', fontSize: 22, marginStart: 4 },
  table: { borderWidth: StyleSheet.hairlineWidth, borderRadius: 8, overflow: 'hidden' },
  tableRow: { flexDirection: 'row' },
  cell: { minWidth: 120, maxWidth: 240, padding: 8, borderWidth: StyleSheet.hairlineWidth },
});
