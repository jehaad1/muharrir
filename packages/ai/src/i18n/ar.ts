import type { AIMessages } from "./index.ts";

/** Arabic messages of the AI panels. */
export const arMessages: AIMessages = {
  "ai.more": "المزيد",
  "ai.copied": "تم النسخ",
  "ai.errorCut": "انقطعت الإجابة قبل نهايتها.",
  "ai.log.read": "قراءة الصفحة",
  "ai.log.search": "البحث عن «{query}»",
  "ai.log.insert":
    "{count, plural, one {كتابة كتلة واحدة} two {كتابة كتلتين} few {كتابة # كتل} many {كتابة # كتلة} other {كتابة # كتلة}}",
  "ai.log.update": "تعديل كتلة",
  "ai.log.replace": "استبدال «{find}»",
  "ai.log.delete":
    "{count, plural, one {حذف كتلة واحدة} two {حذف كتلتين} few {حذف # كتل} many {حذف # كتلة} other {حذف # كتلة}}",
  "ai.log.move":
    "{count, plural, one {نقل كتلة واحدة} two {نقل كتلتين} few {نقل # كتل} many {نقل # كتلة} other {نقل # كتلة}}",
  "ai.log.turn":
    "{count, plural, one {تغيير نوع كتلة واحدة} two {تغيير نوع كتلتين} few {تغيير نوع # كتل} many {تغيير نوع # كتلة} other {تغيير نوع # كتلة}}",
  "ai.log.comment": "إضافة تعليق",
  "ai.log.failed": "{step}: لم ينجح",
  "ai.log.refused": "{step}: غير مسموح",
};
