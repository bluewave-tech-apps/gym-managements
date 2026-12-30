import type { BilingualNamespace } from "@/lib/i18n/types";

const en = {
  // List page
  "plans.title": "Membership Plans",
  "plans.subtitle":
    "Versioned plan builder with immutable snapshots, dynamic entitlements, policies, and approval workflow.",
  "plans.newPlan": "New Plan",
  "plans.requireApproval": "Require Approval",
  "plans.searchPlaceholder": "Search plans by name or code…",
  "plans.approvalEnabledToast": "Plan approval workflow enabled.",
  "plans.approvalDisabledToast":
    "Plan approval workflow disabled (pending requests unaffected).",
  "plans.duplicatedToast": "Plan duplicated into a new draft.",

  // Table columns
  "plans.col.code": "Code",
  "plans.col.name": "Plan Name",
  "plans.col.versions": "Versions",
  "plans.col.duration": "Duration",
  "plans.col.price": "Price",
  "plans.col.entitlements": "Entitlements",
  "plans.col.status": "Status",

  // Version badges
  "plans.version.publishedBadge": "Pub v{version}",
  "plans.version.unpublished": "Unpublished",
  "plans.version.pendingApproval": "Pending Approval",
  "plans.version.tag": "v{version} {status}",
  "plans.version.headerBadge": "v{version}: {status}",
  "plans.version.code": "v{version}",

  // Duplicate dialog
  "plans.duplicate.action": "Duplicate plan",
  "plans.duplicate.title": "Duplicate Membership Plan",
  "plans.duplicate.description": "Clone {name} into a new draft plan (v1).",
  "plans.duplicate.newCode": "New Plan Code",
  "plans.duplicate.newName": "New Plan Name",
  "plans.duplicate.submit": "Duplicate Plan",
  "plans.duplicate.nameSuffix": "{name} (Copy)",

  // Create page
  "plans.create.title": "Create Membership Plan",
  "plans.create.subtitle":
    "Configure pricing, entitlements, freeze/guest/class policies, branch access, eligibility, and channels.",
  "plans.create.backToPlans": "Back to Plans",
  "plans.create.successToast": "Membership plan draft (v1) created.",

  // Detail page
  "plans.detail.pageTitle": "Plan Builder",
  "plans.detail.backToPlans": "Plans",
  "plans.detail.approvalRequired": "Approval required before publish",
  "plans.detail.directPublish": "Direct publish enabled",
  "plans.detail.newDraft": "New Draft",
  "plans.detail.submitApproval": "Submit Approval",
  "plans.detail.approve": "Approve",
  "plans.detail.reject": "Reject",
  "plans.detail.publish": "Publish",
  "plans.detail.unpublish": "Unpublish",
  "plans.detail.archive": "Archive",
  "plans.detail.lockedNoticeBefore": "Version",
  "plans.detail.lockedNoticeMiddle": "is",
  "plans.detail.lockedNoticeAfter":
    "and locked from direct edits. Click New Draft to make changes without affecting existing subscriptions.",
  "plans.detail.tabBuilder": "Plan Builder",
  "plans.detail.tabVersions": "Versions ({count})",
  "plans.detail.tabAudit": "Audit & History",
  "plans.detail.auditForbidden":
    "You do not have permission (membership_plans.view_audit) to view audit logs.",
  "plans.detail.draftUpdatedToast": "Draft version updated.",
  "plans.detail.newDraftToast": "New draft version created.",
  "plans.detail.submittedApprovalToast": "Submitted for approval.",
  "plans.detail.decisionToast": "Version {status}.",
  "plans.detail.publishedToast": "Plan version published.",
  "plans.detail.unpublishedToast":
    "Plan unpublished (historical versions preserved).",
  "plans.detail.archivedToast":
    "Plan archived (historical versions preserved).",

  // Plan types
  "plans.type.standard": "Standard",
  "plans.type.trial": "Trial",
  "plans.type.student": "Student",
  "plans.type.corporate": "Corporate",
  "plans.type.family": "Family",
  "plans.type.pt_package": "PT Package",
  "plans.type.class_pack": "Class Pack",
  "plans.type.day_pass": "Day Pass",

  // Plan statuses
  "plans.status.active": "Active",
  "plans.status.inactive": "Inactive",
  "plans.status.draft": "Draft",
  "plans.status.archived": "Archived",

  // Version statuses
  "plans.versionStatus.draft": "Draft",
  "plans.versionStatus.pending_approval": "Pending Approval",
  "plans.versionStatus.approved": "Approved",
  "plans.versionStatus.rejected": "Rejected",
  "plans.versionStatus.published": "Published",
  "plans.versionStatus.unpublished": "Unpublished",
  "plans.versionStatus.archived": "Archived",

  // Duration units
  "plans.durationUnit.days": "Days",
  "plans.durationUnit.weeks": "Weeks",
  "plans.durationUnit.months": "Months",
  "plans.durationUnit.years": "Years",

  // Start date policies
  "plans.startDatePolicy.selected_date": "Selected Date",
  "plans.startDatePolicy.purchase_date": "Purchase Date",
  "plans.startDatePolicy.after_previous": "After Previous Subscription",
  "plans.startDatePolicy.next_billing_cycle": "Next Billing Cycle",

  // Branch availability
  "plans.branchMode.all_branches": "All Branches",
  "plans.branchMode.allGymBranches": "All Gym Branches",
  "plans.branchMode.selected_branches": "Selected Branches",
  "plans.branchMode.selectedBranchesOnly": "Selected Branches Only",
  "plans.branchMode.home_branch_only": "Home Branch Only",
  "plans.branchRule.default": "Default",
  "plans.branchRule.allow": "Allow",
  "plans.branchRule.exclude": "Exclude",

  // Eligibility modes
  "plans.eligibility.all": "All Customer Types",
  "plans.eligibility.selected": "Selected Customer Types Only",

  // Limit types
  "plans.limitType.boolean": "Boolean",
  "plans.limitType.unlimited": "Unlimited",
  "plans.limitType.limited": "Limited",

  // Reset policies
  "plans.resetPolicy.never": "Never",
  "plans.resetPolicy.daily": "Daily",
  "plans.resetPolicy.weekly": "Weekly",
  "plans.resetPolicy.monthly": "Monthly",
  "plans.resetPolicy.subscription_period": "Subscription Period",

  // Freeze behavior
  "plans.freezeBehavior.pause_validity": "Pause Validity",
  "plans.freezeBehavior.preserve_balance": "Preserve Balance",
  "plans.freezeBehavior.continue_validity": "Continue Validity",

  // Class consumption modes
  "plans.classMode.booking_based": "Booking Based",
  "plans.classMode.attendance_based": "Attendance Based",
  "plans.classMode.both": "Both (Idempotent)",

  // Gender restriction
  "plans.gender.any": "Any",
  "plans.gender.male": "Male Only",
  "plans.gender.female": "Female Only",

  // Sales channels
  "plans.channel.front_desk": "Front Desk",
  "plans.channel.online": "Online Portal",
  "plans.channel.mobile_app": "Mobile App",
  "plans.channel.corporate_portal": "Corporate Portal",
  "plans.channel.partner_api": "Partner API",

  // Builder tabs
  "plans.builder.tabBasics": "Basics",
  "plans.builder.tabPricing": "Pricing",
  "plans.builder.tabEntitlements": "Entitlements ({count})",
  "plans.builder.tabFreeze": "Freeze",
  "plans.builder.tabGuest": "Guest Passes",
  "plans.builder.tabClasses": "Classes",
  "plans.builder.tabBranches": "Branches",
  "plans.builder.tabEligibility": "Eligibility",
  "plans.builder.tabRestrictions": "Restrictions & Channels",

  // Builder: Basics
  "plans.builder.basics.title": "Plan Identity & Duration",
  "plans.builder.basics.description":
    "Stable plan metadata and version-specific duration and lifecycle settings.",
  "plans.builder.basics.planCode": "Plan Code",
  "plans.builder.basics.planCodePlaceholder": "GOLD-1M",
  "plans.builder.basics.planType": "Plan Type",
  "plans.builder.basics.planName": "Plan Name",
  "plans.builder.basics.descriptionLabel": "Description",
  "plans.builder.basics.durationValue": "Duration Value",
  "plans.builder.basics.durationUnit": "Duration Unit",
  "plans.builder.basics.startDatePolicy": "Start Date Policy",
  "plans.builder.basics.allowCustomDuration": "Allow Custom Duration",
  "plans.builder.basics.changeSummary": "Version Change Summary",
  "plans.builder.basics.changeSummaryPlaceholder":
    "Describe what changed in this version",
  "plans.builder.basics.defaultChangeSummary": "Initial draft",

  // Builder: Pricing
  "plans.builder.pricing.title": "Version-Specific Pricing",
  "plans.builder.pricing.description":
    "Multi-currency prices with non-overlapping active windows (enforced by database exclusion constraint).",
  "plans.builder.pricing.addPrice": "Add Price",
  "plans.builder.pricing.removePrice": "Remove price",
  "plans.builder.pricing.currency": "Currency",
  "plans.builder.pricing.amount": "Amount",
  "plans.builder.pricing.minAllowedPrice": "Min Allowed Price",
  "plans.builder.pricing.defaultDiscount": "Default Discount",
  "plans.builder.pricing.taxRate": "Tax Rate (%)",
  "plans.builder.pricing.taxInclusive": "Tax incl.",
  "plans.builder.pricing.taxModeInclusive": "Tax Inclusive",
  "plans.builder.pricing.taxModeExclusive": "Tax Exclusive",
  "plans.builder.pricing.previewTitle": "Tax Breakdown Preview",
  "plans.builder.pricing.previewNet": "Net (excl. tax)",
  "plans.builder.pricing.previewTax": "Tax ({rate}% · {mode})",
  "plans.builder.pricing.previewIncluded": "Included",
  "plans.builder.pricing.previewAdded": "Added",
  "plans.builder.pricing.previewTotal": "Final Total",
  "plans.builder.pricing.previewInvalid": "Enter valid price, minimum, and discount values to preview tax.",

  // Builder: Entitlements
  "plans.builder.entitlements.title": "Dynamic Entitlements",
  "plans.builder.entitlements.description":
    "Enable benefits from the organization catalog and set quantity, reset period, and freeze behavior.",
  "plans.builder.entitlements.limitType": "Limit Type",
  "plans.builder.entitlements.quantity": "Quantity",
  "plans.builder.entitlements.resetPolicy": "Reset Policy",
  "plans.builder.entitlements.freezeBehavior": "Freeze Behavior",

  // Builder: Freeze Policy
  "plans.builder.freeze.title": "Freeze Policy",
  "plans.builder.freeze.description":
    "Control whether and how members can freeze subscriptions on this version.",
  "plans.builder.freeze.allowFreezing": "Allow Freezing",
  "plans.builder.freeze.maxFreezeCount": "Max Freeze Count",
  "plans.builder.freeze.totalMaxFreezeDays": "Total Max Freeze Days",
  "plans.builder.freeze.minFreezeDays": "Min Freeze Days",
  "plans.builder.freeze.maxSingleFreezeDays": "Max Single Freeze Days",
  "plans.builder.freeze.freezeFeeAmount": "Freeze Fee Amount",
  "plans.builder.freeze.requiresApproval": "Requires Approval",

  // Builder: Guest Pass Policy
  "plans.builder.guest.title": "Guest Pass Policy",
  "plans.builder.guest.description":
    "Configure guest pass allowances and restrictions.",
  "plans.builder.guest.enable": "Enable Guest Passes",
  "plans.builder.guest.unlimited": "Unlimited Guest Passes",
  "plans.builder.guest.quantity": "Quantity",
  "plans.builder.guest.resetPolicy": "Reset Policy",
  "plans.builder.guest.sameBranchOnly": "Same Branch Only",

  // Builder: Classes Policy
  "plans.builder.classes.title": "Group Classes Policy",
  "plans.builder.classes.description":
    "Choose when class entitlements deduct: booking confirmation, attendance check-in, or both (deduplicated).",
  "plans.builder.classes.enable": "Enable Group Classes",
  "plans.builder.classes.consumptionMode": "Consumption Mode",
  "plans.builder.classes.maxBookingsPerDay": "Max Bookings / Day",
  "plans.builder.classes.unlimitedPlaceholder": "Unlimited",
  "plans.builder.classes.advanceBookingDays": "Advance Booking Days",
  "plans.builder.classes.cancellationDeadline": "Cancellation Deadline (min)",
  "plans.builder.classes.noShowConsumes": "No-show Consumes Credit",
  "plans.builder.classes.lateCancelConsumes": "Late Cancel Consumes Credit",

  // Builder: Branches Policy
  "plans.builder.branches.title": "Branch Access Policy",
  "plans.builder.branches.description":
    "Evaluated together with organization cross-branch settings.",
  "plans.builder.branches.mode": "Branch Availability Mode",

  // Builder: Eligibility
  "plans.builder.eligibility.title": "Customer Eligibility",
  "plans.builder.eligibility.description":
    "All customer types are eligible by default; restrict to selected types when needed.",
  "plans.builder.eligibility.mode": "Eligibility Mode",

  // Builder: Restrictions & Sales Channels
  "plans.builder.restrictions.title": "Restrictions & Sales Channels",
  "plans.builder.restrictions.description":
    "Age limits, sales caps, renewal rules, and channel availability.",
  "plans.builder.restrictions.minAge": "Min Age",
  "plans.builder.restrictions.maxAge": "Max Age",
  "plans.builder.restrictions.nonePlaceholder": "None",
  "plans.builder.restrictions.genderRestriction": "Gender Restriction",
  "plans.builder.restrictions.newMembersOnly": "New Members Only",
  "plans.builder.restrictions.allowRenewal": "Allow Renewal",
  "plans.builder.restrictions.allowUpgrade": "Allow Upgrade",
  "plans.builder.restrictions.salesChannels": "Sales Channels",

  // Builder: Actions
  "plans.builder.submitCreate": "Create Draft Plan (v1)",
  "plans.builder.submitEdit": "Save Draft Changes",
  "plans.builder.saving": "Saving…",

  // Simple Plan Form
  "plans.form.identityTitle": "Plan Identity & Pricing",
  "plans.form.identityDescription":
    "Changes to a plan never retroactively modify existing subscriptions or benefit snapshots.",
  "plans.form.planCodeRequired": "Plan Code *",
  "plans.form.planNameRequired": "Plan Name *",
  "plans.form.planNamePlaceholder": "Gold Monthly",
  "plans.form.description": "Description",
  "plans.form.basePriceRequired": "Base Price *",
  "plans.form.minAllowedPriceRequired": "Minimum Allowed Price *",
  "plans.form.defaultDiscount": "Default Discount",
  "plans.form.currency": "Currency",
  "plans.form.taxPercent": "Tax (%)",
  "plans.form.durationTitle": "Duration & Branch Availability",
  "plans.form.durationValueRequired": "Duration Value *",
  "plans.form.durationUnit": "Duration Unit",
  "plans.form.startDatePolicy": "Start Date Policy",
  "plans.form.branchAvailability": "Branch Availability",
  "plans.form.allowCustomDuration":
    "Allow custom duration during subscription creation",
  "plans.form.allowedBranches": "Allowed Branches",
  "plans.form.benefitsTitle": "Dynamic Benefits & Entitlements",
  "plans.form.benefitsDescription":
    "Driven dynamically by the extensible benefit types catalog. Add custom benefit types without code changes.",
  "plans.form.errMinExceedsBase":
    "Minimum allowed price cannot exceed base price.",
  "plans.form.errSelectBranch": "Select at least one branch.",
  "plans.form.submitCreate": "Create Plan",
  "plans.form.submitEdit": "Save Plan",

  // Versions panel
  "plans.versions.title": "Version History",
  "plans.versions.description":
    "Published versions are immutable snapshots. Create a new draft version to modify terms.",
  "plans.versions.newDraftFrom": "New Draft from v{version}",
  "plans.versions.publishedOn": "Published {date}",
  "plans.versions.compareTitle": "Compare Versions",
  "plans.versions.leftPlaceholder": "Left version",
  "plans.versions.rightPlaceholder": "Right version",
  "plans.versions.versionOption": "v{version} ({status})",
  "plans.versions.colField": "Field",
  "plans.compare.field.planName": "Plan Name",
  "plans.compare.field.status": "Status",
  "plans.compare.field.duration": "Duration",
  "plans.compare.field.startDatePolicy": "Start Date Policy",
  "plans.compare.field.pricing": "Pricing",
  "plans.compare.field.entitlementsCount": "Entitlements Count",
  "plans.compare.field.freezePolicy": "Freeze Policy",
  "plans.compare.field.guestPassPolicy": "Guest Pass Policy",
  "plans.compare.field.classConsumptionMode": "Class Consumption Mode",
  "plans.compare.field.branchAvailability": "Branch Availability",
  "plans.compare.field.customerEligibility": "Customer Eligibility",
  "plans.compare.field.newMembersOnly": "New Members Only",
  "plans.compare.field.salesChannels": "Sales Channels",
  "plans.compare.value.disabled": "Disabled",
  "plans.compare.value.unlimited": "Unlimited",
  "plans.compare.value.inclTax": "(incl. tax)",
  "plans.compare.value.maxFreeze": "Max {count}x / {days} days",

  // Audit panel
  "plans.audit.loadError": "Failed to load audit trail.",
  "plans.audit.publicationsTitle": "Publication History",
  "plans.audit.publicationsEmpty": "No publication events yet.",
  "plans.audit.approvalsTitle": "Approval History",
  "plans.audit.approvalsEmpty": "No approval events yet.",
  "plans.audit.logsTitle": "Audit Logs",
  "plans.audit.logsEmpty": "No audit entries recorded.",
  "plans.auditAction.published": "Published",
  "plans.auditAction.publish": "Publish",
  "plans.auditAction.unpublished": "Unpublished",
  "plans.auditAction.unpublish": "Unpublish",
  "plans.auditAction.archived": "Archived",
  "plans.auditAction.archive": "Archive",
  "plans.auditAction.submitted": "Submitted",
  "plans.auditAction.approved": "Approved",
  "plans.auditAction.rejected": "Rejected",
  "plans.auditAction.created": "Created",
  "plans.auditAction.updated": "Updated",

  // Membership Reports page
  "plans.reports.title": "Membership Reports",
  "plans.reports.subtitle":
    "Live branch-scoped KPIs, expiring memberships, financial summaries, and deduplicated notification queue.",
  "plans.reports.runLifecycleTick": "Run Lifecycle Tick",
  "plans.reports.lifecycleTickSuccess": "Lifecycle tick complete: {details}",
  "plans.reports.kpi.activeMembers": "Active Members",
  "plans.reports.kpi.activeSubscriptions": "Active Subscriptions",
  "plans.reports.kpi.scheduledFrozen": "Scheduled / Frozen",
  "plans.reports.kpi.expiringSoon": "Expiring ({days}d)",
  "plans.reports.kpi.todayCheckIns": "Today's Check-Ins",
  "plans.reports.kpi.deniedAttempts": "Denied Attempts Today",
  "plans.reports.kpi.expiredSubscriptions": "Expired Subscriptions",
  "plans.reports.kpi.pendingVerifications": "Pending Verifications",
  "plans.reports.financial.title": "Financial Summary",
  "plans.reports.financial.description": "Gated by payments.view permission.",
  "plans.reports.financial.grossRevenue": "Gross Revenue:",
  "plans.reports.financial.paymentsCount": "({count} payments)",
  "plans.reports.financial.refunded": "Refunded:",
  "plans.reports.financial.refundsCount": "({count} refunds)",
  "plans.reports.financial.netRevenue": "Net Revenue:",
  "plans.reports.expiring.title": "Expiring Soon ({count})",
  "plans.reports.expiring.empty": "No subscriptions expiring in this window.",
  "plans.reports.expiring.noPhone": "No phone",
  "plans.reports.expiring.ends": "Ends {date}",
  "plans.reports.notifications.title": "Deduplicated Notifications Log",
  "plans.reports.notifications.description":
    "Protected by UNIQUE (organization_id, dedupe_key).",
  "plans.reports.notifications.empty": "No notifications queued yet.",
  "plans.reports.notificationStatus.pending": "Pending",
  "plans.reports.notificationStatus.queued": "Queued",
  "plans.reports.notificationStatus.processing": "Processing",
  "plans.reports.notificationStatus.sent": "Sent",
  "plans.reports.notificationStatus.delivered": "Delivered",
  "plans.reports.notificationStatus.failed": "Failed",
  "plans.reports.notificationStatus.cancelled": "Cancelled",
  "plans.reports.notificationStatus.skipped": "Skipped",
};

const ar: Record<keyof typeof en, string> = {
  // List page
  "plans.title": "خطط العضوية",
  "plans.subtitle":
    "منشئ خطط متعدد الإصدارات مع لقطات ثابتة، ومزايا ديناميكية، وسياسات تشغيل، ومسار اعتماد.",
  "plans.newPlan": "خطة جديدة",
  "plans.requireApproval": "إلزامية الاعتماد",
  "plans.searchPlaceholder": "ابحث عن الخطط بالاسم أو الرمز…",
  "plans.approvalEnabledToast": "تم تفعيل مسار اعتماد خطط العضوية.",
  "plans.approvalDisabledToast":
    "تم تعطيل مسار اعتماد الخطط (لا تتأثر الطلبات المعلّقة).",
  "plans.duplicatedToast": "تم نسخ الخطة إلى مسودة جديدة.",

  // Table columns
  "plans.col.code": "الرمز",
  "plans.col.name": "اسم الخطة",
  "plans.col.versions": "الإصدارات",
  "plans.col.duration": "المدة",
  "plans.col.price": "السعر",
  "plans.col.entitlements": "المزايا",
  "plans.col.status": "الحالة",

  // Version badges
  "plans.version.publishedBadge": "منشور v{version}",
  "plans.version.unpublished": "غير منشورة",
  "plans.version.pendingApproval": "بانتظار الاعتماد",
  "plans.version.tag": "v{version} {status}",
  "plans.version.headerBadge": "v{version}: {status}",
  "plans.version.code": "v{version}",

  // Duplicate dialog
  "plans.duplicate.action": "نسخ الخطة",
  "plans.duplicate.title": "نسخ خطة العضوية",
  "plans.duplicate.description": "استنساخ {name} إلى مسودة خطة جديدة (v1).",
  "plans.duplicate.newCode": "رمز الخطة الجديدة",
  "plans.duplicate.newName": "اسم الخطة الجديدة",
  "plans.duplicate.submit": "نسخ الخطة",
  "plans.duplicate.nameSuffix": "{name} (نسخة)",

  // Create page
  "plans.create.title": "إنشاء خطة عضوية",
  "plans.create.subtitle":
    "إعداد التسعير والمزايا وسياسات التجميد والضيوف والحصص، والوصول للفروع، والأهلية، وقنوات البيع.",
  "plans.create.backToPlans": "العودة إلى الخطط",
  "plans.create.successToast": "تم إنشاء مسودة خطة العضوية (v1).",

  // Detail page
  "plans.detail.pageTitle": "منشئ الخطة",
  "plans.detail.backToPlans": "الخطط",
  "plans.detail.approvalRequired": "يتطلب اعتمادًا قبل النشر",
  "plans.detail.directPublish": "النشر المباشر مفعّل",
  "plans.detail.newDraft": "مسودة جديدة",
  "plans.detail.submitApproval": "إرسال للاعتماد",
  "plans.detail.approve": "اعتماد",
  "plans.detail.reject": "رفض",
  "plans.detail.publish": "نشر",
  "plans.detail.unpublish": "إلغاء النشر",
  "plans.detail.archive": "أرشفة",
  "plans.detail.lockedNoticeBefore": "الإصدار",
  "plans.detail.lockedNoticeMiddle": "بحالة",
  "plans.detail.lockedNoticeAfter":
    "ومغلق عن التعديل المباشر. انقر على «مسودة جديدة» لإجراء تعديلات دون التأثير على الاشتراكات الحالية.",
  "plans.detail.tabBuilder": "منشئ الخطة",
  "plans.detail.tabVersions": "الإصدارات ({count})",
  "plans.detail.tabAudit": "التدقيق والسجل",
  "plans.detail.auditForbidden":
    "ليس لديك صلاحية (membership_plans.view_audit) لعرض سجلات التدقيق.",
  "plans.detail.draftUpdatedToast": "تم تحديث نسخة المسودة.",
  "plans.detail.newDraftToast": "تم إنشاء نسخة مسودة جديدة.",
  "plans.detail.submittedApprovalToast": "تم الإرسال للاعتماد.",
  "plans.detail.decisionToast": "الإصدار: {status}.",
  "plans.detail.publishedToast": "تم نشر إصدار الخطة.",
  "plans.detail.unpublishedToast":
    "تم إلغاء نشر الخطة مع الاحتفاظ بالإصدارات التاريخية.",
  "plans.detail.archivedToast":
    "تمت أرشفة الخطة مع الاحتفاظ بالإصدارات التاريخية.",

  // Plan types
  "plans.type.standard": "قياسية",
  "plans.type.trial": "تجريبية",
  "plans.type.student": "طلاب",
  "plans.type.corporate": "شركات",
  "plans.type.family": "عائلية",
  "plans.type.pt_package": "باقة تدريب شخصي",
  "plans.type.class_pack": "باقة حصص",
  "plans.type.day_pass": "تذكرة يومية",

  // Plan statuses
  "plans.status.active": "نشطة",
  "plans.status.inactive": "غير نشطة",
  "plans.status.draft": "مسودة",
  "plans.status.archived": "مؤرشفة",

  // Version statuses
  "plans.versionStatus.draft": "مسودة",
  "plans.versionStatus.pending_approval": "بانتظار الاعتماد",
  "plans.versionStatus.approved": "معتمد",
  "plans.versionStatus.rejected": "مرفوض",
  "plans.versionStatus.published": "منشور",
  "plans.versionStatus.unpublished": "غير منشور",
  "plans.versionStatus.archived": "مؤرشف",

  // Duration units
  "plans.durationUnit.days": "أيام",
  "plans.durationUnit.weeks": "أسابيع",
  "plans.durationUnit.months": "أشهر",
  "plans.durationUnit.years": "سنوات",

  // Start date policies
  "plans.startDatePolicy.selected_date": "تاريخ محدد",
  "plans.startDatePolicy.purchase_date": "تاريخ الشراء",
  "plans.startDatePolicy.after_previous": "بعد الاشتراك السابق",
  "plans.startDatePolicy.next_billing_cycle": "دورة الفوترة التالية",

  // Branch availability
  "plans.branchMode.all_branches": "جميع الفروع",
  "plans.branchMode.allGymBranches": "جميع فروع الصالة",
  "plans.branchMode.selected_branches": "فروع محددة",
  "plans.branchMode.selectedBranchesOnly": "فروع محددة فقط",
  "plans.branchMode.home_branch_only": "الفرع الرئيسي للعضو فقط",
  "plans.branchRule.default": "افتراضي",
  "plans.branchRule.allow": "سماح",
  "plans.branchRule.exclude": "استثناء",

  // Eligibility modes
  "plans.eligibility.all": "جميع فئات العملاء",
  "plans.eligibility.selected": "فئات عملاء محددة فقط",

  // Limit types
  "plans.limitType.boolean": "نعم / لا",
  "plans.limitType.unlimited": "غير محدود",
  "plans.limitType.limited": "محدود",

  // Reset policies
  "plans.resetPolicy.never": "أبدًا",
  "plans.resetPolicy.daily": "يوميًا",
  "plans.resetPolicy.weekly": "أسبوعيًا",
  "plans.resetPolicy.monthly": "شهريًا",
  "plans.resetPolicy.subscription_period": "فترة الاشتراك",

  // Freeze behavior
  "plans.freezeBehavior.pause_validity": "إيقاف الصلاحية مؤقتًا",
  "plans.freezeBehavior.preserve_balance": "الاحتفاظ بالرصيد",
  "plans.freezeBehavior.continue_validity": "استمرار الصلاحية",

  // Class consumption modes
  "plans.classMode.booking_based": "عند الحجز",
  "plans.classMode.attendance_based": "عند الحضور",
  "plans.classMode.both": "كلاهما (دون تكرار)",

  // Gender restriction
  "plans.gender.any": "الجميع",
  "plans.gender.male": "ذكور فقط",
  "plans.gender.female": "إناث فقط",

  // Sales channels
  "plans.channel.front_desk": "مكتب الاستقبال",
  "plans.channel.online": "البوابة الإلكترونية",
  "plans.channel.mobile_app": "تطبيق الهاتف",
  "plans.channel.corporate_portal": "بوابة الشركات",
  "plans.channel.partner_api": "واجهة الشركاء API",

  // Builder tabs
  "plans.builder.tabBasics": "الأساسيات",
  "plans.builder.tabPricing": "التسعير",
  "plans.builder.tabEntitlements": "المزايا ({count})",
  "plans.builder.tabFreeze": "التجميد",
  "plans.builder.tabGuest": "تذاكر الضيوف",
  "plans.builder.tabClasses": "الحصص",
  "plans.builder.tabBranches": "الفروع",
  "plans.builder.tabEligibility": "الأهلية",
  "plans.builder.tabRestrictions": "القيود والقنوات",

  // Builder: Basics
  "plans.builder.basics.title": "هوية الخطة والمدة",
  "plans.builder.basics.description":
    "البيانات الأساسية الثابتة للخطة وإعدادات المدة ودورة الحياة الخاصة بهذا الإصدار.",
  "plans.builder.basics.planCode": "رمز الخطة",
  "plans.builder.basics.planCodePlaceholder": "GOLD-1M",
  "plans.builder.basics.planType": "نوع الخطة",
  "plans.builder.basics.planName": "اسم الخطة",
  "plans.builder.basics.descriptionLabel": "الوصف",
  "plans.builder.basics.durationValue": "قيمة المدة",
  "plans.builder.basics.durationUnit": "وحدة المدة",
  "plans.builder.basics.startDatePolicy": "سياسة تاريخ البدء",
  "plans.builder.basics.allowCustomDuration": "السماح بمدة مخصصة",
  "plans.builder.basics.changeSummary": "ملخص تغييرات الإصدار",
  "plans.builder.basics.changeSummaryPlaceholder":
    "اوصف التغييرات التي تمت في هذا الإصدار",
  "plans.builder.basics.defaultChangeSummary": "المسودة الأولية",

  // Builder: Pricing
  "plans.builder.pricing.title": "تسعير الإصدار",
  "plans.builder.pricing.description":
    "أسعار متعددة العملات بفترات صلاحية غير متداخلة (مفروضة على مستوى قاعدة البيانات).",
  "plans.builder.pricing.addPrice": "إضافة سعر",
  "plans.builder.pricing.removePrice": "حذف السعر",
  "plans.builder.pricing.currency": "العملة",
  "plans.builder.pricing.amount": "المبلغ",
  "plans.builder.pricing.minAllowedPrice": "الحد الأدنى للسعر المسموح",
  "plans.builder.pricing.defaultDiscount": "الخصم الافتراضي",
  "plans.builder.pricing.taxRate": "نسبة الضريبة (%)",
  "plans.builder.pricing.taxInclusive": "شامل الضريبة",
  "plans.builder.pricing.taxModeInclusive": "شامل الضريبة",
  "plans.builder.pricing.taxModeExclusive": "غير شامل الضريبة",
  "plans.builder.pricing.previewTitle": "معاينة تفصيل الضريبة",
  "plans.builder.pricing.previewNet": "الصافي قبل الضريبة",
  "plans.builder.pricing.previewTax": "الضريبة ({rate}% · {mode})",
  "plans.builder.pricing.previewIncluded": "مشمولة",
  "plans.builder.pricing.previewAdded": "مضافة",
  "plans.builder.pricing.previewTotal": "الإجمالي النهائي",
  "plans.builder.pricing.previewInvalid": "أدخل قيماً صالحة للسعر والحد الأدنى والخصم لمعاينة الضريبة.",

  // Builder: Entitlements
  "plans.builder.entitlements.title": "المزايا الديناميكية",
  "plans.builder.entitlements.description":
    "تفعيل المزايا من دليل المؤسسة وتحديد الكمية ودورة التجديد وسلوك التجميد.",
  "plans.builder.entitlements.limitType": "نوع الحد",
  "plans.builder.entitlements.quantity": "الكمية",
  "plans.builder.entitlements.resetPolicy": "سياسة التجديد",
  "plans.builder.entitlements.freezeBehavior": "السلوك أثناء التجميد",

  // Builder: Freeze Policy
  "plans.builder.freeze.title": "سياسة التجميد",
  "plans.builder.freeze.description":
    "التحكم في إمكانية وضوابط تجميد الاشتراكات المرتبطة بهذا الإصدار.",
  "plans.builder.freeze.allowFreezing": "السماح بالتجميد",
  "plans.builder.freeze.maxFreezeCount": "الحد الأقصى لعدد مرات التجميد",
  "plans.builder.freeze.totalMaxFreezeDays": "إجمالي الحد الأقصى لأيام التجميد",
  "plans.builder.freeze.minFreezeDays": "الحد الأدنى لأيام التجميد",
  "plans.builder.freeze.maxSingleFreezeDays": "الحد الأقصى للمدة في المرة الواحدة",
  "plans.builder.freeze.freezeFeeAmount": "رسوم التجميد",
  "plans.builder.freeze.requiresApproval": "يتطلب اعتمادًا",

  // Builder: Guest Pass Policy
  "plans.builder.guest.title": "سياسة تذاكر الضيوف",
  "plans.builder.guest.description":
    "إعداد مخصصات تذاكر الضيوف والقيود المطبقة عليها.",
  "plans.builder.guest.enable": "تفعيل تذاكر الضيوف",
  "plans.builder.guest.unlimited": "تذاكر ضيوف غير محدودة",
  "plans.builder.guest.quantity": "الكمية",
  "plans.builder.guest.resetPolicy": "سياسة التجديد",
  "plans.builder.guest.sameBranchOnly": "نفس الفرع فقط",

  // Builder: Classes Policy
  "plans.builder.classes.title": "سياسة الحصص الجماعية",
  "plans.builder.classes.description":
    "تحديد توقيت خصم رصيد الحصص: عند تأكيد الحجز، أو تسجيل الحضور، أو كليهما (دون تكرار).",
  "plans.builder.classes.enable": "تفعيل الحصص الجماعية",
  "plans.builder.classes.consumptionMode": "آلية الخصم",
  "plans.builder.classes.maxBookingsPerDay": "الحد الأقصى للحجوزات / اليوم",
  "plans.builder.classes.unlimitedPlaceholder": "غير محدود",
  "plans.builder.classes.advanceBookingDays": "أيام الحجز المسبق",
  "plans.builder.classes.cancellationDeadline": "مهلة الإلغاء (بالدقائق)",
  "plans.builder.classes.noShowConsumes": "الغياب يخصم من الرصيد",
  "plans.builder.classes.lateCancelConsumes": "الإلغاء المتأخر يخصم من الرصيد",

  // Builder: Branches Policy
  "plans.builder.branches.title": "سياسة الوصول للفروع",
  "plans.builder.branches.description":
    "يتم تقييمها بالتكامل مع إعدادات الوصول بين الفروع على مستوى المؤسسة.",
  "plans.builder.branches.mode": "وضع توفر الفروع",

  // Builder: Eligibility
  "plans.builder.eligibility.title": "أهلية العملاء",
  "plans.builder.eligibility.description":
    "جميع فئات العملاء مؤهلة افتراضيًا؛ ويمكن التقييد بفئات محددة عند الحاجة.",
  "plans.builder.eligibility.mode": "وضع الأهلية",

  // Builder: Restrictions & Sales Channels
  "plans.builder.restrictions.title": "القيود وقنوات البيع",
  "plans.builder.restrictions.description":
    "الحدود العمرية، وسقف المبيعات، وقواعد التجديد، وقنوات البيع المتاحة.",
  "plans.builder.restrictions.minAge": "الحد الأدنى للعمر",
  "plans.builder.restrictions.maxAge": "الحد الأقصى للعمر",
  "plans.builder.restrictions.nonePlaceholder": "لا يوجد",
  "plans.builder.restrictions.genderRestriction": "قيود الجنس",
  "plans.builder.restrictions.newMembersOnly": "للأعضاء الجدد فقط",
  "plans.builder.restrictions.allowRenewal": "السماح بالتجديد",
  "plans.builder.restrictions.allowUpgrade": "السماح بالترقية",
  "plans.builder.restrictions.salesChannels": "قنوات البيع",

  // Builder: Actions
  "plans.builder.submitCreate": "إنشاء مسودة خطة (v1)",
  "plans.builder.submitEdit": "حفظ تغييرات المسودة",
  "plans.builder.saving": "جارٍ الحفظ…",

  // Simple Plan Form
  "plans.form.identityTitle": "هوية الخطة والتسعير",
  "plans.form.identityDescription":
    "التغييرات على الخطة لا تعدّل بأثر رجعي الاشتراكات الحالية أو لقطات المزايا المحفوظة.",
  "plans.form.planCodeRequired": "رمز الخطة *",
  "plans.form.planNameRequired": "اسم الخطة *",
  "plans.form.planNamePlaceholder": "الذهبية الشهرية",
  "plans.form.description": "الوصف",
  "plans.form.basePriceRequired": "السعر الأساسي *",
  "plans.form.minAllowedPriceRequired": "الحد الأدنى للسعر المسموح *",
  "plans.form.defaultDiscount": "الخصم الافتراضي",
  "plans.form.currency": "العملة",
  "plans.form.taxPercent": "الضريبة (%)",
  "plans.form.durationTitle": "المدة وتوفر الفروع",
  "plans.form.durationValueRequired": "قيمة المدة *",
  "plans.form.durationUnit": "وحدة المدة",
  "plans.form.startDatePolicy": "سياسة تاريخ البدء",
  "plans.form.branchAvailability": "توفر الفروع",
  "plans.form.allowCustomDuration": "السماح بمدة مخصصة عند إنشاء الاشتراك",
  "plans.form.allowedBranches": "الفروع المسموح بها",
  "plans.form.benefitsTitle": "المزايا والاستحقاقات الديناميكية",
  "plans.form.benefitsDescription":
    "تُدار ديناميكيًا عبر دليل أنواع المزايا القابل للتوسيع دون الحاجة لتعديل الكود.",
  "plans.form.errMinExceedsBase":
    "لا يمكن أن يتجاوز الحد الأدنى للسعر المسموح السعر الأساسي.",
  "plans.form.errSelectBranch": "يرجى اختيار فرع واحد على الأقل.",
  "plans.form.submitCreate": "إنشاء الخطة",
  "plans.form.submitEdit": "حفظ الخطة",

  // Versions panel
  "plans.versions.title": "سجل الإصدارات",
  "plans.versions.description":
    "الإصدارات المنشورة هي لقطات ثابتة غير قابلة للتعديل. أنشئ مسودة جديدة لتعديل الشروط.",
  "plans.versions.newDraftFrom": "مسودة جديدة من v{version}",
  "plans.versions.publishedOn": "نُشر في {date}",
  "plans.versions.compareTitle": "مقارنة الإصدارات",
  "plans.versions.leftPlaceholder": "الإصدار الأول",
  "plans.versions.rightPlaceholder": "الإصدار الثاني",
  "plans.versions.versionOption": "v{version} ({status})",
  "plans.versions.colField": "الحقل",
  "plans.compare.field.planName": "اسم الخطة",
  "plans.compare.field.status": "الحالة",
  "plans.compare.field.duration": "المدة",
  "plans.compare.field.startDatePolicy": "سياسة تاريخ البدء",
  "plans.compare.field.pricing": "التسعير",
  "plans.compare.field.entitlementsCount": "عدد المزايا",
  "plans.compare.field.freezePolicy": "سياسة التجميد",
  "plans.compare.field.guestPassPolicy": "سياسة تذاكر الضيوف",
  "plans.compare.field.classConsumptionMode": "آلية خصم الحصص",
  "plans.compare.field.branchAvailability": "توفر الفروع",
  "plans.compare.field.customerEligibility": "أهلية العملاء",
  "plans.compare.field.newMembersOnly": "للأعضاء الجدد فقط",
  "plans.compare.field.salesChannels": "قنوات البيع",
  "plans.compare.value.disabled": "معطّل",
  "plans.compare.value.unlimited": "غير محدود",
  "plans.compare.value.inclTax": "(شامل الضريبة)",
  "plans.compare.value.maxFreeze": "بحد أقصى {count} مرات / {days} يومًا",

  // Audit panel
  "plans.audit.loadError": "تعذر تحميل سجل التدقيق.",
  "plans.audit.publicationsTitle": "سجل النشر",
  "plans.audit.publicationsEmpty": "لا توجد أحداث نشر بعد.",
  "plans.audit.approvalsTitle": "سجل الاعتمادات",
  "plans.audit.approvalsEmpty": "لا توجد أحداث اعتماد بعد.",
  "plans.audit.logsTitle": "سجلات التدقيق",
  "plans.audit.logsEmpty": "لا توجد قيود تدقيق مسجلة.",
  "plans.auditAction.published": "منشور",
  "plans.auditAction.publish": "نشر",
  "plans.auditAction.unpublished": "غير منشور",
  "plans.auditAction.unpublish": "إلغاء النشر",
  "plans.auditAction.archived": "مؤرشف",
  "plans.auditAction.archive": "أرشفة",
  "plans.auditAction.submitted": "تم الإرسال",
  "plans.auditAction.approved": "معتمد",
  "plans.auditAction.rejected": "مرفوض",
  "plans.auditAction.created": "تم الإنشاء",
  "plans.auditAction.updated": "تم التحديث",

  // Membership Reports page
  "plans.reports.title": "تقارير العضوية",
  "plans.reports.subtitle":
    "مؤشرات أداء مباشرة على مستوى الفروع، والاشتراكات القريبة من الانتهاء، والملخص المالي، وقائمة الإشعارات دون تكرار.",
  "plans.reports.runLifecycleTick": "تشغيل دورة الحياة",
  "plans.reports.lifecycleTickSuccess": "اكتملت دورة الحياة: {details}",
  "plans.reports.kpi.activeMembers": "الأعضاء النشطون",
  "plans.reports.kpi.activeSubscriptions": "الاشتراكات النشطة",
  "plans.reports.kpi.scheduledFrozen": "مجدولة / مجمّدة",
  "plans.reports.kpi.expiringSoon": "تنتهي قريبًا ({days} يوم)",
  "plans.reports.kpi.todayCheckIns": "تسجيلات الدخول اليوم",
  "plans.reports.kpi.deniedAttempts": "المحاولات المرفوضة اليوم",
  "plans.reports.kpi.expiredSubscriptions": "الاشتراكات المنتهية",
  "plans.reports.kpi.pendingVerifications": "بانتظار التحقق",
  "plans.reports.financial.title": "الملخص المالي",
  "plans.reports.financial.description": "محمي بصلاحية payments.view.",
  "plans.reports.financial.grossRevenue": "إجمالي الإيرادات:",
  "plans.reports.financial.paymentsCount": "({count} دفعة)",
  "plans.reports.financial.refunded": "المسترد:",
  "plans.reports.financial.refundsCount": "({count} استرداد)",
  "plans.reports.financial.netRevenue": "صافي الإيرادات:",
  "plans.reports.expiring.title": "تنتهي قريبًا ({count})",
  "plans.reports.expiring.empty": "لا توجد اشتراكات تنتهي خلال هذه الفترة.",
  "plans.reports.expiring.noPhone": "لا يوجد هاتف",
  "plans.reports.expiring.ends": "ينتهي في {date}",
  "plans.reports.notifications.title": "سجل الإشعارات دون تكرار",
  "plans.reports.notifications.description":
    "محمي بقيد فريد على (organization_id, dedupe_key).",
  "plans.reports.notifications.empty": "لا توجد إشعارات في قائمة الانتظار بعد.",
  "plans.reports.notificationStatus.pending": "قيد الانتظار",
  "plans.reports.notificationStatus.queued": "في القائمة",
  "plans.reports.notificationStatus.processing": "قيد المعالجة",
  "plans.reports.notificationStatus.sent": "تم الإرسال",
  "plans.reports.notificationStatus.delivered": "تم التسليم",
  "plans.reports.notificationStatus.failed": "فشل",
  "plans.reports.notificationStatus.cancelled": "ملغى",
  "plans.reports.notificationStatus.skipped": "تم تخطيه",
};

export const plansMessages: BilingualNamespace<typeof en> = { en, ar };
