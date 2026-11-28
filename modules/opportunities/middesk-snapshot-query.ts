import "server-only";

// Versioned Business selection. Registrations are acquired first. Website data
// returned by intentional Business reads is retained without a dedicated request.
// https://docs.middesk.com/build/graphql — connections use first/after + pageInfo.
// Acquisition versions remain immutable. Compatible query corrections carry a
// separate selection revision and exact query hash in retained request/progress JSON.
export const MIDDESK_SNAPSHOT_QUERY_VERSION = 2;
export const businessSelection = `
adverseMediaScreening { createdAt exclusionSettings id results { createdAt id items { createdAt flags sourceName title updatedAt url } matchScore riskScores status updatedAt } updatedAt }
bankruptcies { businessId caseNumber caseUpdates chapter closedDate court debtors disposition filingDate id status }
createdAt
externalId
formation { createdAt date entityType sources { id metadata type } state updatedAt }
globalRegistrations { addresses businessId countryCode entityType fileNumber id jurisdiction jurisdictionDetails name officers registrationDate status statusDetails subStatus submitted }
id
industryClassification { categories { category classificationSystem highRisk mccCodes naicsCodes name prohibitedLabels score sector sicCodes } completedAt createdAt id status website { parked status url } }
liens { alternativeDesignation businessId collateral collateralType confirmationNumber continuationCutoffDate continuationEligibilityDate debtors fileNumber filedByAccount filingDate id lapseDate liabilityCents lienContinuations lienTermination loanPrincipalAmountCents negativePledge ownerId ownerType packetNumber securedParties source state status statusCategory type updatedDate }
litigations { caseName caseNumber caseStatus caseType filingDate id judgments { amountCents docketEntryDate id text } jurisdiction jurisdictionState parties { createdAt id litigationId name role updatedAt } partyType }
monitor { createdAt eventTypes { enabledAt status type } id }
name
politicallyExposedPersonScreening { createdAt id results { aliases birthName birthPlace citizenshipCountry dob employers hitType id memberships name professionalHistory score sourceUrls stakeholders } settings { matchScore people } updatedAt }
profiles { error externalId id matched metadata rating ratingCount status type updatedAt url }
risk { latestAssessmentId level reason score status }
riskyKeywordsRules { category description keywords severity }
status
subscription { createdAt eventTypes { enabledAt status type } id }
tags
tin { businessId error issued mismatch name tin tinType unknown updatedAt verified verifiedBy }
uniqueExternalId
updatedAt
watchlist { agencies { abbr name org } hitCount id lists { abbr agency agencyAbbr organization results { addresses { fullAddress } agencyInformationUrl agencyListUrl categories entityAliases entityName id listCountry listRegion listUrl listedAt score status url } title } people { businessId createdAt criminalRecords { cases { arrestDate arrestingAgency caseNumber caseType charges { category chargeType city county description dispositions legalCode offenseDate sentences state subcategory subsubcategory } courtCounty courtName fileDate status title } category id person state } firstName id kyc { decision provider providerExternalId result } kycStepUp { createdAt decision error id kycDocVId personId referenceId response updatedAt } lastName liens { alternativeDesignation businessId collateral collateralType confirmationNumber continuationCutoffDate continuationEligibilityDate debtors fileNumber filedByAccount filingDate id lapseDate liabilityCents lienContinuations lienTermination loanPrincipalAmountCents negativePledge ownerId ownerType packetNumber securedParties source state status statusCategory type updatedDate } litigations { caseName caseNumber caseStatus caseType filingDate id judgments { amountCents docketEntryDate id text } jurisdiction jurisdictionState parties { createdAt id litigationId name role updatedAt } partyType } middleName name nameSuffix peopleBankruptcies { caseLink caseNumber caseUpdates chapter closedDate court debtors disposition filingDate id personId status } sources { id metadata type } submitted titles { title } updatedAt } }
`;
export const MIDDESK_SELECTION_REVISION = "10n-971-1";
export const connectionSelections = {
  "peopleCore": "businessId createdAt firstName id lastName middleName name nameSuffix sources { id metadata type } submitted titles { title } updatedAt",
  "policyResults": "businessId createdAt details executed id matched name ownerId ownerType policyActionResults { details executed id policyAction { actionType id options policyVersionId } } result typeOf",
  "addresses": "addressLine1 addressLine2 businessId city cmra countryCode createdAt deliverabilityAnalysis { message subKey subType } deliverable fullAddress id isRegisteredAgent labels latitude locationCount longitude postalCode propertyType rating { indicators { description name rating type value } riskRating } registeredAgentName sources { id metadata type } state streetViewAvailable submitted updatedAt",
  "names": "businessId createdAt id name sources { id metadata type } submitted type updatedAt",
  "orders": "completedAt createdAt id package product startedAt status subproducts updatedAt",
  "people": "businessId createdAt criminalRecords { cases { arrestDate arrestingAgency caseNumber caseType charges { category chargeType city county description dispositions legalCode offenseDate sentences state subcategory subsubcategory } courtCounty courtName fileDate status title } category id person state } firstName id kyc { decision provider providerExternalId result } kycStepUp { createdAt decision error id kycDocVId personId referenceId response updatedAt } lastName liens { alternativeDesignation businessId collateral collateralType confirmationNumber continuationCutoffDate continuationEligibilityDate debtors fileNumber filedByAccount filingDate id lapseDate liabilityCents lienContinuations lienTermination loanPrincipalAmountCents negativePledge ownerId ownerType packetNumber securedParties source state status statusCategory type updatedDate } litigations { caseName caseNumber caseStatus caseType filingDate id judgments { amountCents docketEntryDate id text } jurisdiction jurisdictionState parties { createdAt id litigationId name role updatedAt } partyType } middleName name nameSuffix peopleBankruptcies { caseLink caseNumber caseUpdates chapter closedDate court debtors disposition filingDate id personId status } sources { id metadata type } submitted titles { title } updatedAt",
  "registrations": "addresses businessId entityType fileNumber id jurisdiction name officers registeredAgent registrationDate source state status statusDetails subStatus",
  "reviewTasks": "category key label message sources { id metadata type } status subKey subLabel"
} as const;
export type BusinessConnection = keyof typeof connectionSelections;
export const businessConnections: BusinessConnection[] = ["registrations", "peopleCore", "addresses", "names", "orders", "reviewTasks", "policyResults", "people"];
export function snapshotQuery(connection?: BusinessConnection) {
  return connection
    ? `query SnapshotPage($id: ID!, $after: String) { business(id: $id) { id uniqueExternalId externalId ${connection === "peopleCore" ? "people" : connection}(first: 3, after: $after) { nodes { ${connectionSelections[connection]} } pageInfo { hasNextPage endCursor hasPreviousPage startCursor } } } }`
    : `query SnapshotBusiness($id: ID!) { business(id: $id) { ${businessSelection} } }`;
}
