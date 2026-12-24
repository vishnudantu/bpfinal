/**
 * Models whose rows belong to exactly one tenant.
 *
 * GENERATED FILE - do not edit by hand.
 * Source: prisma/schema.prisma (every model declaring a `tenantId` field).
 * Regenerate: node scripts/generate-tenant-models.cjs
 *
 * Deliberately excluded because they are platform-wide by design:
 *   Tenant, Role, Permission, RolePermission, RoleAssignment, SessionToken,
 *   and User (an identity table that is tenant-scoped for reads in lib/tenant-prisma).
 */
export const TENANT_OWNED_MODELS = [
  'AcademyCohort',
  'AdminInvitation',
  'Affiliation',
  'Allocation',
  'AllocationItem',
  'ApprovalDecision',
  'ApprovalStep',
  'ApprovalStepDefinition',
  'ApprovalWorkflow',
  'Assessment',
  'AuditEvent',
  'BattingLine',
  'BowlingLine',
  'CohortMember',
  'Competition',
  'DevelopmentPlan',
  'DevelopmentReview',
  'DistributionBatch',
  'Document',
  'DocumentVersion',
  'Edition',
  'EligibilityCheck',
  'ExportJob',
  'FieldingLine',
  'Fixture',
  'GateScan',
  'ImportJob',
  'ImportRow',
  'InventoryPool',
  'Match',
  'MatchSession',
  'Membership',
  'NetSession',
  'Nomination',
  'NotificationLog',
  'NotificationTemplate',
  'Official',
  'OfficialAppointment',
  'Organisation',
  'OrgUnit',
  'Person',
  'PersonGuardian',
  'PlayerRegistration',
  'PlayerTransfer',
  'Position',
  'PositionAppointment',
  'ProvisioningJob',
  'QuotaAllocation',
  'QuotaPool',
  'QuotaTemplate',
  'QuotaTransfer',
  'Recusal',
  'RegistrationAction',
  'RegistrationEligibility',
  'Request',
  'RequestAttachment',
  'RequestComment',
  'Requester',
  'RequesterMergeLog',
  'RequestItem',
  'RequestReminder',
  'ReviewQuestion',
  'ReviewResponse',
  'RoleGrant',
  'Scorecard',
  'Season',
  'Selection',
  'SessionAttendance',
  'SkillBaseline',
  'Squad',
  'SquadHandover',
  'SquadMember',
  'SystemSetting',
  'Team',
  'TeamEntry',
  'TenantProfile',
  'TicketCategory',
  'TicketHandover',
  'TicketIssuance',
  'TicketReturn',
  'TicketSerial',
  'TicketValidity',
  'Venue',
] as const

export type TenantOwnedModel = (typeof TENANT_OWNED_MODELS)[number]

const TENANT_OWNED_MODEL_SET = new Set<string>(TENANT_OWNED_MODELS)

export function isTenantOwnedModel(model: string | undefined): model is TenantOwnedModel {
  return model !== undefined && TENANT_OWNED_MODEL_SET.has(model)
}
