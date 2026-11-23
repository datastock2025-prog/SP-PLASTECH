import { z } from 'zod';
import {
  Lead,
  Opportunity,
  Account,
  Contact,
  Activity,
  CustomerInquiry,
  Quotation,
  SampleRequest,
  CustomerComplaint,
  CustomerDocument,
  CustomerSegmentation,
  CrmReportTemplate,
  CrmSettingsConfig,
  CrmRolePermission,
  LeadStatus,
  OpportunityStage,
  ProductInterestType,
  ActivityType,
  ActivityStatus,
  CustomerDocumentType,
  Complaint,
  ComplaintSeverity,
  ComplaintStatus,
  QuotationStatus,
  SampleApprovalStatus,
} from '@/src/types/crm';
export type { SalesOrder } from '@/src/types';

export {
  LeadSchema,
  CreateLeadInputSchema,
  UpdateLeadInputSchema,
  OpportunitySchema,
  CreateOpportunityInputSchema,
  UpdateOpportunityInputSchema,
  CustomerInquirySchema,
  ComplaintSchema,
  LeadStatusEnum,
  OpportunityStageEnum,
  // §1G Rule #15: the CRM order-summary projection is DERIVED from the sales contract.
  CrmSalesOrderProjectionSchema,
} from '@/packages/contracts/crm';

export type {
  LeadContract,
  CreateLeadContract,
  UpdateLeadContract,
  OpportunityContract,
  CreateOpportunityContract,
  UpdateOpportunityContract,
  CustomerInquiryContract,
  ComplaintContract,
} from '@/packages/contracts/crm';

export const leadFormSchema = z.object({
  leadName: z.string().min(1, 'Lead name is required'),
  companyName: z.string().min(1, 'Company name is required'),
  contactPerson: z.string().min(1, 'Contact person is required'),
  email: z.string().email('Valid email is required').optional().or(z.literal('')),
  phone: z.string().optional(),
  city: z.string().default('Ahmedabad'),
  status: z.enum(['New', 'Contacted', 'Qualified', 'Unqualified', 'Converted', 'Lost', 'Duplicate', 'On Hold']).default('New'),
  source: z.string().default('Website Inquiry'),
  estimatedValue: z.number().min(0).default(0),
});

export type LeadFormValues = z.infer<typeof leadFormSchema>;

export type {
  Lead,
  Opportunity,
  Account,
  Contact,
  Activity,
  CustomerInquiry,
  Quotation,
  SampleRequest,
  CustomerComplaint,
  CustomerDocument,
  CustomerSegmentation,
  CrmReportTemplate,
  CrmSettingsConfig,
  CrmRolePermission,
  LeadStatus,
  OpportunityStage,
  ProductInterestType,
  ActivityType,
  ActivityStatus,
  CustomerDocumentType,
  Complaint,
  ComplaintSeverity,
  ComplaintStatus,
  QuotationStatus,
  SampleApprovalStatus,
};
