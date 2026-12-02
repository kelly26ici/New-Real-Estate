import type { workspace as En } from "../en/workspace";

export const workspace: typeof En = {
  eyebrow: "مكتب الاستحواذ",
  title: "وحدة تحكم المشغّل",
  intro: "خط الاستحواذ كما يعمل المشغّل عليه: تنتقل البطاقات بين المراحل، وكل تغيير يُدوَّن.",
  ops: {
    paletteButton: "الأوامر",
  },
  palette: {
    label: "أوامر الوحدة",
  },
  board: {
    emptyColumn: "لا يوجد شيء هنا بعد.",
    moveTo: "انقل هذا العميل إلى",
    loading: "جارٍ تحميل خط الاستحواذ…",
    errorTitle: "لم نتمكن من تحميل خط الاستحواذ",
    errorHint: "لم يستجب خادم خط الاستحواذ. ما يظهر هنا ليس نتيجة.",
    signedOutTitle: "سجّل الدخول لعرض خط الاستحواذ",
    signedOutHint: "العميل بيانات تواصل شخصية، لذا يحتاج اللوح إلى جلسة العمل.",
  },
  stages: {
    new: "جديد",
    contacted: "تم التواصل",
    qualified: "مؤهَّل",
    offer: "عرض",
    closed: "مغلق",
  },
  feed: {
    title: "النشاط",
    count: "{n} سجلات",
    empty: "لم يتم تسجيل أي تغيير بعد.",
    captured: "تم تسجيل {name}",
    move: "تم نقل {name} إلى {stage}",
    errorTitle: "لم نتمكن من قراءة النشاط",
    errorHint: "لم يستجب خادم خط الاستحواذ. ما يظهر هنا ليس نتيجة.",
    incomplete: "لم نتمكن من قراءة سجلات {names}.",
    loading: "جارٍ قراءة النشاط…",
  },
  actions: {
    refresh: "تحديث خط الاستحواذ",
  },
};