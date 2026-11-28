import "server-only";
// Existing local identity authority, not an employee classifier or provisioning path.
// Callers bind m/u aliases and organization scope; mutations lock both rows.
export const verifiedBonusUserSql = `m.status='active' and u.clerk_user_id is not null
  and u.email=lower(btrim(u.email))
  and not exists(select 1 from users duplicate where duplicate.id<>u.id
    and (duplicate.clerk_user_id=u.clerk_user_id or lower(btrim(duplicate.email))=u.email))`;
