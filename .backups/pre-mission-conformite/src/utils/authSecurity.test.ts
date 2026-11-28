import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_SEED_STATE } from '../data/demoSeed';
import { buildNiaScopedDataset } from '../services/niaService';
import {
  enforceServerNiaDatasetScope,
  getAllowedTabsForRole,
  isRoleAllowedForAdminApi,
  isRoleAllowedForSalaries,
  isRoleAllowedForStorageUpload,
  validateLocalSnapshotForMigration,
  type VerifiedSessionContext,
} from './rbacPolicy';
import {
  ServerAuthStore,
  hashPassword,
  parseCookieHeader,
  signSessionToken,
  verifyPassword,
  verifySessionToken,
} from './serverAuthStore';

test('hashPassword et verifyPassword utilisent un sel aléatoire et rejettent les mauvais mots de passe', () => {
  const h1 = hashPassword('BtpPro@2026!');
  const h2 = hashPassword('BtpPro@2026!');
  assert.notEqual(h1, h2);
  assert.ok(h1.startsWith('scrypt:'));
  assert.equal(verifyPassword('BtpPro@2026!', h1), true);
  assert.equal(verifyPassword('MauvaisMotDePasse', h1), false);
  assert.equal(verifyPassword('BtpPro@2026!', 'corrupted-hash'), false);
});

test('signSessionToken et verifySessionToken rejettent falsification, expiration et révocation', () => {
  const secret = 'test-secret-key-32-chars-minimum-btp';
  const session: VerifiedSessionContext = {
    userId: 'usr-1',
    email: 'chef@teranga.sn',
    name: 'Ibrahima Ba',
    organizationId: 'org-entreprise-teranga',
    organizationName: 'Teranga Construction SARL',
    role: 'chef_chantier',
    isDemoSession: false,
    authMode: 'server-session',
    expiresAt: Date.now() + 60_000,
  };

  const token = signSessionToken(session, secret);
  const verified = verifySessionToken(token, secret);
  assert.ok(verified);
  assert.equal(verified.organizationId, 'org-entreprise-teranga');
  assert.equal(verified.role, 'chef_chantier');

  // Falsification de signature ou de payload
  const [payloadB64, sig] = token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ ...session, role: 'super_admin' }),
    'utf8'
  ).toString('base64url');
  assert.equal(verifySessionToken(`${forgedPayload}.${sig}`, secret), null);
  assert.equal(verifySessionToken(`${payloadB64}.invalidsig`, secret), null);
  assert.equal(verifySessionToken(token, 'wrong-secret'), null);

  // Révocation explicite
  const revoked = new Set<string>([token]);
  assert.equal(verifySessionToken(token, secret, revoked), null);

  // Expiration
  const expiredToken = signSessionToken(
    { ...session, expiresAt: Date.now() - 1000 },
    secret
  );
  assert.equal(verifySessionToken(expiredToken, secret), null);
});

test('parseCookieHeader décode correctement les cookies HttpOnly', () => {
  const parsed = parseCookieHeader('foo=bar; btp_session=abc%2Edef; theme=dark');
  assert.equal(parsed.foo, 'bar');
  assert.equal(parsed.btp_session, 'abc.def');
  assert.equal(parsed.theme, 'dark');
});

test('ServerAuthStore isole les nouveaux inscrits et empêche l’escalade de privilège', () => {
  const store = new ServerAuthStore('unit-test-secret');

  const reg = store.registerAccount({
    name: 'Moussa Ndiaye',
    email: 'moussa.ndiaye@dakarbtp.sn',
    password: 'StrongPass#2026',
    accountType: 'entreprise',
    organizationName: 'Dakar Édifice SARL',
  });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;

  assert.equal(reg.session.role, 'admin');
  assert.notEqual(reg.session.role, 'super_admin');
  assert.ok(reg.session.organizationId.startsWith('org-entreprise-'));
  assert.equal(reg.session.isDemoSession, false);

  // Doublon d'email bloqué (409)
  const dup = store.registerAccount({
    name: 'Moussa Ndiaye 2',
    email: 'MOUSSA.NDIAYE@dakarbtp.sn',
    password: 'StrongPass#2026',
    accountType: 'particulier',
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.equal(dup.status, 409);

  // Mauvais mot de passe refusé
  const badLogin = store.loginWithPassword({
    email: 'moussa.ndiaye@dakarbtp.sn',
    password: 'WrongPassword!',
  });
  assert.equal(badLogin.ok, false);

  // Changement de mot de passe
  const changed = store.changePassword({
    email: 'moussa.ndiaye@dakarbtp.sn',
    currentPassword: 'StrongPass#2026',
    newPassword: 'NewStrongPass#2027',
  });
  assert.equal(changed.ok, true);

  const loginNew = store.loginWithPassword({
    email: 'moussa.ndiaye@dakarbtp.sn',
    password: 'NewStrongPass#2027',
  });
  assert.equal(loginNew.ok, true);

  // Session démo refusée pour une organisation non-démo
  const badDemo = store.issueDemoSession({
    organizationId: reg.session.organizationId,
    role: 'super_admin',
  });
  assert.equal(badDemo.ok, false);
  if (!badDemo.ok) assert.equal(badDemo.status, 403);
});

test('enforceServerNiaDatasetScope rejette le cross-tenant et masque les données interdites selon le rôle serveur', () => {
  const terangaDataset = buildNiaScopedDataset(
    DEMO_SEED_STATE,
    'org-entreprise-teranga',
    'admin'
  );

  // Client de l'org Diop tentant d'envoyer les données Teranga -> 403 CROSS_TENANT_FORBIDDEN
  const diopSession: VerifiedSessionContext = {
    userId: 'usr-diop',
    email: 'cheikh.diop@exemple.sn',
    name: 'Cheikh Diop',
    organizationId: 'org-particulier-diop',
    organizationName: 'Famille Diop',
    role: 'particulier',
    isDemoSession: true,
    authMode: 'server-session',
    expiresAt: Date.now() + 60_000,
  };
  const crossTenantRes = enforceServerNiaDatasetScope(terangaDataset, diopSession);
  assert.equal(crossTenantRes.ok, false);
  if (!crossTenantRes.ok) {
    assert.equal(crossTenantRes.status, 403);
    assert.equal(crossTenantRes.code, 'CROSS_TENANT_FORBIDDEN');
  }

  // Même org mais rôle serveur réel = magasinier alors que le client prétend être admin
  const forgedAdminDataset = buildNiaScopedDataset(
    DEMO_SEED_STATE,
    'org-entreprise-teranga',
    'admin'
  );
  const storekeeperSession: VerifiedSessionContext = {
    userId: 'usr-magasinier',
    email: 'magasin@terangabtp.sn',
    name: 'Moussa Kane',
    organizationId: 'org-entreprise-teranga',
    organizationName: 'Teranga Construction SARL',
    role: 'magasinier',
    isDemoSession: false,
    authMode: 'server-session',
    expiresAt: Date.now() + 60_000,
  };
  const scopedRes = enforceServerNiaDatasetScope(forgedAdminDataset, storekeeperSession);
  assert.equal(scopedRes.ok, true);
  if (!scopedRes.ok || !scopedRes.dataset) return;

  // Le rôle effectif et les sections sensibles sont forcés par la session serveur
  assert.equal(scopedRes.dataset.permissionsContext.userRole, 'magasinier');
  assert.equal(scopedRes.dataset.depensesDetaillees.length, 0);
  assert.equal(scopedRes.dataset.personnelEtMainDoeuvre.accessible, false);
  assert.equal(scopedRes.dataset.projets[0]?.budgetInitialXOF, 0);
});

test('Helpers RBAC appliquent les restrictions d’administration, salaires, upload et onglets', () => {
  assert.equal(isRoleAllowedForAdminApi('super_admin'), true);
  assert.equal(isRoleAllowedForAdminApi('admin'), false);
  assert.equal(isRoleAllowedForStorageUpload('client'), false);
  assert.equal(isRoleAllowedForStorageUpload('chef_chantier'), true);
  assert.equal(isRoleAllowedForSalaries('ouvrier'), false);
  assert.equal(isRoleAllowedForSalaries('comptable'), true);
  assert.ok(!getAllowedTabsForRole('client').includes('finances'));
  assert.ok(getAllowedTabsForRole('client').includes('client_portal'));
});

test('validateLocalSnapshotForMigration valide DEMO_SEED_STATE (32 tables) et détecte doublons / FKs invalides', () => {
  const cleanReport = validateLocalSnapshotForMigration(
    DEMO_SEED_STATE,
    'org-entreprise-teranga'
  );
  assert.equal(cleanReport.ready, true);
  assert.equal(Object.keys(cleanReport.tableCounts).length, 32);
  assert.ok(cleanReport.totalRows > 0);
  assert.equal(cleanReport.issues.length, 0);

  // Injection d'un doublon de besoin matériaux + dépense négative
  const corrupted = structuredClone(DEMO_SEED_STATE);
  const firstReq = corrupted.requirements.find(
    (r) => r.organizationId === 'org-entreprise-teranga'
  );
  assert.ok(firstReq);
  corrupted.requirements.push({ ...firstReq, id: 'req-dup-test' });
  corrupted.expenses.push({
    ...corrupted.expenses.find((e) => e.organizationId === 'org-entreprise-teranga')!,
    id: 'exp-neg-test',
    amount: -5000,
  });

  const dirtyReport = validateLocalSnapshotForMigration(
    corrupted,
    'org-entreprise-teranga'
  );
  assert.equal(dirtyReport.ready, false);
  assert.ok(dirtyReport.issues.some((i) => i.table === 'part_material_requirements'));
  assert.ok(dirtyReport.issues.some((i) => i.table === 'expenses'));
});
