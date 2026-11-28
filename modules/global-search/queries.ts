import "server-only";

import { sql } from "drizzle-orm";

import { getDb } from "@/db/client";
import { merchantVisibility } from "@/modules/merchants/access";
import { formatApplicationStatus } from "@/modules/applications/status";
import { opportunityVisibility } from "@/modules/opportunities/queries";
import { OPPORTUNITY_STATUSES, STATUS_VALUE } from "@/modules/opportunities/operations";
import { opportunityProviderLabels } from "@/modules/opportunities/reference";
import {
  GLOBAL_SEARCH_RESULT_LIMIT,
  GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE,
  type GlobalSearchResult
} from "@/modules/global-search/types";

export type GlobalSearchContext = {
  user: { id: string };
  organization: { id: string };
  membership: { role: "admin" | "standard" };
};

type SearchQueryInput = {
  appContext: GlobalSearchContext;
  query: string;
  db?: ReturnType<typeof getDb>;
};

type ApplicationSearchRow = {
  id: string;
  title: string | null;
  externalReference: string | null;
  status: string;
  assigneeName: string | null;
  assigneeEmail: string | null;
};

type MerchantSearchRow = {
  id: string;
  title: string;
  businessEmail: string | null;
  applicationCount: number;
};

type DocumentSearchRow = {
  applicationId: string;
  applicationTitle: string | null;
  externalReference: string | null;
  matchValue: string | null;
  matchKind: "file" | "request" | null;
};

type OnlineFormSearchRow = {
  id: string;
  title: string;
  status: string;
  submissionCount: number;
};

export function escapeGlobalSearchLikePattern(value: string) {
  return value.replace(/[\\%_]/g, "\\$&");
}

function applicationReference(id: string, externalReference: string | null) {
  return externalReference?.trim() || `APP-${id.slice(0, 8).toUpperCase()}`;
}

function displayPerson(name: string | null, email: string | null) {
  return name?.trim() || email?.trim() || null;
}

function formatOnlineFormStatus(status: string) {
  return status
    .replace(/[_-]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

async function searchApplications({ appContext, query, db = getDb() }: SearchQueryInput) {
  const pattern = `%${escapeGlobalSearchLikePattern(query)}%`;
  const prefixPattern = `${escapeGlobalSearchLikePattern(query)}%`;
  const standardVisibility =
    appContext.membership.role === "admin"
      ? sql``
      : sql`and (application.owner_user_id = ${appContext.user.id} or application.assignee_user_id = ${appContext.user.id})`;
  const result = await db.execute<ApplicationSearchRow>(sql`
    with candidates as (
      select
        application.id,
        application.external_reference as "externalReference",
        application.status,
        assignee.name as "assigneeName",
        assignee.email as "assigneeEmail",
        merchant.dba_name as "merchantDbaName",
        merchant.legal_name as "merchantLegalName",
        merchant.business_email as "merchantBusinessEmail",
        application.draft_data -> 'business' ->> 'dba' as "draftDbaName",
        application.draft_data -> 'business' ->> 'legalName' as "draftLegalName",
        latest_session.autosave_data -> 'business' ->> 'dba' as "publicDbaName",
        latest_session.autosave_data -> 'business' ->> 'legalName' as "publicLegalName",
        latest_session.email as "publicEmail",
        coalesce(
          nullif(trim(merchant.display_name), ''),
          nullif(trim(merchant.dba_name), ''),
          nullif(trim(merchant.legal_name), ''),
          nullif(trim(application.draft_data -> 'business' ->> 'dba'), ''),
          nullif(trim(application.draft_data -> 'business' ->> 'legalName'), ''),
          nullif(trim(latest_session.autosave_data -> 'business' ->> 'dba'), ''),
          nullif(trim(latest_session.autosave_data -> 'business' ->> 'legalName'), ''),
          nullif(trim(latest_session.email), '')
        ) as title,
        application.updated_at as "updatedAt"
      from applications as application
      left join merchants as merchant
        on merchant.id = application.merchant_id
       and merchant.organization_id = application.organization_id
      left join users as assignee
        on assignee.id = application.assignee_user_id
      left join lateral (
        select
          public_session.email,
          public_session.autosave_data
        from public_submission_sessions as public_session
        left join individual_packet_completion_links as packet_link
          on packet_link.id = public_session.individual_packet_completion_link_id
         and packet_link.organization_id = public_session.organization_id
        where public_session.organization_id = application.organization_id
          and (
            public_session.converted_application_id = application.id
            or packet_link.application_id = application.id
          )
        order by
          case when public_session.status = 'submitted' then 0 else 1 end,
          public_session.created_at desc,
          public_session.id desc
        limit 1
      ) as latest_session on true
      where application.organization_id = ${appContext.organization.id}
        and application.archived_at is null
        ${standardVisibility}
    )
    select
      id,
      title,
      "externalReference",
      status,
      "assigneeName",
      "assigneeEmail"
    from candidates
    where
      id::text ilike ${pattern}
      or coalesce("externalReference", '') ilike ${pattern}
      or coalesce(title, '') ilike ${pattern}
      or coalesce("merchantDbaName", '') ilike ${pattern}
      or coalesce("merchantLegalName", '') ilike ${pattern}
      or coalesce("merchantBusinessEmail", '') ilike ${pattern}
      or coalesce("draftDbaName", '') ilike ${pattern}
      or coalesce("draftLegalName", '') ilike ${pattern}
      or coalesce("publicDbaName", '') ilike ${pattern}
      or coalesce("publicLegalName", '') ilike ${pattern}
      or coalesce("publicEmail", '') ilike ${pattern}
    order by
      case
        when lower(coalesce(title, '')) = lower(${query})
          or lower(coalesce("externalReference", '')) = lower(${query}) then 0
        when coalesce(title, '') ilike ${prefixPattern}
          or coalesce("externalReference", '') ilike ${prefixPattern} then 1
        else 2
      end,
      "updatedAt" desc,
      id asc
    limit ${GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE}
  `);

  return result.rows.map((row): GlobalSearchResult => {
    const reference = applicationReference(row.id, row.externalReference);
    const assignee = displayPerson(row.assigneeName, row.assigneeEmail);

    return {
      id: row.id,
      type: "application",
      title: row.title?.trim() || `Application ${reference}`,
      meta: [
        formatApplicationStatus(row.status),
        assignee ? `Assignee ${assignee}` : null,
        `App #${reference}`
      ]
        .filter(Boolean)
        .join(" · "),
      destination: `/applications/${encodeURIComponent(row.id)}`
    };
  });
}

async function searchMerchants({ appContext, query, db = getDb() }: SearchQueryInput) {
  const pattern = `%${escapeGlobalSearchLikePattern(query)}%`;
  const prefixPattern = `${escapeGlobalSearchLikePattern(query)}%`;
  const standardApplicationVisibility =
    appContext.membership.role === "admin"
      ? sql``
      : sql`and (visible_application.owner_user_id = ${appContext.user.id} or visible_application.assignee_user_id = ${appContext.user.id})`;
  const result = await db.execute<MerchantSearchRow>(sql`
    select
      merchants.id,
      coalesce(nullif(trim(merchants.display_name), ''), nullif(trim(merchants.dba_name), ''), merchants.legal_name, 'Merchant') as title,
      merchants.business_email as "businessEmail",
      (
        select count(*)::int
        from applications as visible_application
        where visible_application.organization_id = merchants.organization_id
          and visible_application.merchant_id = merchants.id
          and visible_application.archived_at is null
          ${standardApplicationVisibility}
      ) as "applicationCount"
    from merchants
    where ${merchantVisibility(appContext)}
      and (
        merchants.id::text ilike ${pattern}
        or merchants.display_name ilike ${pattern}
        or merchants.legal_name ilike ${pattern}
        or coalesce(merchants.dba_name, '') ilike ${pattern}
        or coalesce(merchants.business_email, '') ilike ${pattern}
      )
    order by
      case
        when lower(coalesce(nullif(trim(merchants.display_name), ''), nullif(trim(merchants.dba_name), ''), merchants.legal_name, 'Merchant')) = lower(${query}) then 0
        when coalesce(nullif(trim(merchants.display_name), ''), nullif(trim(merchants.dba_name), ''), merchants.legal_name, 'Merchant') ilike ${prefixPattern} then 1
        else 2
      end,
      merchants.updated_at desc,
      merchants.id asc
    limit ${GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE}
  `);

  return result.rows.map((row): GlobalSearchResult => {
    const count = Number(row.applicationCount);
    const countLabel = `${count} application${count === 1 ? "" : "s"}`;

    return {
      id: row.id,
      type: "merchant",
      title: row.title,
      meta: ["Merchant", row.businessEmail?.trim() || null, countLabel]
        .filter(Boolean)
        .join(" · "),
      destination: `/merchants/${encodeURIComponent(row.id)}`
    };
  });
}

async function searchDocuments({ appContext, query, db = getDb() }: SearchQueryInput) {
  const escapedQuery = escapeGlobalSearchLikePattern(query);
  const pattern = `%${escapedQuery}%`;
  const prefixPattern = `${escapedQuery}%`;
  const standardVisibility =
    appContext.membership.role === "admin"
      ? sql``
      : sql`and (application.owner_user_id = ${appContext.user.id} or application.assignee_user_id = ${appContext.user.id})`;
  const result = await db.execute<DocumentSearchRow>(sql`
    with visible_applications as (
      select
        application.id,
        application.organization_id,
        application.external_reference,
        application.updated_at,
        merchant.dba_name as merchant_dba_name,
        merchant.legal_name as merchant_legal_name,
        application.draft_data -> 'business' ->> 'dba' as draft_dba_name,
        application.draft_data -> 'business' ->> 'legalName' as draft_legal_name,
        latest_session.autosave_data -> 'business' ->> 'dba' as public_dba_name,
        latest_session.autosave_data -> 'business' ->> 'legalName' as public_legal_name,
        coalesce(
          nullif(trim(merchant.display_name), ''),
          nullif(trim(merchant.dba_name), ''),
          nullif(trim(merchant.legal_name), ''),
          nullif(trim(application.draft_data -> 'business' ->> 'dba'), ''),
          nullif(trim(application.draft_data -> 'business' ->> 'legalName'), ''),
          nullif(trim(latest_session.autosave_data -> 'business' ->> 'dba'), ''),
          nullif(trim(latest_session.autosave_data -> 'business' ->> 'legalName'), ''),
          nullif(trim(latest_session.email), '')
        ) as application_title,
        merchant.business_email,
        latest_session.email as public_submission_email
      from applications as application
      left join merchants as merchant
        on merchant.id = application.merchant_id
       and merchant.organization_id = application.organization_id
      left join lateral (
        select
          public_session.email,
          public_session.autosave_data
        from public_submission_sessions as public_session
        left join individual_packet_completion_links as packet_link
          on packet_link.id = public_session.individual_packet_completion_link_id
         and packet_link.organization_id = public_session.organization_id
        where public_session.organization_id = application.organization_id
          and (
            public_session.converted_application_id = application.id
            or packet_link.application_id = application.id
          )
        order by
          case when public_session.status = 'submitted' then 0 else 1 end,
          public_session.created_at desc,
          public_session.id desc
        limit 1
      ) as latest_session on true
      where application.organization_id = ${appContext.organization.id}
        and application.archived_at is null
        ${standardVisibility}
    ), matches as (
      select
        visible_application.*,
        document_match.value as "matchValue",
        document_match.kind as "matchKind",
        document_match.rank as "documentRank",
        case
          when lower(coalesce(visible_application.application_title, '')) = lower(${query})
            or lower(coalesce(visible_application.external_reference, '')) = lower(${query}) then 0
          when coalesce(visible_application.application_title, '') ilike ${prefixPattern}
            or coalesce(visible_application.external_reference, '') ilike ${prefixPattern} then 1
          when visible_application.id::text ilike ${pattern}
            or coalesce(visible_application.application_title, '') ilike ${pattern}
            or coalesce(visible_application.external_reference, '') ilike ${pattern}
            or coalesce(visible_application.merchant_dba_name, '') ilike ${pattern}
            or coalesce(visible_application.merchant_legal_name, '') ilike ${pattern}
            or coalesce(visible_application.draft_dba_name, '') ilike ${pattern}
            or coalesce(visible_application.draft_legal_name, '') ilike ${pattern}
            or coalesce(visible_application.public_dba_name, '') ilike ${pattern}
            or coalesce(visible_application.public_legal_name, '') ilike ${pattern}
            or coalesce(visible_application.business_email, '') ilike ${pattern}
            or coalesce(visible_application.public_submission_email, '') ilike ${pattern} then 2
          else 3
        end as "applicationRank"
      from visible_applications as visible_application
      left join lateral (
        select candidate.value, candidate.kind, candidate.rank
        from (
          select
            request_row.label as value,
            'request'::text as kind,
            case
              when lower(request_row.label) = lower(${query}) then 0
              when request_row.label ilike ${prefixPattern} then 1
              else 2
            end as rank,
            request_row.updated_at as "updatedAt",
            request_row.id
          from document_request_rows as request_row
          where request_row.organization_id = visible_application.organization_id
            and request_row.status = 'active'
            and request_row.label ilike ${pattern}
            and (
              request_row.application_id = visible_application.id
              or (
                request_row.scope_type = 'application'
                and request_row.scope_id = visible_application.id
              )
              or exists (
                select 1
                from public_submission_sessions as linked_session
                left join individual_packet_completion_links as linked_packet
                  on linked_packet.id = linked_session.individual_packet_completion_link_id
                 and linked_packet.organization_id = linked_session.organization_id
                where linked_session.organization_id = visible_application.organization_id
                  and linked_session.id = coalesce(
                    request_row.public_submission_session_id,
                    case
                      when request_row.scope_type = 'public_submission_session'
                      then request_row.scope_id
                      else null
                    end
                  )
                  and (
                    linked_session.converted_application_id = visible_application.id
                    or linked_packet.application_id = visible_application.id
                  )
              )
            )

          union all

          select
            file.safe_display_filename as value,
            'file'::text as kind,
            case
              when lower(file.safe_display_filename) = lower(${query}) then 0
              when file.safe_display_filename ilike ${prefixPattern} then 1
              else 2
            end as rank,
            file.updated_at as "updatedAt",
            file.id
          from public_submission_documents as file
          where file.organization_id = visible_application.organization_id
            and file.status = 'uploaded'
            and file.deleted_at is null
            and file.safe_display_filename ilike ${pattern}
            and (
              file.application_id = visible_application.id
              or exists (
                select 1
                from public_submission_sessions as linked_session
                left join individual_packet_completion_links as linked_packet
                  on linked_packet.id = linked_session.individual_packet_completion_link_id
                 and linked_packet.organization_id = linked_session.organization_id
                where linked_session.organization_id = visible_application.organization_id
                  and linked_session.id = file.public_submission_session_id
                  and (
                    linked_session.converted_application_id = visible_application.id
                    or linked_packet.application_id = visible_application.id
                  )
              )
              or exists (
                select 1
                from document_request_rows as linked_request
                where linked_request.id = file.document_request_row_id
                  and linked_request.organization_id = visible_application.organization_id
                  and linked_request.status = 'active'
                  and (
                    linked_request.application_id = visible_application.id
                    or (
                      linked_request.scope_type = 'application'
                      and linked_request.scope_id = visible_application.id
                    )
                    or exists (
                      select 1
                      from public_submission_sessions as request_session
                      left join individual_packet_completion_links as request_packet
                        on request_packet.id = request_session.individual_packet_completion_link_id
                       and request_packet.organization_id = request_session.organization_id
                      where request_session.organization_id = visible_application.organization_id
                        and request_session.id = coalesce(
                          linked_request.public_submission_session_id,
                          case
                            when linked_request.scope_type = 'public_submission_session'
                            then linked_request.scope_id
                            else null
                          end
                        )
                        and (
                          request_session.converted_application_id = visible_application.id
                          or request_packet.application_id = visible_application.id
                        )
                    )
                  )
              )
            )
        ) as candidate
        order by candidate.rank asc, candidate."updatedAt" desc, candidate.id asc
        limit 1
      ) as document_match on true
    )
    select
      id as "applicationId",
      application_title as "applicationTitle",
      external_reference as "externalReference",
      "matchValue",
      "matchKind"
    from matches
    where "applicationRank" < 3 or "matchValue" is not null
    order by
      least("applicationRank", coalesce("documentRank", 3)) asc,
      updated_at desc,
      id asc
    limit ${GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE}
  `);

  return result.rows.map((row): GlobalSearchResult => {
    const reference = applicationReference(row.applicationId, row.externalReference);
    const applicationTitle = row.applicationTitle?.trim() || `Application ${reference}`;
    const matchValue = row.matchValue?.trim();

    return {
      id: row.applicationId,
      type: "document",
      title: matchValue ? `${applicationTitle} — ${matchValue}` : `${applicationTitle} — Documents`,
      meta: [
        "Documents",
        row.matchKind === "file"
          ? "File"
          : row.matchKind === "request"
            ? "Request"
            : "Workspace",
        `App #${reference}`
      ].join(" · "),
      destination: `/documents/${encodeURIComponent(row.applicationId)}`
    };
  });
}

async function searchOnlineForms({ appContext, query, db = getDb() }: SearchQueryInput) {
  const pattern = `%${escapeGlobalSearchLikePattern(query)}%`;
  const prefixPattern = `${escapeGlobalSearchLikePattern(query)}%`;
  const standardVisibility =
    appContext.membership.role === "admin"
      ? sql``
      : sql`and (online_form.created_by_user_id = ${appContext.user.id} or online_form.assigned_agent_user_id = ${appContext.user.id})`;
  const result = await db.execute<OnlineFormSearchRow>(sql`
    select
      online_form.id,
      coalesce(nullif(online_form.name, ''), 'Untitled form') as title,
      online_form.status,
      (
        select count(*)::int
        from public_submission_sessions as public_session
        where public_session.online_application_form_id = online_form.id
          and public_session.organization_id = online_form.organization_id
          and public_session.status in ('submitted', 'converted')
      ) as "submissionCount"
    from online_application_forms as online_form
    where online_form.organization_id = ${appContext.organization.id}
      ${standardVisibility}
      and (
        online_form.id::text ilike ${pattern}
        or online_form.name ilike ${pattern}
        or coalesce(online_form.public_title, '') ilike ${pattern}
        or online_form.slug ilike ${pattern}
      )
    order by
      case
        when lower(online_form.name) = lower(${query})
          or lower(coalesce(online_form.public_title, '')) = lower(${query})
          or lower(online_form.slug) = lower(${query}) then 0
        when online_form.name ilike ${prefixPattern}
          or coalesce(online_form.public_title, '') ilike ${prefixPattern}
          or online_form.slug ilike ${prefixPattern} then 1
        else 2
      end,
      online_form.updated_at desc,
      online_form.id asc
    limit ${GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE}
  `);

  return result.rows.map((row): GlobalSearchResult => {
    const submissionCount = Number(row.submissionCount);

    return {
      id: row.id,
      type: "form",
      title: row.title,
      meta: [
        "Form",
        `${submissionCount} submission${submissionCount === 1 ? "" : "s"}`,
        formatOnlineFormStatus(row.status)
      ].join(" · "),
      destination: `/online-forms/${encodeURIComponent(row.id)}`
    };
  });
}

async function searchOpportunities({ appContext, query, db = getDb() }: SearchQueryInput) {
  const pattern = `%${escapeGlobalSearchLikePattern(query)}%`;
  const prefixPattern = `${escapeGlobalSearchLikePattern(query)}%`;
  const actor = { organizationId: appContext.organization.id, userId: appContext.user.id };
  const result = await db.execute<{
    id: string; title: string; status: string; archived: boolean;
    ownerUserId: string | null; ownerName: string | null; ownerEmail: string | null;
  }>(sql`
    with candidates as (
      select opportunity.id, opportunity.status, opportunity.updated_at,
        opportunity.archived_at is not null as archived,
        opportunity.owner_user_id as "ownerUserId",
        owner.name as "ownerName", owner.email as "ownerEmail",
        identity.legal_name, identity.dba, identity.email,
        coalesce(identity.legal_name,
          case when not (opportunity.working_state->'fields' ? 'business_legal_name')
            then correlation.name end,
          'Opportunity') as title
      from opportunities opportunity
      left join users owner on owner.id = opportunity.owner_user_id
      cross join lateral (
        select max(value) filter (where field_id = 'business_legal_name') as legal_name,
          max(value) filter (where field_id = 'business_dba') as dba,
          max(value) filter (where field_id = 'business_email') as email
        from (
          -- SQL projection of effectiveOpportunityFields/projectOpportunityRow for
          -- these three text fields only. Presence, not COALESCE, preserves clears.
          select field_id, nullif(btrim(case
            when not (opportunity.working_state->'fields' ? field_id)
              then opportunity.intake->>field_id
            when (
              current->'origin'->>'class' = 'merchant'
              or (current->'origin'->>'class' = 'internal'
                and nullif(btrim(current->'origin'->>'actorName'), '') is not null)
              or (current->'origin'->>'class' = 'intake'
                and current->'origin'->>'source' = 'payline_website')
              or (current->'origin'->>'class' = 'provider'
                and current->'origin'->>'source' in (${sql.join([...opportunityProviderLabels].map((label) => sql`${label}`), sql`, `)}))
              ) then current->>'value'
            end), '') as value
          from (values ('business_legal_name'), ('business_dba'), ('business_email')) fields(field_id)
          cross join lateral (select opportunity.working_state->'fields'->field_id as entry) working
          cross join lateral (select entry->'current' as current) selected
        ) effective
      ) identity
      left join lateral (
        -- Same allowed correlation shape and upstream-first fallback as
        -- opportunityCorrelation. No provider payload is returned or searched.
        select btrim(candidate->'selectedCandidate'->>'name') as name
        from (values (1, opportunity.upstream_autocomplete),
          (2, opportunity.internal_autocomplete)) correlations(priority, candidate)
        where jsonb_typeof(candidate->'candidateReference') = 'string'
          and length(candidate->>'candidateReference') <= 256
          and nullif(btrim(candidate->>'candidateReference'), '') is not null
          and jsonb_typeof(candidate->'selectedCandidate'->'name') = 'string'
          and nullif(btrim(candidate->'selectedCandidate'->>'name'), '') is not null
          and not exists (
            select 1 from unnest(array['name', 'address', 'city', 'state', 'postalCode', 'entityType']) key
            where candidate->'selectedCandidate' ? key and (
              jsonb_typeof(candidate->'selectedCandidate'->key) <> 'string'
              or length(candidate->'selectedCandidate'->>key) > 2000)
          )
        order by priority limit 1
      ) correlation on true
      where ${opportunityVisibility(actor)}
    )
    select id, title, status, archived, "ownerUserId", "ownerName", "ownerEmail"
    from candidates
    where id::text ilike ${pattern} or title ilike ${pattern}
      or legal_name ilike ${pattern} or dba ilike ${pattern} or email ilike ${pattern}
    order by case
      when lower(title) = lower(${query}) or lower(dba) = lower(${query})
        or lower(email) = lower(${query}) or id::text = lower(${query}) then 0
      when title ilike ${prefixPattern} or dba ilike ${prefixPattern}
        or email ilike ${prefixPattern} or id::text ilike ${prefixPattern} then 1
      else 2 end,
      updated_at desc, id asc
    limit ${GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE}
  `);

  return result.rows.map((row): GlobalSearchResult => ({
    id: row.id,
    type: "opportunity",
    title: row.title,
    meta: [
      OPPORTUNITY_STATUSES.find((status) => STATUS_VALUE[status] === row.status),
      row.archived ? "Archived" : null,
      `Owner ${displayPerson(row.ownerName, row.ownerEmail) ?? row.ownerUserId ?? "Unassigned"}`,
      `ID ${row.id.slice(0, 8)}`
    ].filter(Boolean).join(" · "),
    destination: `/opportunities/${encodeURIComponent(row.id)}`
  }));
}

export async function searchPartners({appContext,query,db=getDb()}:SearchQueryInput):Promise<GlobalSearchResult[]> {
 const pattern=`%${escapeGlobalSearchLikePattern(query)}%`;
 const result=await db.execute<{id:string;name:string;kind:string}>(sql`select p.id,coalesce(p.business_name,p.name) as name,p.kind from earnings_payees p where p.organization_id=${appContext.organization.id} and exists(select 1 from organization_memberships member join users viewer on viewer.id=member.user_id where member.organization_id=p.organization_id and member.user_id=${appContext.user.id} and member.status='active' and (member.role='admin' or (p.user_id=viewer.id and p.user_link_evidence is not null and viewer.clerk_user_id is not null))) and (p.name ilike ${pattern} or p.email ilike ${pattern} or p.business_name ilike ${pattern}) order by case when lower(p.name)=lower(${query}) then 0 else 1 end,lower(p.name),p.id limit ${GLOBAL_SEARCH_RESULT_LIMIT_PER_TYPE}`);
 return result.rows.map(p=>({id:p.id,type:'partner',title:p.name,meta:p.kind==='agent'?'Agent':'Referral Partner',destination:`/partners/${encodeURIComponent(p.id)}`}));
}

export async function searchGlobalSearch(input: SearchQueryInput) {
  const [applications, merchants, documents, forms, opportunities, partners] = await Promise.all([
    searchApplications(input),
    searchMerchants(input),
    searchDocuments(input),
    searchOnlineForms(input),
    searchOpportunities(input),
    searchPartners(input)
  ]);

  return [...applications, ...merchants, ...documents, ...forms, ...opportunities, ...partners].slice(
    0,
    GLOBAL_SEARCH_RESULT_LIMIT
  );
}
