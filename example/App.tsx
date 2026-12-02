import { Agent44, Agent44Launcher, Agent44Provider, SecureIdentityStorage, useAgent44UnreadCount, type Agent44Storage } from '@agent44/react-native';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import * as SecureStore from 'expo-secure-store';
import { StatusBar } from 'expo-status-bar';
import { useEffect, useState } from 'react';
import { Alert, Button, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';

/** The signed-in user's id and signature in the Keychain / Keystore. */
const keychain: Agent44Storage = {
  read: (key) => SecureStore.getItemAsync(`agent44.${key}`),
  write: (key, value) =>
    value === null
      ? SecureStore.deleteItemAsync(`agent44.${key}`)
      : SecureStore.setItemAsync(`agent44.${key}`, value, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK_THIS_DEVICE_ONLY }),
};

/** Why configure failed (no key, a mistyped key…), shown on the home screen instead of failing silently. */
const configured: Promise<string | null> = Agent44.configure({
  publicKeyIos: process.env.EXPO_PUBLIC_AGENT44_IOS_KEY,
  publicKeyAndroid: process.env.EXPO_PUBLIC_AGENT44_ANDROID_KEY,
  appInfo: {
    appVersion: Application.nativeApplicationVersion,
    build: Application.nativeBuildVersion,
    bundleId: Application.applicationId,
    deviceModel: Device.modelName,
  },
  storage: new SecureIdentityStorage({ secure: keychain }),
  welcomeMessages: [{ type: 'text', text: 'Hi there 👋 What can we help you with?' }],
  deepLinkSchemes: ['agent44example'],
  pickAttachment: async (kind) => {
    if (kind === 'photo') {
      const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85 });
      const asset = result.canceled ? undefined : result.assets[0];
      return asset ? { uri: asset.uri, name: asset.fileName ?? 'photo.jpg', type: asset.mimeType, size: asset.fileSize } : null;
    }
    const result = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf', 'text/plain'] });
    const file = result.canceled ? undefined : result.assets[0];
    return file ? { uri: file.uri, name: file.name, type: file.mimeType, size: file.size } : null;
  },
  onError: (error, context) => console.warn(`agent44 (${context})`, error),
}).then(
  () => null,
  (error: unknown) => String(error),
);

export default function App() {
  return (
    <Agent44Provider>
      <Home />
      <StatusBar style="auto" />
    </Agent44Provider>
  );
}

function Home() {
  const unread = useAgent44UnreadCount();
  const [userId, setUserId] = useState('');
  const [signature, setSignature] = useState('');
  const [setupError, setSetupError] = useState<string | null>(null);
  useEffect(() => void configured.then(setSetupError), []);

  const signIn = async () => {
    try {
      await Agent44.identify({ userId, signature: signature || undefined, attributes: { plan: 'pro' } });
      Alert.alert('Signed in', `agent44 knows you as ${userId}.`);
    } catch (e) {
      Alert.alert("Couldn't sign in", String(e));
    }
  };

  return (
    <View style={styles.fill}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>agent44 example</Text>
        <Text style={styles.muted}>{unread > 0 ? `${unread} unread conversation(s)` : 'No unread replies'}</Text>
        {setupError ? (
          <Text style={styles.error}>
            agent44 isn't set up, so these buttons do nothing. Put your public SDK keys in example/.env (see .env.example) and
            restart Metro.{'\n\n'}
            {setupError}
          </Text>
        ) : null}

        <Button title="Open the chat" onPress={() => void Agent44.openChat()} />
        <Button title="Messenger" onPress={() => void Agent44.showMessenger()} />
        <Button title="New message" onPress={() => void Agent44.showNewConversation({ message: 'I have a question about…' })} />
        <Button title="Help center" onPress={() => void Agent44.showHelpCenter()} />
        <Button title="Search help" onPress={() => void Agent44.showHelpSearch()} />
        <Button title="Ask AI" onPress={() => void Agent44.showAskAi()} />
        <Button title="What's new" onPress={() => void Agent44.showChangelog()} />
        <Button title="Check in-app messages again" onPress={() => void Agent44.checkInAppMessages({ force: true })} />
        <Button
          title="Show a picker in the chat"
          onPress={() =>
            Agent44.showMessage({
              type: 'picker',
              id: 'topic',
              text: 'What is it about?',
              choices: [
                { value: 'billing', label: 'Billing', icon: '💳' },
                { value: 'bug', label: "Something isn't working", icon: '🐞' },
              ],
            })
          }
        />
        <Button title="Track an event" onPress={() => void Agent44.trackEvent('Example button tapped', { color: 'green' })} />

        <Text style={styles.heading}>Identify</Text>
        <TextInput style={styles.input} placeholder="User id" value={userId} onChangeText={setUserId} autoCapitalize="none" />
        <TextInput style={styles.input} placeholder="Signature (from your server)" value={signature} onChangeText={setSignature} autoCapitalize="none" />
        <Button title="Sign in" onPress={() => void signIn()} disabled={!userId.trim()} />
        <Button title="Sign out" onPress={() => void Agent44.logout()} />
      </ScrollView>
      <Agent44Launcher />
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 24, paddingTop: 72, gap: 8 },
  title: { fontSize: 28, fontWeight: '600' },
  heading: { fontSize: 17, fontWeight: '600', marginTop: 24 },
  muted: { color: '#5B6270', marginBottom: 12 },
  error: { color: '#B42318', backgroundColor: '#FEF3F2', borderRadius: 12, padding: 12, marginBottom: 12 },
  input: { borderWidth: 1, borderColor: '#E4E6EA', borderRadius: 12, padding: 12 },
});
