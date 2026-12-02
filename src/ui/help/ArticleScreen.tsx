import { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { Agent44Error } from '../../core/errors';
import { ErrorView, LoadingView, TextButton, TopBar } from '../common';
import { useAgent44Ui } from '../context';
import { articleIdIn, embedded, hostOf, sameLink, webPage } from './articleLinks';

/**
 * A help article, shown as its web page in a web view, loaded with `?a44_embed=sdk` so the
 * page leaves article views and contact clicks to the SDK (which records them for the user)
 * while "Was this helpful?" stays the page's. The help center's own pages open here; its
 * contact link opens the chat; anything else opens outside the app, if the SDK opens it at all.
 */
export function ArticleScreen({ articleId, title: givenTitle, url }: { articleId: string; title?: string; url?: string }) {
  const ui = useAgent44Ui();
  const [page, setPage] = useState<string>();
  const [title, setTitle] = useState(givenTitle);
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(true);
  const contactUrl = useRef<string>(undefined);
  const viewed = useRef(new Set<string>());
  const shownArticle = useRef(articleId);
  const siteHosts = useRef<Set<string>>(undefined);
  const home = useRef<string>(undefined);

  const start = async () => {
    setError(undefined);
    try {
      let target = webPage(url);
      if (!target) {
        const article = await ui.client.help.article(articleId);
        target = webPage(article.url);
        setTitle((t) => t ?? article.title);
      }
      if (!target) throw new Agent44Error(ui.strings.somethingWentWrong, { statusCode: 404 });
      const withMarker = embedded(target);
      home.current = withMarker;
      siteHosts.current = undefined;
      setPage(withMarker);
    } catch (e) {
      setError(e);
    }
  };

  useEffect(() => {
    viewed.current.add(articleId);
    void ui.client.help.trackView(articleId);
    ui.client.help.info().then(
      (info) => {
        const contact = info?.contactUrl?.trim();
        contactUrl.current = contact && /^[a-z][a-z0-9+.-]*:/i.test(contact) ? contact : undefined;
      },
      () => undefined,
    );
    void start();
    // Once per article.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [articleId]);

  const helpHosts = (): Set<string> => siteHosts.current ?? new Set([hostOf(home.current ?? '') ?? '']);

  const shown = (nav: WebViewNavigation) => {
    const id = articleIdIn(nav.url, helpHosts());
    if (!id) return;
    shownArticle.current = id;
    if (!viewed.current.has(id)) {
      viewed.current.add(id);
      void ui.client.help.trackView(id);
    }
    // The title is the API's (the page's own <title> carries the site's name, "… - agent44").
    if (id !== articleId && !nav.loading) {
      ui.client.help.article(id).then(
        (a) => setTitle(a.title),
        () => undefined,
      );
    }
  };

  const decide = (request: { url: string; isTopFrame?: boolean }): boolean => {
    if (request.isTopFrame === false) return true;
    const target = request.url;
    if (/^(about|data):/i.test(target)) return true;
    const contact = contactUrl.current;
    if (contact && sameLink(target, contact)) {
      void ui.client.help.trackContactClick(shownArticle.current);
      ui.contactTeam();
      return false;
    }
    const host = hostOf(target);
    const firstLoad = siteHosts.current === undefined;
    const isWeb = /^https?:/i.test(target) && host !== undefined;
    if (isWeb && (firstLoad || siteHosts.current!.has(host!))) {
      if (/^https:/i.test(target)) return true;
      // http:// on the help center's own host: load it over https, with the marker.
      const secure = target.replace(/^http:/i, 'https:');
      setPage(helpHosts().has(host!) ? embedded(secure) : secure);
      return false;
    }
    ui.openLink(target);
    return false;
  };

  return (
    <View style={styles.fill}>
      <TopBar title={title} />
      {error !== undefined ? (
        <ErrorView error={error} onRetry={() => void start()} />
      ) : !page ? (
        <LoadingView />
      ) : (
        <View style={styles.fill}>
          <WebView
            source={{ uri: page }}
            style={[styles.fill, { backgroundColor: ui.palette.page }]}
            originWhitelist={['https://*', 'http://*', 'about:*', 'data:*']}
            onShouldStartLoadWithRequest={decide}
            onNavigationStateChange={shown}
            onLoadStart={() => setLoading(true)}
            onLoadEnd={(e) => {
              setLoading(false);
              if (siteHosts.current === undefined) {
                const hosts = new Set<string>();
                const first = hostOf(home.current ?? '');
                const last = hostOf(e.nativeEvent.url);
                if (first) hosts.add(first);
                if (last) hosts.add(last);
                siteHosts.current = hosts;
              }
            }}
            onError={(e) => setError(new Agent44Error(e.nativeEvent.description || ui.strings.somethingWentWrong))}
            onHttpError={(e) => {
              if (e.nativeEvent.statusCode >= 400) setError(new Agent44Error(ui.strings.somethingWentWrong, { statusCode: e.nativeEvent.statusCode }));
            }}
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            setSupportMultipleWindows={false}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled={false}
          />
          {loading ? (
            <View style={StyleSheet.absoluteFill} pointerEvents="none">
              <LoadingView />
            </View>
          ) : null}
        </View>
      )}
      {/* "Talk to the team" under the article, as on the help center's home: the way to the chat that doesn't depend on the web page. */}
      <View style={[styles.contact, { borderTopColor: ui.palette.border, backgroundColor: ui.palette.page }]}>
        <TextButton
          label={ui.strings.contactTeam}
          glyph="chat"
          onPress={() => {
            void ui.client.help.trackContactClick(shownArticle.current);
            ui.contactTeam();
          }}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  contact: { borderTopWidth: StyleSheet.hairlineWidth, alignItems: 'center', paddingVertical: 4 },
});
