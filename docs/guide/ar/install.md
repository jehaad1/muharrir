# التثبيت

محرر (Muharrir) غير منشور على npm حتى الآن. اليوم تبني الحزم من المستودع وتثبّت الملفات في تطبيقك، وهذا يحتاج بضعة أوامر.

## ما تحتاجه

- Node 22.18 أو أحدث للبناء. ويمكن لتطبيقك أن يعمل على Node 20.
- npm 10 أو أحدث. المستودع يعمل مع npm فقط، أما تطبيقك فاستخدم فيه أي مدير حزم.
- React 18.3 أو 19 في تطبيقك.

## 1. ابن الحزم

```sh
git clone https://github.com/jehaad1/muharrir
cd muharrir
npm ci
npm run pack:all
```

يبني هذا كل الحزم ويكتب ملف `.tgz` لكل واحدة في المجلد `.packs`.

## 2. ثبّتها في تطبيقك

انسخ الملفات التي تحتاجها إلى تطبيقك، في مجلد اسمه `vendor` مثلا، حتى تصل إلى كل الفريق وإلى خادم البناء:

```sh
mkdir -p vendor
cp ../muharrir/.packs/muharrir-{core,react,styles}-*.tgz vendor/
npm install ./vendor/muharrir-core-*.tgz ./vendor/muharrir-react-*.tgz ./vendor/muharrir-styles-*.tgz
```

ثبّت الحزم في أمر واحد. كل واحدة تعتمد على الأخرى، وإذا نقصت واحدة سيبحث عنها npm في السجل العام.

هذه الحزم اختيارية، وتضيف ملفاتها بنفس الطريقة:

| الحزمة | ما تضيفه |
| --- | --- |
| `@muharrir/collab` | التحرير المشترك عبر Yjs أو خادمك |
| `@muharrir/ai` | المساعد والوكلاء |
| `@muharrir/database` | كتل قواعد البيانات |
| `@muharrir/export` | Word وExcel وCSV |
| `@muharrir/expo` | المحرر داخل تطبيق Expo |
| `@muharrir/testing` | أدوات لاختباراتك |

## 3. جرّبه

```tsx
"use client";
import "@muharrir/styles/muharrir.css";
import { Editor } from "@muharrir/react";

export const Notes = () => <Editor preset="blocks" />;
```

أكمل من [البداية](start.md).

## التحديث

اسحب آخر نسخة من المستودع، وشغّل `npm ci` و`npm run pack:all` من جديد، ثم ثبّت الملفات الجديدة. [سجل التغييرات](https://github.com/jehaad1/muharrir/blob/main/CHANGELOG.md) يذكر الجديد. لكل الحزم رقم إصدار واحد، فحدّثها معا.

## إذا حدثت مشكلة

| ما تراه | ما تفعله |
| --- | --- |
| لا يجد npm الحزمة `@muharrir/core` | ثبّت كل الملفات التي تستخدمها في أمر واحد |
| `Cannot read properties of null (reading 'edgesOut')` | يتوقف npm 10 هكذا عند تثبيت `vitest` 4. استخدم npm 11 |
| المحرر بلا أنماط | استورد `@muharrir/styles/muharrir.css` مرة واحدة. راجع [حل المشكلات](troubleshooting.md) |
| الكود القديم باق بعد التحديث | احذف الملفات القديمة من `vendor` وثبّت من جديد |

لتتأكد من أن الحزم تثبت في تطبيق نظيف، شغّل `npm run smoke:install` داخل المستودع. يحتاج اتصالا بالشبكة.

## العمل على المحرر نفسه

شغّل `npm run dev` داخل المستودع لفتح صفحة التجربة. وفي [CONTRIBUTING.md](https://github.com/jehaad1/muharrir/blob/main/CONTRIBUTING.md) بقية التفاصيل.
