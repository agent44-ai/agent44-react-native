/** A screen the SDK can show, as the SDK's own small stack names it. */
export type Agent44Route =
  | { name: 'messenger'; tab?: 'home' | 'messages' | 'help' | 'updates' }
  | { name: 'chat'; message?: string }
  | { name: 'newConversation'; message?: string }
  | { name: 'conversation'; conversationId: string }
  | { name: 'conversations' }
  | { name: 'helpCenter'; tabId?: string }
  | { name: 'collection'; collectionId: string; title?: string; tabId?: string }
  | { name: 'article'; articleId: string; title?: string; url?: string }
  | { name: 'helpSearch'; query?: string; returnToChat?: boolean }
  | { name: 'askAi'; question?: string }
  | { name: 'changelog' }
  | { name: 'changelogEntry'; entryId: string; title?: string }
  | { name: 'post'; postId: string; title?: string };

/** What a route was opened for: the same request on top of the stack (a double tap) does nothing. */
export function routeRequest(route: Agent44Route): string {
  switch (route.name) {
    case 'conversation':
      return `conversation:${route.conversationId}`;
    case 'helpCenter':
      return `help:${route.tabId ?? ''}`;
    case 'collection':
      return `collection:${route.collectionId}`;
    case 'article':
      return `article:${route.articleId}`;
    case 'changelogEntry':
      return `changelog:${route.entryId}`;
    case 'post':
      return `post:${route.postId}`;
    default:
      return route.name;
  }
}

/** Conversation ids on screen right now (a push for one of them isn't shown: the message appears in the thread). */
const open = new Map<string, number>();

export const openConversations = {
  isOpen: (id: string): boolean => (open.get(id) ?? 0) > 0,
  add(id: string): void {
    open.set(id, (open.get(id) ?? 0) + 1);
  },
  remove(id: string): void {
    const n = (open.get(id) ?? 1) - 1;
    if (n <= 0) open.delete(id);
    else open.set(id, n);
  },
};
