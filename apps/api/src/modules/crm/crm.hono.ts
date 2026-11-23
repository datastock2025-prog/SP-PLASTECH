/**
 * §1G Rule #16.1 — CRM native chained Hono sub-app (REFERENCE IMPLEMENTATION).
 *
 * This is the first module migrated off the legacy `createRouter` wrapper onto a
 * native chained Hono sub-app, so `hc<AppType>` can infer its route types on the
 * frontend (Rule #16). Every other module follows this exact template.
 *
 * Mounted in `app.ts` via `app.route('/api/v1', crmHonoApp)` — same URLs as the
 * legacy `crmRoutes(r)` registration, so the frontend keeps working unchanged.
 *
 * The four CRM-native registries (see db/migrations/20261115000000_crm_domain.sql):
 *   /crm-leads, /crm-opportunities, /crm-contacts, /crm-activities
 */
import { Hono } from 'hono';
import { registerResourceRoutesHono } from '../../core/resource.hono.js';
import { honoSession } from '../../middleware/honoSession.js';
import type { Auth } from '../identity/auth.js';
import * as zod from '../../schema/zod.js';

/**
 * Build the CRM sub-app. `auth` is injected so the session bridge can resolve the
 * actor from the session cookie (same logic as the legacy `requireSession`).
 */
export function buildCrmHonoApp(auth: Auth) {
  return new Hono()
    .use('*', honoSession(auth))
    .route('/', registerResourceRoutesHono('/crm-leads', {
    subject: 'Lead',
    table: 'crm_leads',
    columns: [
      'id', 'lead_number', 'lead_name', 'company_name', 'contact_person', 'designation',
      'email', 'phone', 'city', 'state', 'country', 'source', 'status', 'priority',
      'assigned_salesperson', 'expected_value', 'expected_quantity', 'lead_score',
      'industry', 'notes', 'next_follow_up_date', 'requirements',
      'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
    ],
    searchColumns: ['lead_number', 'lead_name', 'company_name', 'contact_person', 'email', 'phone'],
    filterColumns: ['status', 'priority', 'source', 'assigned_salesperson', 'industry'],
    sortAllowlist: ['created_at', 'updated_at', 'lead_number', 'lead_name', 'expected_value', 'lead_score'],
    createSchema: zod.insertCrmLeadSchema,
    updateSchema: zod.updateCrmLeadSchema,
  }))
  .route('/', registerResourceRoutesHono('/crm-opportunities', {
    subject: 'Opportunity',
    table: 'crm_opportunities',
    columns: [
      'id', 'opportunity_number', 'opportunity_name', 'account_id', 'account_name',
      'contact_person', 'stage', 'probability', 'expected_value', 'expected_close_date',
      'owner', 'source', 'notes',
      'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
    ],
    searchColumns: ['opportunity_number', 'opportunity_name', 'account_name', 'contact_person', 'owner'],
    filterColumns: ['stage', 'owner', 'source'],
    sortAllowlist: ['created_at', 'updated_at', 'opportunity_number', 'opportunity_name', 'expected_value', 'probability'],
    createSchema: zod.insertCrmOpportunitySchema,
    updateSchema: zod.updateCrmOpportunitySchema,
  }))
  .route('/', registerResourceRoutesHono('/crm-contacts', {
    subject: 'Contact',
    table: 'crm_contacts',
    columns: [
      'id', 'account_id', 'account_name', 'full_name', 'designation', 'email', 'phone',
      'city', 'is_primary', 'notes',
      'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
    ],
    searchColumns: ['full_name', 'account_name', 'email', 'phone', 'designation'],
    filterColumns: ['account_id', 'is_primary', 'city'],
    sortAllowlist: ['created_at', 'updated_at', 'full_name', 'account_name'],
    createSchema: zod.insertCrmContactSchema,
    updateSchema: zod.updateCrmContactSchema,
  }))
  .route('/', registerResourceRoutesHono('/crm-activities', {
    subject: 'Activity',
    table: 'crm_activities',
    columns: [
      'id', 'activity_type', 'subject', 'related_to', 'related_id', 'due_date', 'status',
      'owner', 'notes',
      'created_by', 'updated_by', 'plant_id', 'version', 'created_at', 'updated_at',
    ],
    searchColumns: ['subject', 'related_to', 'owner'],
    filterColumns: ['activity_type', 'status', 'owner', 'related_to'],
    sortAllowlist: ['created_at', 'updated_at', 'due_date', 'subject'],
    createSchema: zod.insertCrmActivitySchema,
    updateSchema: zod.updateCrmActivitySchema,
  }));
}
