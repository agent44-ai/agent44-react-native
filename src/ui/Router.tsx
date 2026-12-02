import { ConversationListScreen } from './messenger/ConversationList';
import { ConversationScreen } from './messenger/ConversationScreen';
import { MessengerScreen } from './messenger/MessengerScreen';
import { ChangelogEntryScreen, ChangelogScreen, PostScreen } from './engagement/Changelog';
import { ArticleScreen } from './help/ArticleScreen';
import { AskAiScreen } from './help/AskAiScreen';
import { CollectionScreen, HelpCenterScreen } from './help/HelpCenter';
import { HelpSearchScreen } from './help/SearchScreen';
import type { Agent44Route } from './routes';

/** The screen for a route. `active` is whether it's on top (polling screens wait otherwise). */
export function RouteScreen({ route, active }: { route: Agent44Route; active: boolean }) {
  switch (route.name) {
    case 'messenger':
      return <MessengerScreen initialTab={route.tab} active={active} />;
    case 'chat':
      return <ConversationScreen resumeLatest initialMessage={route.message} active={active} />;
    case 'newConversation':
      return <ConversationScreen initialMessage={route.message} active={active} />;
    case 'conversation':
      return <ConversationScreen conversationId={route.conversationId} active={active} />;
    case 'conversations':
      return <ConversationListScreen active={active} />;
    case 'helpCenter':
      return <HelpCenterScreen tabId={route.tabId} />;
    case 'collection':
      return <CollectionScreen collectionId={route.collectionId} title={route.title} tabId={route.tabId} />;
    case 'article':
      return <ArticleScreen articleId={route.articleId} title={route.title} url={route.url} />;
    case 'helpSearch':
      return <HelpSearchScreen query={route.query} returnToChat={route.returnToChat} />;
    case 'askAi':
      return <AskAiScreen question={route.question} />;
    case 'changelog':
      return <ChangelogScreen />;
    case 'changelogEntry':
      return <ChangelogEntryScreen entryId={route.entryId} title={route.title} />;
    case 'post':
      return <PostScreen postId={route.postId} title={route.title} />;
  }
}
