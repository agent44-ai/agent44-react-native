/**
 * Every piece of text the SDK's screens show, in English. Override any of them with
 * `Agent44.configure({ strings: { send: 'Envoyer' } })`. `{name}`, `{n}` and the like are filled in.
 *
 * The SDK ships English only: the app supplies its own translations. A template with a
 * number can carry plural forms, ICU style: `'{n, plural, one {# minute ago} other {# minutes ago}}'`
 * (`#` is the number; `=0`, `zero`, `one`, `two`, `few`, `many` and `other` are read, chosen by
 * the device's language through `Intl.PluralRules` where the engine has it, else one/other).
 */
export interface Agent44Strings {
  messengerTitle: string;
  newConversation: string;
  recentConversations: string;
  seeAllConversations: string;
  noConversations: string;
  composerHint: string;
  send: string;
  attach: string;
  attachPhoto: string;
  attachFile: string;
  attachPhotoTooltip: string;
  you: string;
  support: string;
  closedConversation: string;
  rateTitle: string;
  rateCommentHint: string;
  rateSubmit: string;
  rateThanks: string;
  /** The card asking a user with no email address for one, so the team's reply reaches them after they've left (`Conversation.askEmail`). */
  emailCaptureTitle: string;
  emailCaptureBody: string;
  emailCaptureLabel: string;
  emailCaptureHint: string;
  emailCaptureSave: string;
  emailCaptureDismiss: string;
  emailCaptureInvalid: string;
  emailCaptureSaved: string;
  emailCaptureSavedConfirmed: string;
  sources: string;
  helpTitle: string;
  searchHelp: string;
  noResults: string;
  searchTitle: string;
  clearSearch: string;
  cantFindIt: string;
  askAi: string;
  askAiHint: string;
  askAiNoAnswer: string;
  askAiInterrupted: string;
  contactTeam: string;
  wasThisHelpful: string;
  yes: string;
  no: string;
  feedbackThanks: string;
  articles: string;
  collections: string;
  featured: string;
  latestNews: string;
  whatsNew: string;
  changelogTitle: string;
  changelogEmpty: string;
  loadMore: string;
  labelNew: string;
  labelImproved: string;
  labelFixed: string;
  retry: string;
  somethingWentWrong: string;
  offline: string;
  close: string;
  /** The top bar's back button, for screen readers. */
  back: string;
  reply: string;
  replyHint: string;
  updateNow: string;
  contactSupport: string;
  version: string;
  fromWorkspace: string;
  chatTitle: string;
  online: string;
  aiAnswersRightAway: string;
  today: string;
  yesterday: string;
  sent: string;
  sending: string;
  notSent: string;
  deleteUnsent: string;
  typing: string;
  history: string;
  searchHelpTooltip: string;
  submit: string;
  firstReplyNote: string;
  aiLabel: string;
  chatWithUs: string;
  newConversationShort: string;
  startCardTitle: string;
  homeGreeting: string;
  homeTab: string;
  updatesTab: string;
  unreadConversations: string;
  /** For screen readers, on a conversation's unread dot. */
  unreadReply: string;
  /** Read out when a reply arrives while the chat is open: `{name}` wrote `{message}` (or `sentAFile`). */
  incomingMessage: string;
  sentAFile: string;
  recentMessage: string;
  latestUpdates: string;
  earlier: string;
  askQuestion: string;
  conversationWith: string;
  articleCount: string;
  articleCountOne: string;
  poweredBy: string;
  justNow: string;
  minutesAgo: string;
  hoursAgo: string;
  monthsShort: string[];
  dayMonth: string;
  dayMonthYear: string;
  ratingStar: string;
  surveyCommentHint: string;
  surveyAnswerHint: string;
  surveyNotLikely: string;
  surveyVeryLikely: string;
  surveyScore: string;
  surveyStoreTitle: string;
  surveyStoreBody: string;
  surveyRateOnStore: string;
  notNow: string;
  playVideo: string;
  gif: string;
  citation: string;
  citationWithTitle: string;
  attachmentLimit: string;
  attachmentUnsupported: string;
  attachmentTooLarge: string;
  attachmentPermissionDenied: string;
  attachmentPickFailed: string;
  confirmWorking: string;
  confirmDone: string;
  confirmFailed: string;
  confirmCancelled: string;
  confirmExpired: string;
  /** An audio clip in the chat. */
  audio: string;
  /** Errors, by what went wrong (raw server messages never reach the screen). */
  errorRateLimited: string;
  errorServer: string;
  errorNotFound: string;
  errorUnauthorized: string;
  errorRejected: string;
  /** In release builds, in place of a screen when the app's SDK key is missing or refused. */
  supportUnavailable: string;
  /** Dev builds only: the key setup screen. */
  keySetupTitle: string;
  keySetupHowTo: string;
  keySetupSteps: string[];
  keySetupDebugOnly: string;
}

export const defaultStrings: Agent44Strings = {
  messengerTitle: "Messages",
  newConversation: "Send us a message",
  recentConversations: "Your conversations",
  seeAllConversations: "See all",
  noConversations: "No conversations yet",
  composerHint: "Compose your message…",
  send: "Send",
  attach: "Attach",
  attachPhoto: "Photo",
  attachFile: "File",
  attachPhotoTooltip: "Attach a photo",
  you: "You",
  support: "Support",
  closedConversation: "This conversation is closed. Write to reopen it.",
  rateTitle: "How did we do?",
  rateCommentHint: "Anything to add? (optional)",
  rateSubmit: "Send rating",
  rateThanks: "Thanks for your rating",
  emailCaptureTitle: "Get the reply by email",
  emailCaptureBody: "We'll answer here, and email you too in case you've left.",
  emailCaptureLabel: "Your email",
  emailCaptureHint: "you@example.com",
  emailCaptureSave: "Save",
  emailCaptureDismiss: "No thanks",
  emailCaptureInvalid: "That doesn't look like an email address.",
  emailCaptureSaved: "We'll email replies to {email}. Check your inbox to confirm it's yours.",
  emailCaptureSavedConfirmed: "We'll email replies to {email} too.",
  sources: "Sources",
  helpTitle: "Help",
  searchHelp: "Search for help",
  noResults: "No articles match",
  searchTitle: "Search",
  clearSearch: "Clear",
  cantFindIt: "Can't find it?",
  askAi: "Ask AI",
  askAiHint: "Ask a question…",
  askAiNoAnswer: "We couldn't find an answer in our help articles.",
  askAiInterrupted: "The answer was cut off. Try again.",
  contactTeam: "Talk to the team",
  wasThisHelpful: "Was this helpful?",
  yes: "Yes",
  no: "No",
  feedbackThanks: "Thanks for the feedback",
  articles: "Articles",
  collections: "Collections",
  featured: "Popular articles",
  latestNews: "Latest news",
  whatsNew: "What's new",
  changelogTitle: "What's new",
  changelogEmpty: "No updates yet",
  loadMore: "Load more",
  labelNew: "New",
  labelImproved: "Improved",
  labelFixed: "Fixed",
  retry: "Try again",
  somethingWentWrong: "Something went wrong",
  offline: "You're offline. Check your connection and try again.",
  close: "Close",
  back: "Back",
  reply: "Reply",
  replyHint: "Reply…",
  updateNow: "Update now",
  contactSupport: "Contact support",
  version: "Version {version}",
  fromWorkspace: "from {name}",
  chatTitle: "Chat",
  online: "Online",
  aiAnswersRightAway: "{name} answers right away",
  today: "Today",
  yesterday: "Yesterday",
  sent: "Sent",
  sending: "Sending…",
  notSent: "Not sent. Check your connection.",
  deleteUnsent: "Delete",
  typing: "{name} is typing…",
  history: "Previous conversations",
  searchHelpTooltip: "Search help",
  submit: "Send",
  firstReplyNote: "We'll get back to you here as soon as we can.",
  aiLabel: "AI",
  chatWithUs: "Chat with us",
  newConversationShort: "New conversation",
  startCardTitle: "How can we help?",
  homeGreeting: "Hi there!",
  homeTab: "Home",
  updatesTab: "Updates",
  unreadConversations: "{n} unread",
  unreadReply: "Unread reply",
  incomingMessage: "{name}: {message}",
  sentAFile: "Sent a file",
  recentMessage: "Recent message",
  latestUpdates: "Latest updates",
  earlier: "Earlier",
  askQuestion: "Ask a question",
  conversationWith: "{name} support",
  articleCount: "{n} articles",
  articleCountOne: "1 article",
  poweredBy: "Powered by",
  justNow: "now",
  minutesAgo: "{n}m",
  hoursAgo: "{n}h",
  monthsShort: ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
  dayMonth: "{day} {month}",
  dayMonthYear: "{day} {month} {year}",
  ratingStar: "{n} of {total}",
  surveyCommentHint: "Tell us more (optional)",
  surveyAnswerHint: "Your answer",
  surveyNotLikely: "Not likely",
  surveyVeryLikely: "Very likely",
  surveyScore: "{n} out of {total}",
  surveyStoreTitle: "Thanks! Would you rate us on the store too?",
  surveyStoreBody: "It takes a moment and helps a lot.",
  surveyRateOnStore: "Rate the app",
  notNow: "Not now",
  playVideo: "Play {provider} video",
  gif: "GIF",
  citation: "source {n}",
  citationWithTitle: "Source {n}: {title}",
  attachmentLimit: "You can attach up to 10 files to a message",
  attachmentUnsupported: "Attach an image, a PDF or a text file",
  attachmentTooLarge: "Files can be up to 10 MB",
  attachmentPermissionDenied: "Allow access to your photos in Settings to attach one",
  attachmentPickFailed: "Couldn't open that file. Try again.",
  confirmWorking: "Confirmed. Working on it…",
  confirmDone: "Done",
  confirmFailed: "That didn't work. The team will follow up.",
  confirmCancelled: "Cancelled",
  confirmExpired: "This request expired.",
  audio: "Audio",
  errorRateLimited: "Too many tries. Wait a moment and try again.",
  errorServer: "We're having trouble right now. Try again in a moment.",
  errorNotFound: "This isn't available any more.",
  errorUnauthorized: "We couldn't verify your account. Try again later.",
  errorRejected: "That didn't go through. Check it and try again.",
  supportUnavailable: "Support isn't available right now.",
  keySetupTitle: "agent44 isn't set up",
  keySetupHowTo: "To get a key",
  keySetupSteps: [
    "In the agent44 dashboard, open Settings › Apps.",
    "Pick your app (or add it), then open SDK & keys.",
    "Create an SDK key and copy it: it starts with a44_pub_.",
    "Pass it to Agent44.configure (publicKey, or publicKeyIos / publicKeyAndroid) and reload the app.",
  ],
  keySetupDebugOnly: "Only dev builds show these steps.",
};
type PluralCategory = 'zero' | 'one' | 'two' | 'few' | 'many' | 'other';

let pluralRules: { select(n: number): string } | null | undefined;

/** The device language's plural category for `n`; one/other where the engine has no `Intl.PluralRules`. */
export function pluralCategory(n: number): PluralCategory {
  if (pluralRules === undefined) {
    try {
      pluralRules = typeof Intl !== 'undefined' && typeof Intl.PluralRules === 'function' ? new Intl.PluralRules() : null;
    } catch {
      pluralRules = null;
    }
  }
  if (pluralRules) {
    try {
      return pluralRules.select(n) as PluralCategory;
    } catch {
      // fall through
    }
  }
  return n === 1 ? 'one' : 'other';
}

/** Splits `one {…} other {…}` into its forms, braces inside a form kept. */
function pluralForms(body: string): Map<string, string> | undefined {
  const forms = new Map<string, string>();
  let i = 0;
  while (i < body.length) {
    while (i < body.length && /\s/.test(body[i]!)) i++;
    if (i >= body.length) break;
    const start = i;
    while (i < body.length && !/[\s{]/.test(body[i]!)) i++;
    const selector = body.slice(start, i);
    while (i < body.length && /\s/.test(body[i]!)) i++;
    if (body[i] !== '{' || selector === '') return undefined;
    let depth = 0;
    const open = i;
    for (; i < body.length; i++) {
      if (body[i] === '{') depth++;
      else if (body[i] === '}' && --depth === 0) break;
    }
    if (depth !== 0) return undefined;
    forms.set(selector, body.slice(open + 1, i));
    i++;
  }
  return forms.has('other') ? forms : undefined;
}

/** Replaces each `{name, plural, …}` in `template` with the form for its number. */
function fillPlurals(template: string, values: Record<string, string | number>): string {
  let out = '';
  let i = 0;
  const head = /\{(\w+),\s*plural,/g;
  for (let m = head.exec(template); m; m = head.exec(template)) {
    let depth = 1;
    let j = m.index + m[0].length;
    for (; j < template.length && depth > 0; j++) {
      if (template[j] === '{') depth++;
      else if (template[j] === '}') depth--;
    }
    if (depth !== 0) break;
    const key = m[1]!;
    const forms = pluralForms(template.slice(m.index + m[0].length, j - 1));
    const n = Object.hasOwn(values, key) ? Number(values[key]) : NaN;
    if (!forms || Number.isNaN(n)) continue;
    const form = forms.get(`=${n}`) ?? forms.get(pluralCategory(n)) ?? forms.get('other')!;
    out += template.slice(i, m.index) + form.replace(/#/g, String(values[key]));
    i = j;
    head.lastIndex = j;
  }
  return out + template.slice(i);
}

/** Fills `{key}` with `values[key]`, after choosing the forms of any `{key, plural, …}`. */
export const fill = (template: string, values: Record<string, string | number>): string =>
  fillPlurals(template, values).replace(/\{(\w+)\}/g, (match, key: string) => (Object.hasOwn(values, key) ? String(values[key]) : match));

/** The helpers that fill the templates in `Agent44Strings`. */
export const format = {
  version: (s: Agent44Strings, number: string) => fill(s.version, { version: number }),
  fromWorkspace: (s: Agent44Strings, name: string) => fill(s.fromWorkspace, { name }),
  aiAnswersNow: (s: Agent44Strings, name: string) => fill(s.aiAnswersRightAway, { name }),
  conversationWith: (s: Agent44Strings, name: string) => (name.trim() === '' ? s.support : fill(s.conversationWith, { name: name.trim() })),
  articleCount: (s: Agent44Strings, n: number) => (n === 1 && !/\{n,\s*plural,/.test(s.articleCount) ? s.articleCountOne : fill(s.articleCount, { n })),
  unreadConversations: (s: Agent44Strings, n: number) => fill(s.unreadConversations, { n }),
  incomingMessage: (s: Agent44Strings, name: string, message: string) => fill(s.incomingMessage, { name, message }),
  typing: (s: Agent44Strings, name: string) => fill(s.typing, { name }),
  minutesAgo: (s: Agent44Strings, n: number) => fill(s.minutesAgo, { n }),
  hoursAgo: (s: Agent44Strings, n: number) => fill(s.hoursAgo, { n }),
  monthShort: (s: Agent44Strings, month: number) => {
    if (month < 1 || month > 12) return `${month}`;
    return s.monthsShort[month - 1] ?? defaultStrings.monthsShort[month - 1]!;
  },
  shortDate: (s: Agent44Strings, day: number, month: number, year?: number) =>
    fill(year === undefined ? s.dayMonth : s.dayMonthYear, { day, month: format.monthShort(s, month), year: year ?? '' }),
  ratingStar: (s: Agent44Strings, n: number, total = 5) => fill(s.ratingStar, { n, total }),
  emailCaptureSaved: (s: Agent44Strings, email: string, confirmed: boolean) =>
    fill(confirmed ? s.emailCaptureSavedConfirmed : s.emailCaptureSaved, { email }),
  surveyScore: (s: Agent44Strings, n: number, total: number) => fill(s.surveyScore, { n, total }),
  playVideo: (s: Agent44Strings, provider: string) => fill(s.playVideo, { provider }),
  citation: (s: Agent44Strings, n: number, title?: string) =>
    title === undefined ? fill(s.citation, { n }) : fill(s.citationWithTitle, { n, title }),
  changelogLabel: (s: Agent44Strings, label: string) =>
    label === 'new' ? s.labelNew : label === 'improved' ? s.labelImproved : label === 'fixed' ? s.labelFixed : label,
};

/** "now", "2m", "3h", "Yesterday", "12 Mar", in `s`' words. */
export function shortTime(time: Date, s: Agent44Strings, now: Date = new Date()): string {
  const diffMs = now.getTime() - time.getTime();
  const minutes = Math.floor(diffMs / 60_000);
  const hours = Math.floor(diffMs / 3_600_000);
  const days = Math.floor(diffMs / 86_400_000);
  if (minutes < 1) return s.justNow;
  if (hours < 1) return format.minutesAgo(s, minutes);
  if (days < 1 && time.getDate() === now.getDate()) return format.hoursAgo(s, hours);
  if (days < 2) return s.yesterday;
  return format.shortDate(s, time.getDate(), time.getMonth() + 1, time.getFullYear() === now.getFullYear() ? undefined : time.getFullYear());
}

const emoji =
  /[\u{1F000}-\u{1FAFF}\u{2300}-\u{23FF}\u{2600}-\u{27BF}\u{2B00}-\u{2BFF}\u{FE0F}\u{200D}\u{20E3}\u{E0020}-\u{E007F}]/gu;

/** The workspace's greeting without emoji, ending in "!" where the emoji ended it: "Hi there 👋" is "Hi there!". */
export function plainGreeting(greeting: string, s: Agent44Strings): string {
  const text = greeting
    .replace(emoji, '')
    .replace(/\s+/g, ' ')
    .replace(/ ([.,!?…:;])/g, '$1')
    .trim();
  if (text === '') return s.homeGreeting;
  return /[.!?…。！？]$/.test(text) ? text : `${text}!`;
}

/** Whether the greeting gets the waving hand: it had 👋, or there's none and `homeGreeting` stands in ("Hi there 👋" is the default). */
export function greetingWaves(greeting: string): boolean {
  return greeting.includes('\u{1F44B}') || greeting.replace(emoji, '').trim() === '';
}

const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

let timeFormat: { format(d: Date): string } | null | undefined;

/** A message's time of day in the device's own format ("14:05", "2:05 PM"); 24-hour where the engine has no `Intl`. */
export function clockTime(time: Date): string {
  if (timeFormat === undefined) {
    try {
      timeFormat = typeof Intl !== 'undefined' ? new Intl.DateTimeFormat(undefined, { hour: 'numeric', minute: '2-digit' }) : null;
    } catch {
      timeFormat = null;
    }
  }
  if (timeFormat) {
    try {
      return timeFormat.format(time);
    } catch {
      // fall through
    }
  }
  return `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`;
}

/** "Today", "Yesterday" or the date, over a day's first message in the chat. */
export function dayLabel(day: Date, s: Agent44Strings, now: Date = new Date()): string {
  if (sameDay(day, now)) return s.today;
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(day, yesterday)) return s.yesterday;
  return format.shortDate(s, day.getDate(), day.getMonth() + 1, day.getFullYear() === now.getFullYear() ? undefined : day.getFullYear());
}

/** Whether two times fall on the same local day. */
export const isSameDay = sameDay;
