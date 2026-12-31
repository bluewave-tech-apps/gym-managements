import type { BilingualNamespace } from "@/lib/i18n/types";

const en = {
  // Shared tour chrome
  "members.tour.guideButton": "Guide",
  "members.tour.startCurrent": "Tour this page",
  "members.tour.quickTours": "Quick module tours",
  "members.tour.resetAll": "Reset onboarding",
  "members.tour.resetToast": "Members onboarding tours have been reset.",
  "members.tour.next": "Next",
  "members.tour.prev": "Previous",
  "members.tour.done": "Done",
  "members.tour.skip": "Skip",
  "members.tour.close": "Close guide",
  "members.tour.progress": "{current} of {total}",
  "members.tour.dontShowAgain": "Don't show automatically again",

  // Quick tour menu labels
  "members.tour.link.directory": "Members Directory",
  "members.tour.link.dashboard": "Members Dashboard",
  "members.tour.link.register": "Register Member",
  "members.tour.link.tags": "Member Tags",
  "members.tour.link.duplicates": "Duplicate Resolution",
  "members.tour.link.import": "Bulk Import",
  "members.tour.link.settings": "Members Settings",

  // 1. Directory (/members)
  "members.tour.dir.intro.title": "Welcome to the Members Hub",
  "members.tour.dir.intro.desc":
    "Manage every gym member from one fast, permission-safe directory — search profiles, filter by subscription health, resolve duplicates, and export reports.",
  "members.tour.dir.actions.title": "Module Quick Actions",
  "members.tour.dir.actions.desc":
    "Jump straight to analytics, tags, duplicate merging, bulk CSV/Excel import, filtered export, or module settings based on your role permissions.",
  "members.tour.dir.search.title": "Instant Multi-Field Search",
  "members.tour.dir.search.desc":
    "Search by member code, full name, phone number, email, or national ID. Results refresh automatically as you type.",
  "members.tour.dir.search.hint": "Try typing a name or code in the <b>Search</b> box — or click Next.",
  "members.tour.dir.filters.title": "Smart Segment Filters",
  "members.tour.dir.filters.desc":
    "Narrow the directory by lifecycle status, registration branch, gender, or custom member tags to build targeted lists.",
  "members.tour.dir.subFilters.title": "Subscription Health Chips",
  "members.tour.dir.subFilters.desc":
    "Filter members in one click by active, frozen, expired, scheduled, or no subscription without leaving the directory.",
  "members.tour.dir.table.title": "Sortable Member Directory",
  "members.tour.dir.table.desc":
    "Click column headers to sort, open full member profiles, or jump directly to edit. Badge colors mirror each member's status and tags.",
  "members.tour.dir.register.title": "Register a New Member",
  "members.tour.dir.register.desc":
    "Launch the guided 5-step registration wizard with automatic duplicate detection, guardian support, consents, and instant QR issuance.",
  "members.tour.dir.finishCta": "Explore Dashboard",

  // 2. Dashboard (/members/dashboard)
  "members.tour.dash.intro.title": "Members Analytics Overview",
  "members.tour.dash.intro.desc":
    "Monitor member growth, branch distribution, and expiring compliance documents in real time.",
  "members.tour.dash.kpis.title": "Key Performance Indicators",
  "members.tour.dash.kpis.desc":
    "Track total profiles, active members, new joins this month, and suspended/blocked or document-expiry alerts at a glance.",
  "members.tour.dash.branches.title": "Distribution by Branch",
  "members.tour.dash.branches.desc":
    "Compare member counts and relative share across every branch you have access to.",
  "members.tour.dash.statuses.title": "Lifecycle Status Breakdown",
  "members.tour.dash.statuses.desc":
    "See exact counts for active, pending, inactive, suspended, blocked, and archived members.",
  "members.tour.dash.actions.title": "Quick Navigation",
  "members.tour.dash.actions.desc":
    "Return to the full directory or start registering a new member right from the dashboard.",

  // 3. Profile (/members/$memberId)
  "members.tour.profile.intro.title": "360° Member Profile",
  "members.tour.profile.intro.desc":
    "Everything about a member lives here — identity, QR access credentials, subscriptions, attendance, notes, documents, and audit history.",
  "members.tour.profile.actions.title": "Profile Actions & QR Access",
  "members.tour.profile.actions.desc":
    "Issue or rotate the member's QR pass, change lifecycle status with reason logging, or edit core details.",
  "members.tour.profile.summary.title": "Identity & Quick Status",
  "members.tour.profile.summary.desc":
    "Upload a profile photo, review active subscription and account badges, assign color-coded tags, or refresh live data.",
  "members.tour.profile.tabs.title": "Organized Profile Tabs",
  "members.tour.profile.tabs.desc":
    "Switch across contacts, addresses, guardians, medical records, documents, consents, memberships, attendance, QR credentials, payments, and timeline. Sensitive tabs appear only when permitted.",
  "members.tour.profile.overview.title": "At-a-Glance Overview",
  "members.tour.profile.overview.desc":
    "Verify member code, registration branch, current membership snapshot, and recent activity before taking action.",

  // 4. Register (/members/new)
  "members.tour.register.intro.title": "5-Step Registration Wizard",
  "members.tour.register.intro.desc":
    "Enroll members smoothly with built-in duplicate checks, minor guardian policies, required consents, and optional QR card issuance.",
  "members.tour.register.stepper.title": "Guided Progress Stepper",
  "members.tour.register.stepper.desc":
    "Follow Personal Info, Contacts, Address & Emergency, Documents & Consents, and final Review & Create.",
  "members.tour.register.form.title": "Step Form & Smart Validation",
  "members.tour.register.form.desc":
    "Required fields adapt automatically to your organization's Membership Settings, including national ID, date of birth, and guardian rules.",
  "members.tour.register.footer.title": "Duplicate Safety & Navigation",
  "members.tour.register.footer.desc":
    "Move back to edit anytime. Before creation, the wizard scans for possible duplicate members so your database stays clean.",

  // 5. Edit (/members/$memberId/edit)
  "members.tour.edit.intro.title": "Update Member Safely",
  "members.tour.edit.intro.desc":
    "Keep contact details, national ID, branch info, and emergency contacts accurate without losing audit history.",
  "members.tour.edit.form.title": "Editable Profile Fields",
  "members.tour.edit.form.desc":
    "Update details cleanly. If your changes match another existing member, you'll receive a duplicate warning before saving.",
  "members.tour.edit.actions.title": "Cancel or Return",
  "members.tour.edit.actions.desc":
    "Discard changes and jump back to the member's full profile whenever needed.",

  // 6. Tags (/members/tags)
  "members.tour.tags.intro.title": "Organize with Member Tags",
  "members.tour.tags.intro.desc":
    "Create reusable color-coded bilingual tags (like VIP, Corporate, or PT Focus) to filter and segment members faster.",
  "members.tour.tags.create.title": "Create a Bilingual Tag",
  "members.tour.tags.create.desc":
    "Set a short code, both English and Arabic labels, and a high-contrast color badge.",
  "members.tour.tags.list.title": "Configured Tags Library",
  "members.tour.tags.list.desc":
    "Review all active tags and see how many members currently carry each label.",

  // 7. Duplicates (/members/duplicates)
  "members.tour.dup.intro.title": "Keep Your Directory Clean",
  "members.tour.dup.intro.desc":
    "Automatically detect matching phone numbers, emails, or national IDs and merge records safely in a single transaction.",
  "members.tour.dup.list.title": "Matched Duplicate Groups",
  "members.tour.dup.list.desc":
    "Compare subscriptions, payments, and attendance counts side by side, then click Review & Merge to preserve the right master profile.",

  // 8. Import (/members/import)
  "members.tour.import.intro.title": "Bulk CSV & Excel Import",
  "members.tour.import.intro.desc":
    "Bring existing member lists online in minutes with automatic column mapping, preview rows, and duplicate skipping.",
  "members.tour.import.upload.title": "Upload & Map Columns",
  "members.tour.import.upload.desc":
    "Drop a .csv or .xlsx file, verify how spreadsheet columns map to member fields, choose the default branch, and run the import.",
  "members.tour.import.history.title": "Recent Import Jobs",
  "members.tour.import.history.desc":
    "Audit past imports, including imported, skipped, and failed row counts for full traceability.",

  // 9. Settings (/members/settings)
  "members.tour.settings.intro.title": "Configure Membership Rules",
  "members.tour.settings.intro.desc":
    "Tailor member code formatting, required fields, privacy consents, and module feature toggles for your organization.",
  "members.tour.settings.identity.title": "Identity & Code Formatting",
  "members.tour.settings.identity.desc":
    "Control auto-generated member codes, prefix/template syntax, minor age thresholds, and mandatory identity documents.",
  "members.tour.settings.policies.title": "Policies & Feature Flags",
  "members.tour.settings.policies.desc":
    "Enable or disable duplicate detection, shared phone warnings, medical profiles, tags, notes, import/export, and record merging.",
  "members.tour.settings.save.title": "Save Configuration",
  "members.tour.settings.save.desc":
    "Changes are validated before saving and immediately guide registration forms and directory tools.",
};

const ar: Record<keyof typeof en, string> = {
  // Shared tour chrome
  "members.tour.guideButton": "جولة تعريفية",
  "members.tour.startCurrent": "ابدأ جولة هذه الصفحة",
  "members.tour.quickTours": "جولات سريعة للوحدة",
  "members.tour.resetAll": "إعادة تشغيل الجولات",
  "members.tour.resetToast": "تمت إعادة تعيين جولات وحدة الأعضاء بنجاح.",
  "members.tour.next": "التالي",
  "members.tour.prev": "السابق",
  "members.tour.done": "إنهاء",
  "members.tour.skip": "تخطي",
  "members.tour.close": "إغلاق الدليل",
  "members.tour.progress": "{current} من {total}",
  "members.tour.dontShowAgain": "لا تُظهر الجولة تلقائيًا مرة أخرى",

  // Quick tour menu labels
  "members.tour.link.directory": "دليل الأعضاء",
  "members.tour.link.dashboard": "لوحة الأعضاء",
  "members.tour.link.register": "تسجيل عضو جديد",
  "members.tour.link.tags": "وسوم الأعضاء",
  "members.tour.link.duplicates": "حل التكرارات",
  "members.tour.link.import": "الاستيراد الجماعي",
  "members.tour.link.settings": "إعدادات الأعضاء",

  // 1. Directory (/members)
  "members.tour.dir.intro.title": "مرحبًا بك في مركز الأعضاء",
  "members.tour.dir.intro.desc":
    "أدِر جميع أعضاء النادي من دليل واحد سريع ومحمي بالصلاحيات — ابحث عن الملفات، صفِّ حسب حالة الاشتراك، ادمج التكرارات، وصدّر التقارير.",
  "members.tour.dir.actions.title": "الإجراءات السريعة للوحدة",
  "members.tour.dir.actions.desc":
    "انتقل مباشرة إلى لوحة المؤشرات أو الوسوم أو حل التكرارات أو الاستيراد الجماعي أو التصدير أو الإعدادات حسب صلاحيات حسابك.",
  "members.tour.dir.search.title": "بحث فوري متعدد الحقول",
  "members.tour.dir.search.desc":
    "ابحث بكود العضو أو الاسم الكامل أو رقم الهاتف أو البريد الإلكتروني أو الرقم القومي، وتُحدّث النتائج تلقائيًا أثناء الكتابة.",
  "members.tour.dir.search.hint": "جرّب كتابة اسم أو كود في حقل <b>البحث</b> — أو اضغط التالي.",
  "members.tour.dir.filters.title": "فلاتر تصنيف ذكية",
  "members.tour.dir.filters.desc":
    "ضيّق نتائج الدليل حسب حالة العضوية أو فرع التسجيل أو النوع أو الوسوم المخصصة للوصول السريع.",
  "members.tour.dir.subFilters.title": "أزرار حالة الاشتراك",
  "members.tour.dir.subFilters.desc":
    "صفِّ الأعضاء بنقرة واحدة حسب الاشتراك النشط أو المجمّد أو المنتهي أو المجدول أو بدون اشتراك.",
  "members.tour.dir.table.title": "جدول الأعضاء القابل للفرز",
  "members.tour.dir.table.desc":
    "اضغط على عناوين الأعمدة للفرز، وافتح ملف العضو الكامل أو انتقل للتعديل مباشرة. توضح الشارات حالة العضو ووسومه.",
  "members.tour.dir.register.title": "تسجيل عضو جديد",
  "members.tour.dir.register.desc":
    "ابدأ معالج التسجيل المكون من 5 خطوات مع اكتشاف التكرار التلقائي ودعم ولي الأمر والموافقات وإصدار بطاقة QR فورًا.",
  "members.tour.dir.finishCta": "استكشف لوحة الأعضاء",

  // 2. Dashboard (/members/dashboard)
  "members.tour.dash.intro.title": "نظرة عامة على تحليلات الأعضاء",
  "members.tour.dash.intro.desc":
    "تابع نمو الأعضاء وتوزيعهم على الفروع وتنبيهات انتهاء صلاحية المستندات لحظيًا.",
  "members.tour.dash.kpis.title": "مؤشرات الأداء الرئيسية",
  "members.tour.dash.kpis.desc":
    "راقب إجمالي الملفات والأعضاء النشطين والمنضمين هذا الشهر وحالات الإيقاف أو المستندات القريبة من الانتهاء.",
  "members.tour.dash.branches.title": "التوزيع حسب الفرع",
  "members.tour.dash.branches.desc":
    "قارن عدد الأعضاء والنسبة المئوية لكل فرع متاح ضمن نطاق صلاحياتك.",
  "members.tour.dash.statuses.title": "تفصيل حالات الأعضاء",
  "members.tour.dash.statuses.desc":
    "اعرف الأعداد الدقيقة للأعضاء النشطين وقيد الانتظار وغير النشطين والموقوفين والمحظورين والمؤرشفين.",
  "members.tour.dash.actions.title": "تنقل سريع",
  "members.tour.dash.actions.desc":
    "عُد إلى الدليل الكامل أو ابدأ بتسجيل عضو جديد مباشرة من لوحة المؤشرات.",

  // 3. Profile (/members/$memberId)
  "members.tour.profile.intro.title": "ملف العضو الشامل 360°",
  "members.tour.profile.intro.desc":
    "كل بيانات العضو في مكان واحد — الهوية ورمز QR والاشتراكات والحضور والملاحظات والمستندات وسجل التغييرات.",
  "members.tour.profile.actions.title": "إجراءات الملف ورمز QR",
  "members.tour.profile.actions.desc":
    "أصدر أو جدّد بطاقة الدخول QR، أو غيّر حالة العضوية مع تسجيل السبب، أو عدّل البيانات الأساسية.",
  "members.tour.profile.summary.title": "الهوية والحالة السريعة",
  "members.tour.profile.summary.desc":
    "ارفع الصورة الشخصية وراجع شارات الحالة والاشتراك وأضف الوسوم الملونة أو حدّث البيانات مباشرة.",
  "members.tour.profile.tabs.title": "تبويبات الملف المنظمة",
  "members.tour.profile.tabs.desc":
    "تنقّل بين بيانات الاتصال والعناوين وأولياء الأمور والملف الطبي والمستندات والموافقات والاشتراكات والحضور ورموز QR والمدفوعات. تظهر التبويبات الحساسة حسب الصلاحية فقط.",
  "members.tour.profile.overview.title": "ملخص سريع",
  "members.tour.profile.overview.desc":
    "راجع كود العضو وفرع التسجيل وحالة الاشتراك الحالية وآخر الأنشطة قبل تنفيذ أي إجراء.",

  // 4. Register (/members/new)
  "members.tour.register.intro.title": "معالج التسجيل من 5 خطوات",
  "members.tour.register.intro.desc":
    "سجّل الأعضاء بسلاسة مع فحص التكرار التلقائي وقواعد ولي الأمر للقاصرين والموافقات المطلوبة وإصدار بطاقة QR.",
  "members.tour.register.stepper.title": "شريط مراحل التسجيل",
  "members.tour.register.stepper.desc":
    "اتبع الخطوات بالترتيب: البيانات الشخصية، التواصل، العنوان والطوارئ، المستندات والموافقات، ثم المراجعة والإنشاء.",
  "members.tour.register.form.title": "نموذج الخطوة والتحقق الذكي",
  "members.tour.register.form.desc":
    "تتكيّف الحقول المطلوبة تلقائيًا مع إعدادات العضوية لمنشأتك مثل الرقم القومي وتاريخ الميلاد وشروط ولي الأمر.",
  "members.tour.register.footer.title": "الحماية من التكرار والتنقل",
  "members.tour.register.footer.desc":
    "يمكنك الرجوع للتعديل في أي وقت. قبل الحفظ يتحقق النظام من وجود أعضاء مشابهين للحفاظ على نظافة البيانات.",

  // 5. Edit (/members/$memberId/edit)
  "members.tour.edit.intro.title": "تعديل بيانات العضو بأمان",
  "members.tour.edit.intro.desc":
    "حدّث بيانات التواصل والرقم القومي وبيانات الطوارئ بدقة مع الحفاظ الكامل على سجل التدقيق.",
  "members.tour.edit.form.title": "حقول الملف القابلة للتعديل",
  "members.tour.edit.form.desc":
    "إذا تطابقت تعديلاتك مع عضو آخر موجود، سيظهر لك تحذير تكرار واضح قبل إتمام الحفظ.",
  "members.tour.edit.actions.title": "إلغاء أو رجوع",
  "members.tour.edit.actions.desc":
    "تراجع عن التعديلات وعُد مباشرة إلى ملف العضو الكامل متى شئت.",

  // 6. Tags (/members/tags)
  "members.tour.tags.intro.title": "التنظيم باستخدام وسوم الأعضاء",
  "members.tour.tags.intro.desc":
    "أنشئ وسومًا ملونة ثنائية اللغة (مثل VIP أو الشركات أو التدريب الخاص) لتصفية الأعضاء وتصنيفهم بسرعة.",
  "members.tour.tags.create.title": "إضافة وسم ثنائي اللغة",
  "members.tour.tags.create.desc":
    "حدّد كودًا مختصرًا واسمًا بالإنجليزية وآخر بالعربية ولونًا واضحًا للشارة.",
  "members.tour.tags.list.title": "مكتبة الوسوم الحالية",
  "members.tour.tags.list.desc":
    "راجع جميع الوسوم المفعّلة واعرف عدد الأعضاء المرتبطين بكل وسم.",

  // 7. Duplicates (/members/duplicates)
  "members.tour.dup.intro.title": "حافظ على نظافة دليل الأعضاء",
  "members.tour.dup.intro.desc":
    "اكتشف تلقائيًا تطابقات أرقام الهاتف أو البريد أو الرقم القومي وادمج السجلات المكررة بأمان ضمن معاملة واحدة.",
  "members.tour.dup.list.title": "مجموعات التكرار المكتشفة",
  "members.tour.dup.list.desc":
    "قارن الاشتراكات والمدفوعات والحضور جنبًا إلى جنب، ثم اضغط مراجعة ودمج لاختيار الملف الرئيسي الصحيح.",

  // 8. Import (/members/import)
  "members.tour.import.intro.title": "استيراد جماعي من CSV / Excel",
  "members.tour.import.intro.desc":
    "ارفع قوائم الأعضاء الحالية خلال دقائق مع مطابقة الأعمدة التلقائية ومعاينة الصفوف وتخطي التكرارات.",
  "members.tour.import.upload.title": "رفع الملف ومطابقة الأعمدة",
  "members.tour.import.upload.desc":
    "اختر ملف ‎.csv أو ‎.xlsx، وتحقق من مطابقة الأعمدة لحقول العضو وحدد الفرع الافتراضي ثم ابدأ الاستيراد.",
  "members.tour.import.history.title": "سجل عمليات الاستيراد السابقة",
  "members.tour.import.history.desc":
    "راجع تفاصيل كل عملية استيراد وعدد الصفوف المستوردة والمتخطاة والفاشلة لمتابعة كاملة.",

  // 9. Settings (/members/settings)
  "members.tour.settings.intro.title": "ضبط قواعد وحدة الأعضاء",
  "members.tour.settings.intro.desc":
    "خصّص صيغة كود العضو والحقول الإلزامية وموافقات الخصوصية ومزايا الوحدة بما يناسب منشأتك.",
  "members.tour.settings.identity.title": "الهوية وصيغة ترقيم الأعضاء",
  "members.tour.settings.identity.desc":
    "تحكم في التوليد التلقائي للأكواد والبادئة والقالب والحد الأدنى لسن الرشد والمستندات الإلزامية.",
  "members.tour.settings.policies.title": "السياسات ومفاتيح المزايا",
  "members.tour.settings.policies.desc":
    "فعّل أو عطّل اكتشاف التكرار وتحذيرات الهواتف المشتركة والملف الطبي والوسوم والملاحظات والاستيراد والتصدير والدمج.",
  "members.tour.settings.save.title": "حفظ الإعدادات",
  "members.tour.settings.save.desc":
    "يتم التحقق من صحة القيم قبل الحفظ وتُطبّق التغييرات فورًا على نماذج التسجيل وأدوات الدليل.",
};

export const membersTourMessages: BilingualNamespace<typeof en> = { en, ar };
