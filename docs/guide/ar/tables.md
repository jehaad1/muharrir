# الجداول

الجداول موجودة في `blocks` و`document`. يستطيع الناس تغيير حجم الأعمدة، ونقل الصفوف، وتلوين الخلايا ودمجها، ولصق جدول من برنامج جداول.

<!-- demo: tables -->

## التشغيل

```tsx
import { Editor } from "@muharrir/react";

<Editor preset="blocks" />;
```

اكتب `/table` لإدراج جدول. وفي `article` أضف `features={{ table: true }}`.

## ما يستطيعه الناس

- ضع المؤشر على جدول واضغط مقبض صف أو عمود. يحدد السطر كله ويفتح قائمة.
- اسحب المقبض لنقل الصف أو العمود. ويلغي `Esc` النقل.
- اضغط "+" عند الحافة لإضافة سطر واحد، أو اسحبها لإضافة عدة أسطر.
- اسحب حافة العمود لتغيير عرضه.
- حدد خلايا بالسحب ثم ادمجها من شريط الأدوات.
- ينتقل `Tab` إلى الخلية التالية، ويضيف صفا بعد الأخيرة.

على شاشة اللمس تختفي المقابض، وتجد نفس الإجراءات في شريط الأدوات.

## اختر المسموح

```tsx
import { Editor } from "@muharrir/react";

<Editor
  preset="blocks"
  features={{ table: { reorder: false, colors: false, minColumnWidth: 80, maxCells: 2000 } }}
/>;
```

الخيارات `grips` و`reorder` و`addHandles` و`colors` كلها تعمل حتى توقفها. والجدول الذي تزيد خلاياه على `maxCells` يرفض عند الإدراج أو اللصق. الحد الافتراضي 5,000.

## من الكود

<!-- host:
import type { MuharrirEditor } from "@muharrir/core";
declare const editor: MuharrirEditor;
-->
```ts
editor.commands.insertTable({ rows: 4, cols: 3, withHeaderRow: true });
editor.commands.addRowAfter();
editor.commands.setCellAttribute("background", "green-bg");
editor.commands.sortTable();
```

تعمل هذه على الخلية التي فيها المؤشر، وكل واحدة خطوة تراجع واحدة.

## الجداول في الصيغ الأخرى

يحتفظ Markdown بالجداول البسيطة. أما الخلايا المدمجة والألوان فلا يتسع لها، ويذكر التقرير ذلك. ولملفات Excel وCSV راجع [الاستيراد والتصدير](import-export.md).

في الجدول نص وكتل أخرى، وليس فيه جدول آخر. إذا احتجت أعمدة لها أنواع أو تصفية أو لوحة، فاستخدم [قاعدة بيانات](databases.md).
