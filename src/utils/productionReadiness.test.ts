import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DEMO_SEED_STATE } from '../data/demoSeed';
import { buildNiaScopedDataset } from '../services/niaService';
import { migrateOrganizationToSupabase } from '../services/supabaseRepository';
import {
  checkOrganizationQuota,
  enforceServerNiaDatasetScope,
  normalizeStorageObjectPath,
  validateLocalSnapshotForMigration,
  type VerifiedSessionContext,
} from './rbacPolicy';
import { ServerAuthStore } from './serverAuthStore';

test('Migrations SQL 0001..0004 respectent les garde-fous sécurité, RPC, anti-escalade et cross-tenant', () => {
  const migrationsDir = path.resolve(process.cwd(), 'supabase', 'migrations');
  const files = fs
    .readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  assert.ok(files.length >= 4, 'Les 4 migrations SQL versionnées doivent être présentes');

  const sql004 = fs.readFileSync(
    path.join(migrationsDir, '202611280004_btp_pro_security_hardening_and_collab.sql'),
    'utf8'
  );

  // Tables collaborateurs, membres projet & abonnements
  assert.match(sql004, /CREATE TABLE IF NOT EXISTS public\.subscriptions/i);
  assert.match(sql004, /CREATE TABLE IF NOT EXISTS public\.project_members/i);
  assert.match(sql004, /CREATE TABLE IF NOT EXISTS public\.invitations/i);

  // Trigger auth.users & anti-escalade sur INSERT OR UPDATE
  assert.match(sql004, /CREATE OR REPLACE FUNCTION public\.btp_handle_new_auth_user/i);
  assert.match(sql004, /AFTER INSERT ON auth\.users/i);
  assert.match(sql004, /BEFORE INSERT OR UPDATE ON public\.profiles/i);
  assert.match(sql004, /app\.btp_internal_provisioning/i);

  // Contraintes cross-tenant sur tables enfants + FKs composites
  assert.match(sql004, /CREATE OR REPLACE FUNCTION public\.btp_enforce_same_organization_fk/i);
  assert.match(sql004, /uq_projects_org_id UNIQUE \(organization_id, id\)/i);

  // RPCs durcis avec contrôle auth.uid() IS NULL et REVOKE/GRANT strict
  assert.match(sql004, /auth\.uid\(\) IS NULL/);
  assert.match(sql004, /REVOKE ALL ON FUNCTION public\.btp_receive_purchase_order\(text, text, jsonb, boolean, text\) FROM PUBLIC, anon;/i);
  assert.match(sql004, /GRANT EXECUTE ON FUNCTION public\.btp_receive_purchase_order\(text, text, jsonb, boolean, text\) TO authenticated;/i);
  assert.match(sql004, /REVOKE ALL ON FUNCTION public\.btp_accept_invitation\(text\) FROM PUBLIC, anon;/i);
  assert.match(sql004, /GRANT EXECUTE ON FUNCTION public\.btp_accept_invitation\(text\) TO authenticated;/i);
  assert.match(sql004, /SET search_path = public/i);
});

test('ServerAuthStore en mode production désactive les comptes démo et bloque issueDemoSession', () => {
  const prodStore = new ServerAuthStore('prod-secret-32-chars-minimum-btp-pro', {
    demoModeEnabled: false,
  });
  assert.equal(prodStore.isDemoModeEnabled(), false);

  const demoAttempt = prodStore.issueDemoSession({
    organizationId: 'org-entreprise-teranga',
    role: 'admin',
  });
  assert.equal(demoAttempt.ok, false);
  if (!demoAttempt.ok) {
    assert.equal(demoAttempt.status, 403);
    assert.equal(demoAttempt.code, 'DEMO_MODE_DISABLED');
  }

  // Un compte démo ne doit pas exister en mode production
  const demoLoginAttempt = prodStore.loginWithPassword({
    email: 'm.sall@terangabtp.sn',
    password: 'anything',
  });
  assert.equal(demoLoginAttempt.ok, false);
});

test('Cycle complet invitations collaborateurs : création, quota, usage unique, révocation, isolation et anti-escalade', () => {
  const store = new ServerAuthStore('invite-test-secret-32-chars-minimum', {
    demoModeEnabled: false,
  });

  const ownerA = store.registerAccount({
    name: 'Amadou Diallo',
    email: 'amadou@diallobtp.sn',
    password: 'PasswordA#2026',
    accountType: 'entreprise',
    organizationName: 'Diallo Construction',
  });
  assert.equal(ownerA.ok, true);
  if (!ownerA.ok) return;

  const ownerB = store.registerAccount({
    name: 'Fatou Ndiaye',
    email: 'fatou@ndiayebtp.sn',
    password: 'PasswordB#2026',
    accountType: 'entreprise',
    organizationName: 'Ndiaye Travaux',
  });
  assert.equal(ownerB.ok, true);
  if (!ownerB.ok) return;

  // Quota = 1 utilisateur -> propriétaire déjà compté -> invitation bloquée
  const blockedQuota = store.createInvitation({
    actorSession: ownerA.session,
    email: 'chef@diallobtp.sn',
    fullName: 'Chef Chantier',
    role: 'chef_chantier',
    maxUsersQuota: 1,
  });
  assert.equal(blockedQuota.ok, false);
  if (!blockedQuota.ok) assert.equal(blockedQuota.code, 'USER_QUOTA_EXCEEDED');

  // Création d'une invitation client avec affectation stricte au projet 'proj-villa-a'
  const created = store.createInvitation({
    actorSession: ownerA.session,
    email: 'client.villa@exemple.sn',
    fullName: 'Client Villa',
    role: 'client',
    projectIds: ['proj-villa-a'],
    maxUsersQuota: 5,
  });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.ok(created.inviteToken.startsWith('btp_inv_'));

  // Acceptation par le client -> rattaché uniquement à Diallo Construction
  const accepted = store.acceptInvitation({
    token: created.inviteToken,
    name: 'Client Villa A',
    password: 'ClientPass#2026',
  });
  assert.equal(accepted.ok, true);
  if (!accepted.ok) return;
  assert.equal(accepted.session.organizationId, ownerA.session.organizationId);
  assert.equal(accepted.session.role, 'client');
  assert.deepEqual(accepted.projectIds, ['proj-villa-a']);

  // Réutilisation du même jeton bloquée (usage unique)
  const reuse = store.acceptInvitation({
    token: created.inviteToken,
    name: 'Attaquant',
    password: 'HackerPass#2026',
  });
  assert.equal(reuse.ok, false);

  // Un client ne peut PAS créer d'invitation
  const clientInvite = store.createInvitation({
    actorSession: accepted.session,
    email: 'autre@diallobtp.sn',
    role: 'ouvrier',
  });
  assert.equal(clientInvite.ok, false);
  if (!clientInvite.ok) assert.equal(clientInvite.status, 403);

  // Révocation puis tentative d'acceptation refusée
  const inv2 = store.createInvitation({
    actorSession: ownerA.session,
    email: 'magasinier@diallobtp.sn',
    role: 'magasinier',
    maxUsersQuota: 5,
  });
  assert.equal(inv2.ok, true);
  if (!inv2.ok) return;

  // Owner B ne peut pas révoquer l'invitation de Owner A
  const crossRevoke = store.revokeInvitation({
    actorSession: ownerB.session,
    invitationId: inv2.invitation.id,
  });
  assert.equal(crossRevoke.ok, false);
  if (!crossRevoke.ok) assert.equal(crossRevoke.status, 403);

  const revoked = store.revokeInvitation({
    actorSession: ownerA.session,
    invitationId: inv2.invitation.id,
  });
  assert.equal(revoked.ok, true);
  const acceptRevoked = store.acceptInvitation({
    token: inv2.inviteToken,
    name: 'Magasinier',
    password: 'MagPass#2026',
  });
  assert.equal(acceptRevoked.ok, false);

  // Escalade vers super_admin interdite + mutation cross-tenant interdite
  const escalate = store.updateMemberAccess({
    actorSession: ownerA.session,
    targetUserId: accepted.session.userId,
    role: 'super_admin',
  });
  assert.equal(escalate.ok, false);
  if (!escalate.ok) assert.equal(escalate.status, 403);

  const crossMember = store.updateMemberAccess({
    actorSession: ownerB.session,
    targetUserId: accepted.session.userId,
    status: 'suspended',
  });
  assert.equal(crossMember.ok, false);
  if (!crossMember.ok) assert.equal(crossMember.status, 403);
});

test('enforceServerNiaDatasetScope applique un default-deny strict aux clients et n’expose que les projets autorisés', () => {
  const dataset = buildNiaScopedDataset(
    DEMO_SEED_STATE,
    'org-entreprise-teranga',
    'admin'
  );

  // Client non assigné sans email correspondant -> 0 projet visible
  const unassignedClient: VerifiedSessionContext = {
    userId: 'usr-client-inconnu',
    email: 'inconnu@exemple.sn',
    name: 'Client Sans Affectation',
    organizationId: 'org-entreprise-teranga',
    organizationName: 'Teranga Construction SARL',
    role: 'client',
    isDemoSession: false,
    authMode: 'server-session',
    expiresAt: Date.now() + 60_000,
  };
  const deniedClientRes = enforceServerNiaDatasetScope(dataset, unassignedClient, {
    serverClientConfigs: DEMO_SEED_STATE.clientPortalConfigs,
    serverAllowedProjectIds: [],
  });
  assert.equal(deniedClientRes.ok, true);
  if (!deniedClientRes.ok || !deniedClientRes.dataset) return;
  assert.equal(deniedClientRes.dataset.projets.length, 0);
  assert.equal(deniedClientRes.dataset.depensesDetaillees.length, 0);
  assert.equal(deniedClientRes.dataset.fournisseursEtCommandes.commandes.length, 0);
  assert.equal(deniedClientRes.dataset.stocksEtBesoins.length, 0);
  assert.equal(deniedClientRes.dataset.personnelEtMainDoeuvre.accessible, false);

  // Client assigné à proj-immeuble-plateau (SCI Horizon Invest)
  const horizonClient: VerifiedSessionContext = {
    userId: 'usr-client-teranga',
    email: 'client.horizon@exemple.sn',
    name: 'SCI Horizon Invest',
    organizationId: 'org-entreprise-teranga',
    organizationName: 'Teranga Construction SARL',
    role: 'client',
    isDemoSession: false,
    authMode: 'server-session',
    expiresAt: Date.now() + 60_000,
  };
  const allowedClientRes = enforceServerNiaDatasetScope(dataset, horizonClient, {
    serverClientConfigs: DEMO_SEED_STATE.clientPortalConfigs,
    serverAllowedProjectIds: ['proj-immeuble-plateau'],
  });
  assert.equal(allowedClientRes.ok, true);
  if (!allowedClientRes.ok || !allowedClientRes.dataset) return;
  assert.equal(allowedClientRes.dataset.projets.length, 1);
  assert.equal(allowedClientRes.dataset.projets[0].id, 'proj-immeuble-plateau');
  assert.equal(allowedClientRes.dataset.fournisseursEtCommandes.fournisseurs.length, 0);
  assert.equal(allowedClientRes.dataset.stocksEtBesoins.length, 0);
});

test('checkOrganizationQuota applique les limites du plan, les overrides et la suspension', () => {
  const customState = structuredClone(DEMO_SEED_STATE);
  // Org Particulier Diop est sur plan-starter (maxProjects=3) avec 1 projet actif
  assert.equal(checkOrganizationQuota(customState, 'org-particulier-diop', 'projects', 1).allowed, true);
  assert.equal(checkOrganizationQuota(customState, 'org-particulier-diop', 'projects', 3).allowed, false);

  // Passage sur plan-gratuit (maxProjects=1) bloque immédiatement la création d'un 2e projet
  customState.organizations = customState.organizations.map((o) =>
    o.id === 'org-particulier-diop' ? { ...o, planId: 'plan-gratuit' } : o
  );
  customState.subscriptions = customState.subscriptions.map((s) =>
    s.organizationId === 'org-particulier-diop' ? { ...s, planId: 'plan-gratuit' } : s
  );
  assert.equal(checkOrganizationQuota(customState, 'org-particulier-diop', 'projects', 1).allowed, false);

  // Override via subscription
  customState.subscriptions = customState.subscriptions.map((s) =>
    s.organizationId === 'org-particulier-diop'
      ? { ...s, customMaxProjects: 3, customMaxNiaMessages: 50, niaMessagesUsed: 50 }
      : s
  );
  const projOverride = checkOrganizationQuota(customState, 'org-particulier-diop', 'projects', 1);
  assert.equal(projOverride.allowed, true);

  const niaExhausted = checkOrganizationQuota(customState, 'org-particulier-diop', 'niaMessages', 1);
  assert.equal(niaExhausted.allowed, false);

  // Suspension bloque toute création
  customState.subscriptions = customState.subscriptions.map((s) =>
    s.organizationId === 'org-particulier-diop' ? { ...s, status: 'suspended' } : s
  );
  const suspendedRes = checkOrganizationQuota(customState, 'org-particulier-diop', 'projects', 1);
  assert.equal(suspendedRes.allowed, false);
});

test('normalizeStorageObjectPath rejette path traversal, encodages, slashs multiples et chemins incomplets', () => {
  assert.equal(normalizeStorageObjectPath('../secret/file.pdf').ok, false);
  assert.equal(normalizeStorageObjectPath('org-1/%2e%2e/file.pdf').ok, false);
  assert.equal(normalizeStorageObjectPath('org-1\\proj-1\\file.pdf').ok, false);
  assert.equal(normalizeStorageObjectPath('org-1//proj-1/file.pdf').ok, false);
  assert.equal(normalizeStorageObjectPath('org-1/only-two-segments').ok, false);
  assert.equal(normalizeStorageObjectPath('org-1/.hidden/file.pdf').ok, false);

  const valid = normalizeStorageObjectPath('/org-entreprise-teranga/proj-1/devis.pdf');
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.orgId, 'org-entreprise-teranga');
    assert.equal(valid.scope, 'proj-1');
    assert.equal(valid.path, 'org-entreprise-teranga/proj-1/devis.pdf');
  }
});

test('validateLocalSnapshotForMigration détecte les références cross-tenant et migrateOrganizationToSupabase vérifie les comptages', async () => {
  const crossTenant = structuredClone(DEMO_SEED_STATE);
  crossTenant.expenses.push({
    ...crossTenant.expenses.find((e) => e.organizationId === 'org-particulier-diop')!,
    id: 'exp-cross-tenant',
    projectId: 'proj-immeuble-plateau', // Projet d'une autre organisation !
  });
  const report = validateLocalSnapshotForMigration(crossTenant, 'org-particulier-diop');
  assert.equal(report.ready, false);
  assert.ok(report.issues.some((i) => i.table === 'expenses' && i.severity === 'error'));

  // Mock Supabase client avec comptages exacts pour org-particulier-diop (sans fichiers prototypeFileId)
  const cleanState = structuredClone(DEMO_SEED_STATE);
  const cleanReport = validateLocalSnapshotForMigration(cleanState, 'org-particulier-diop');
  assert.equal(cleanReport.ready, true);

  const upsertedByTable = new Map<string, number>();
  const mockClient = {
    auth: {
      getSession: async () => ({
        data: { session: { access_token: 'mock-jwt', user: { id: 'usr-diop' } } },
        error: null,
      }),
    },
    storage: {
      from: () => ({
        upload: async () => ({ data: { path: 'ok' }, error: null }),
      }),
    },
    from: (table: string) => {
      const builder = {
        upsert: async (rows: unknown[]) => {
          upsertedByTable.set(table, rows.length);
          return { error: null };
        },
        select: () => builder,
        eq: () => builder,
        then: (resolve: (value: { count: number; error: null }) => void) => {
          const expected = cleanReport.tableCounts[table] ?? 0;
          resolve({ count: expected, error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  const result = await migrateOrganizationToSupabase(
    cleanState,
    'org-particulier-diop',
    mockClient
  );
  assert.equal(result.ok, true);
  assert.equal(result.verifiedCountsMatch, true);
  assert.equal(result.canSafelyClearLocal, true);
  assert.equal(result.failedFiles.length, 0);
  assert.ok(result.migratedTables >= 30);

  // Vérifier qu'un écart de comptage empêche canSafelyClearLocal
  const mismatchClient = {
    ...mockClient,
    from: (table: string) => {
      const builder = {
        upsert: async () => ({ error: null }),
        select: () => builder,
        eq: () => builder,
        then: (resolve: (value: { count: number; error: null }) => void) => {
          resolve({ count: table === 'projects' ? 0 : (cleanReport.tableCounts[table] ?? 0), error: null });
        },
      };
      return builder;
    },
  } as unknown as SupabaseClient;

  const mismatchRes = await migrateOrganizationToSupabase(
    cleanState,
    'org-particulier-diop',
    mismatchClient
  );
  assert.equal(mismatchRes.verifiedCountsMatch, false);
  assert.equal(mismatchRes.canSafelyClearLocal, false);
});
