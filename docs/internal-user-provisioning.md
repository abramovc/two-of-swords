# Internal user provisioning

For the first administrator, follow `README.md` and `npm run setup:first-admin`.
Clerk identity alone never grants local workspace access. Bootstrap creates only
one invited admin with null Clerk binding and both special capabilities false.
Verified-email first login binds and activates it through the existing writer,
which also synchronizes the display name from Clerk. Configure a required first
name in Clerk and populate existing admitted profiles before first login. A
nonblank name is required by merchant completion-link issuance; the bootstrap
display name does not override an empty Clerk profile.
Subsequent users use the existing invite-user administration flow, which retains
membership checks and invitation receipts. Bootstrap cannot add another admin,
rebind an identity, or reactivate disabled membership. Operator approval for roles,
sensitive reveal, residual approval and partner Production access remains separate.

The internal organization slug is `two-of-swords-internal`. Its display name is
operator-selected during bootstrap. Do not create another slug to work around
access-pending; verify the local membership and verified Clerk email instead.
