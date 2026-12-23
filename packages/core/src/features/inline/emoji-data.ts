/** One built-in emoji: canonical shortcode, glyph, name in Arabic, extra search words (English + Arabic). */
export interface EmojiEntry {
  readonly name: string;
  readonly char: string;
  /** What it is called in Arabic (see {@link emojiLabel}). */
  readonly ar?: string;
  readonly words: readonly string[];
}

const e = (name: string, char: string, ar: string, ...words: string[]): EmojiEntry => ({
  name,
  char,
  ar,
  words,
});

/**
 * A small built-in catalogue (the full Unicode set is a lazy host option — it would be ~80 KB eager, `docs/internals/profiles.md`).
 * Arabic search words make `:ابتسامة:` work.
 */
// module-state-ok: immutable catalogue
export const EMOJI: readonly EmojiEntry[] = [
  e("smile", "😄", "ابتسامة", "happy", "سعيد"),
  e("grin", "😁", "ضحكة واسعة", "teeth", "ضحكة"),
  e("joy", "😂", "دموع الفرح", "laugh", "lol", "ضحك"),
  e("smiley", "😃", "وجه سعيد", "happy"),
  e("wink", "😉", "غمزة"),
  e("blush", "😊", "خجل"),
  e("heart_eyes", "😍", "عيون محبة", "love", "حب"),
  e("kissing_heart", "😘", "قبلة", "kiss"),
  e("sunglasses", "😎", "نظارة شمسية", "cool", "رائع"),
  e("thinking", "🤔", "تفكير", "hmm"),
  e("neutral_face", "😐", "وجه محايد", "meh"),
  e("unamused", "😒", "تململ"),
  e("cry", "😢", "بكاء", "sad", "حزين"),
  e("sob", "😭", "بكاء شديد", "بكاء"),
  e("angry", "😠", "غضب", "mad"),
  e("scream", "😱", "صرخة", "shock", "صدمة"),
  e("sleeping", "😴", "نوم", "tired"),
  e("sweat_smile", "😅", "ضحكة محرجة"),
  e("innocent", "😇", "بريء", "angel"),
  e("rofl", "🤣", "ضحك شديد", "laughing"),
  e("slightly_smiling_face", "🙂", "ابتسامة خفيفة", "ابتسامة"),
  e("upside_down_face", "🙃", "وجه مقلوب"),
  e("relieved", "😌", "ارتياح"),
  e("pensive", "😔", "شرود"),
  e("confused", "😕", "حيرة"),
  e("worried", "😟", "قلق"),
  e("zany_face", "🤪", "وجه مجنون", "crazy"),
  e("star_struck", "🤩", "انبهار", "wow"),
  e("partying_face", "🥳", "وجه محتفل", "party", "حفلة"),
  e("pleading_face", "🥺", "رجاء"),
  e("exploding_head", "🤯", "ذهول", "mind blown"),
  e("thumbsup", "👍", "إعجاب", "+1", "like", "yes", "ok", "موافق"),
  e("thumbsdown", "👎", "عدم إعجاب", "-1", "dislike", "no", "رفض"),
  e("clap", "👏", "تصفيق", "applause"),
  e("pray", "🙏", "دعاء", "thanks", "please", "شكرا"),
  e("wave", "👋", "تلويح", "hello", "bye", "مرحبا"),
  e("raised_hands", "🙌", "يدان مرفوعتان", "hooray"),
  e("muscle", "💪", "عضلة", "strong", "قوة"),
  e("ok_hand", "👌", "تمام", "perfect"),
  e("v", "✌️", "علامة النصر", "peace", "victory", "سلام"),
  e("point_right", "👉", "إشارة لليمين", "right"),
  e("point_left", "👈", "إشارة لليسار", "left"),
  e("point_up", "☝️", "إشارة للأعلى"),
  e("eyes", "👀", "عينان", "look", "see", "عيون"),
  e("brain", "🧠", "دماغ", "mind", "عقل"),
  e("heart", "❤️", "قلب", "love", "red heart", "حب"),
  e("orange_heart", "🧡", "قلب برتقالي"),
  e("yellow_heart", "💛", "قلب أصفر"),
  e("green_heart", "💚", "قلب أخضر"),
  e("blue_heart", "💙", "قلب أزرق"),
  e("purple_heart", "💜", "قلب بنفسجي"),
  e("broken_heart", "💔", "قلب مكسور"),
  e("sparkling_heart", "💖", "قلب لامع"),
  e("fire", "🔥", "نار", "hot", "lit"),
  e("sparkles", "✨", "بريق", "magic", "new", "لمعان"),
  e("star", "⭐", "نجمة", "favorite"),
  e("zap", "⚡", "برق", "lightning", "fast"),
  e("boom", "💥", "انفجار", "collision"),
  e("tada", "🎉", "احتفال", "party", "celebrate", "congrats", "مبروك"),
  e("gift", "🎁", "هدية", "present"),
  e("trophy", "🏆", "كأس", "win"),
  e("rocket", "🚀", "صاروخ", "launch", "ship"),
  e("100", "💯", "مئة من مئة", "hundred", "perfect"),
  e("white_check_mark", "✅", "تم", "done", "check"),
  e("heavy_check_mark", "✔️", "علامة صح", "tick"),
  e("x", "❌", "خطأ", "cross", "wrong"),
  e("warning", "⚠️", "تحذير", "caution"),
  e("question", "❓", "سؤال"),
  e("exclamation", "❗", "تعجب", "important", "مهم"),
  e("bulb", "💡", "فكرة", "idea"),
  e("memo", "📝", "ملاحظة", "note", "write"),
  e("book", "📖", "كتاب", "read"),
  e("books", "📚", "كتب", "library"),
  e("calendar", "📅", "تقويم", "date"),
  e("clock", "🕐", "ساعة", "time"),
  e("hourglass", "⏳", "ساعة رملية", "wait"),
  e("bell", "🔔", "جرس", "notification"),
  e("lock", "🔒", "قفل", "secure"),
  e("key", "🔑", "مفتاح"),
  e("link", "🔗", "رابط", "chain"),
  e("pushpin", "📌", "دبوس", "pin", "تثبيت"),
  e("paperclip", "📎", "مشبك ورق", "attach", "مرفق"),
  e("mag", "🔍", "عدسة بحث", "search", "بحث"),
  e("hammer", "🔨", "مطرقة", "build"),
  e("wrench", "🔧", "مفتاح ربط", "fix", "tool"),
  e("gear", "⚙️", "ترس", "settings", "إعدادات"),
  e("bug", "🐛", "حشرة", "defect", "خلل"),
  e("computer", "💻", "حاسوب", "laptop"),
  e("phone", "📱", "هاتف", "mobile"),
  e("email", "📧", "بريد", "mail"),
  e("chart_with_upwards_trend", "📈", "منحنى صاعد", "growth", "up"),
  e("chart_with_downwards_trend", "📉", "منحنى هابط", "down"),
  e("moneybag", "💰", "كيس نقود", "money", "مال"),
  e("sun", "☀️", "شمس", "sunny"),
  e("moon", "🌙", "هلال", "night", "قمر"),
  e("cloud", "☁️", "سحابة"),
  e("rainbow", "🌈", "قوس قزح"),
  e("snowflake", "❄️", "ندفة ثلج", "cold", "ثلج"),
  e("tree", "🌳", "شجرة"),
  e("rose", "🌹", "وردة", "flower"),
  e("coffee", "☕", "قهوة", "tea"),
  e("pizza", "🍕", "بيتزا"),
  e("cake", "🍰", "كعكة", "birthday"),
  e("apple", "🍎", "تفاحة"),
  e("dog", "🐶", "كلب"),
  e("cat", "🐱", "قطة"),
  e("palm_tree", "🌴", "نخلة"),
  e("earth_africa", "🌍", "كرة أرضية", "world", "globe", "عالم"),
  e("house", "🏠", "بيت", "home"),
  e("car", "🚗", "سيارة"),
  e("airplane", "✈️", "طائرة", "travel"),
  e("flag_white", "🏳️", "راية بيضاء"),
  e("eyes_roll", "🙄", "تقليب العينين", "eyeroll"),
  e("shrug", "🤷", "لا أدري", "idk"),
  e("facepalm", "🤦", "يد على الوجه"),
  e("handshake", "🤝", "مصافحة", "deal", "agreement"),
  e("crown", "👑", "تاج", "king", "queen"),
  e("skull", "💀", "جمجمة", "dead"),
  e("ghost", "👻", "شبح"),
  e("robot", "🤖", "روبوت", "bot"),
  e("sparkle", "❇️", "لمعة"),
  e("arrow_right", "➡️", "سهم لليمين", "next", "سهم"),
  e("arrow_left", "⬅️", "سهم لليسار", "back"),
  e("arrow_up", "⬆️", "سهم للأعلى"),
  e("arrow_down", "⬇️", "سهم للأسفل"),
  e("recycle", "♻️", "إعادة تدوير"),
  e("infinity", "♾️", "لا نهاية"),
];

// module-state-ok: derived immutable index
const BY_NAME: ReadonlyMap<string, EmojiEntry> = new Map(EMOJI.map((x) => [x.name, x]));

/** Look an emoji up by its canonical shortcode. */
export const emojiByName = (name: string): EmojiEntry | undefined => BY_NAME.get(name);

/**
 * What an emoji is called in `lang`: its Arabic name in an Arabic editor, else its shortcode in words.
 *
 * @example
 * emojiLabel(entry, "ar"); // "قلب مكسور"
 * emojiLabel(entry, "en"); // "broken heart"
 * @since 1.0.0
 */
export const emojiLabel = (entry: EmojiEntry, lang: string): string =>
  (lang.startsWith("ar") ? entry.ar : undefined) ?? entry.name.replaceAll("_", " ");

/** Text as it is compared: case, harakat, hamza seats, tatweel and the ه/ة, ى/ي pairs people mix up are one. */
const fold = (text: string): string =>
  text
    .normalize("NFKD")
    .replace(/[\p{M}\u0640]/gu, "")
    .replaceAll("ة", "ه")
    .replaceAll("ى", "ي")
    .toLowerCase();

/** Rank emoji for a typed query (prefix of a name, English or Arabic > prefix of a word > substring). */
export function searchEmoji(
  query: string,
  limit = 8,
  catalog: readonly EmojiEntry[] = EMOJI,
): readonly EmojiEntry[] {
  const q = fold(query.trim());
  if (q === "") return catalog.slice(0, limit);
  const ranked: { entry: EmojiEntry; rank: number }[] = [];
  for (const entry of catalog) {
    const names = [entry.name, fold(entry.ar ?? "")];
    const all = [...names, ...entry.words.map(fold)];
    let rank = -1;
    if (names.some((n) => n === q)) rank = 0;
    else if (names.some((n) => n.startsWith(q))) rank = 1;
    else if (all.some((w) => w.startsWith(q))) rank = 2;
    else if (all.some((w) => w.includes(q))) rank = 3;
    if (rank >= 0) ranked.push({ entry, rank });
  }
  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, limit)
    .map((r) => r.entry);
}
