-- =============================================================================
-- Preflight Database Inspection (READ-ONLY)
-- Target: Self-hosted Supabase PostgreSQL 17.6 (database: gym)
-- Safe to run repeatedly in any environment. Performs zero DDL/DML changes.
-- =============================================================================

\echo '======================================================================='
\echo '1. DATABASE ENVIRONMENT & EXTENSIONS'
\echo '======================================================================='
SELECT version() AS postgres_version;
SELECT current_database() AS database_name, current_user AS connected_as, now() AS inspected_at;

SELECT schema_name
FROM information_schema.schemata
WHERE schema_name NOT LIKE 'pg_%' AND schema_name <> 'information_schema'
ORDER BY schema_name;

SELECT extname, extversion
FROM pg_extension
ORDER BY extname;

SELECT n.nspname AS schema_name, t.typname AS enum_name
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
WHERE t.typtype = 'e'
  AND n.nspname IN ('public', 'app_security')
ORDER BY 1, 2;

SELECT sequence_schema, sequence_name, data_type
FROM information_schema.sequences
WHERE sequence_schema IN ('public', 'app_security')
ORDER BY 1, 2;

\echo '======================================================================='
\echo '2. TARGET TABLE INVENTORY & COMPATIBILITY CHECK'
\echo '======================================================================='
WITH targets(expected_domain, tbl_name) AS (
  VALUES
    ('Core', 'organizations'),
    ('Core', 'organization_settings'),
    ('Core', 'branches'),
    ('Core', 'currencies'),
    ('Core', 'customer_types'),
    ('Core', 'membership_settings'),
    ('Core', 'app_users'),
    ('Core', 'employees'),
    ('Core', 'members'),
    ('Core', 'trainers'),
    ('RBAC', 'app_modules'),
    ('RBAC', 'app_screens'),
    ('RBAC', 'permissions'),
    ('RBAC', 'roles'),
    ('RBAC', 'role_permissions'),
    ('RBAC', 'user_role_assignments'),
    ('RBAC', 'user_permission_overrides'),
    ('RBAC', 'employee_branch_assignments'),
    ('Approvals', 'approval_policies'),
    ('Approvals', 'approval_requests'),
    ('Approvals', 'approval_actions'),
    ('Audit', 'audit_logs'),
    ('Audit', 'audit_log_changes'),
    ('Audit', 'security_events'),
    ('Plans', 'membership_plans'),
    ('Plans', 'membership_plan_versions'),
    ('Plans', 'membership_plan_prices'),
    ('Plans', 'membership_benefit_types'),
    ('Plans', 'membership_plan_benefits'),
    ('Plans', 'membership_plan_branches'),
    ('Plans', 'membership_entitlement_categories'),
    ('Plans', 'membership_plan_entitlements'),
    ('Plans', 'membership_plan_freeze_policies'),
    ('Plans', 'membership_plan_guest_pass_policies'),
    ('Plans', 'membership_plan_class_policies'),
    ('Plans', 'membership_plan_branch_access'),
    ('Plans', 'membership_plan_customer_types'),
    ('Plans', 'membership_plan_restrictions'),
    ('Plans', 'membership_plan_sales_channels'),
    ('Plans', 'membership_plan_approval_requests'),
    ('Plans', 'membership_plan_approval_logs'),
    ('Plans', 'membership_plan_publications'),
    ('Plans', 'membership_plan_audit_logs'),
    ('Subscriptions', 'membership_subscriptions'),
    ('Subscriptions', 'subscription_plan_snapshots'),
    ('Subscriptions', 'subscription_entitlements'),
    ('Subscriptions', 'subscription_entitlement_balances'),
    ('Subscriptions', 'entitlement_usage_ledger'),
    ('Subscriptions', 'membership_freezes'),
    ('Subscriptions', 'subscription_branch_access'),
    ('Subscriptions', 'subscription_guest_passes'),
    ('Subscriptions', 'payments'),
    ('Subscriptions', 'payment_refunds')
)
SELECT
  t.expected_domain AS domain,
  t.tbl_name AS table_name,
  CASE WHEN pt.tablename IS NOT NULL THEN 'EXISTS' ELSE 'MISSING' END AS status,
  COALESCE(pt.rowsecurity, false) AS rls_enabled,
  (SELECT count(*) FROM information_schema.columns c WHERE c.table_schema = 'public' AND c.table_name = t.tbl_name) AS column_count,
  (SELECT count(*) FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = t.tbl_name) AS policy_count
FROM targets t
LEFT JOIN pg_tables pt ON pt.schemaname = 'public' AND pt.tablename = t.tbl_name
ORDER BY t.expected_domain, t.tbl_name;

\echo '======================================================================='
\echo '3. EXISTING PLAN & SUBSCRIPTION ROW COUNTS (SAFETY CHECK)'
\echo '======================================================================='
SELECT relname AS table_name, n_live_tup AS estimated_rows
FROM pg_stat_user_tables
WHERE schemaname = 'public'
  AND relname IN (
    'organizations', 'branches', 'app_users', 'members', 'roles', 'permissions',
    'membership_plans', 'membership_plan_benefits', 'membership_plan_branches',
    'membership_benefit_types', 'membership_subscriptions',
    'subscription_plan_snapshots', 'entitlement_usage_ledger',
    'approval_policies', 'approval_requests'
  )
ORDER BY relname;

\echo '======================================================================='
\echo '4. EXISTING CONSTRAINTS, INDEXES & TRIGGERS ON PLAN TABLES'
\echo '======================================================================='
SELECT
  c.relname AS table_name,
  con.conname AS constraint_name,
  con.contype AS constraint_type,
  pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND c.relname IN ('membership_plans', 'membership_plan_benefits', 'membership_plan_branches', 'membership_benefit_types', 'membership_subscriptions')
ORDER BY c.relname, con.contype, con.conname;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND tablename IN ('membership_plans', 'membership_plan_benefits', 'membership_plan_branches', 'membership_subscriptions')
ORDER BY tablename, indexname;

SELECT
  c.relname AS table_name,
  tg.tgname AS trigger_name,
  pg_get_triggerdef(tg.oid) AS definition
FROM pg_trigger tg
JOIN pg_class c ON c.oid = tg.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND NOT tg.tgisinternal
  AND c.relname IN ('membership_plans', 'membership_plan_benefits', 'membership_plan_branches', 'membership_subscriptions', 'audit_logs')
ORDER BY c.relname, tg.tgname;

\echo '======================================================================='
\echo '5. APP_SECURITY FUNCTIONS & SUPABASE MIGRATION HISTORY'
\echo '======================================================================='
SELECT p.proname, pg_get_function_identity_arguments(p.oid) AS arguments
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'app_security'
ORDER BY p.proname;

SELECT to_regclass('supabase_migrations.schema_migrations') AS supabase_migrations_table;

\echo '======================================================================='
\echo '6. EXISTING MEMBERSHIP_PLANS PERMISSIONS'
\echo '======================================================================='
SELECT p.code, p.action, p.is_sensitive
FROM public.permissions p
WHERE p.code LIKE 'membership_plans.%'
ORDER BY p.code;
