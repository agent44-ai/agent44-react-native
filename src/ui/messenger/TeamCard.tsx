import { StyleSheet, View } from 'react-native';

import type { MessengerSettings } from '../../models/messenger';
import { Card, LogoTile, TeamAvatars, Txt } from '../common';
import { useAgent44Ui } from '../context';
import { format } from '../strings';

/** The chat's header card: logo, name, when the team replies and whether it's online. */
export function TeamCard({ settings }: { settings?: MessengerSettings }) {
  const { palette, strings, chat } = useAgent44Ui();
  const s = settings;
  const status = s ? (s.aiAgentName && !s.teamOnline ? format.aiAnswersNow(strings, s.aiAgentName) : s.expectedReply) : '';
  const available = !!s && (s.teamOnline || !!s.aiAgentName);
  return (
    <Card style={styles.card}>
      <View style={styles.row} accessible accessibilityRole="header" accessibilityLabel={[s?.name ?? strings.chatTitle, status].filter(Boolean).join(', ')}>
        <LogoTile settings={s} size={40} />
        <View style={styles.text}>
          <Txt variant="subheading" numberOfLines={1}>
            {s?.name || strings.chatTitle}
          </Txt>
          {status ? (
            <View style={styles.status}>
              <View style={[styles.dot, { backgroundColor: available ? palette.success : palette.warning }]} />
              <Txt variant="small" tone="muted" numberOfLines={2} style={styles.flex}>
                {status}
              </Txt>
            </View>
          ) : null}
        </View>
        {chat.showTeamAvatars && s && s.team.length > 0 ? <TeamAvatars settings={s} size={28} border={palette.card} /> : null}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: { padding: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  text: { flex: 1, gap: 2 },
  status: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  dot: { width: 8, height: 8, borderRadius: 4 },
  flex: { flexShrink: 1 },
});
