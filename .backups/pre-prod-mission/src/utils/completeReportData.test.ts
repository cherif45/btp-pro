import test from 'node:test';
import assert from 'node:assert/strict';
import { DEMO_SEED_STATE } from '../data/demoSeed';
import {
  buildPdfFileName,
  compileCompleteProjectReport,
  sanitizePdfText,
} from './completeReportData';

test('sanitizePdfText normalizes narrow spaces and ligatures for Helvetica PDF', () => {
  assert.equal(sanitizePdfText('68\u202f500\u00a0000 FCFA'), '68 500 000 FCFA');
  assert.equal(sanitizePdfText('Main-d’œuvre — Gros œuvre → Terminé'), "Main-d'oeuvre - Gros oeuvre -> Terminé");
});

test('compileCompleteProjectReport compiles scoped project, budget and planning metrics for Villa Familiale Almadies', () => {
  const report = compileCompleteProjectReport({
    state: DEMO_SEED_STATE,
    organizationId: 'org-particulier-diop',
    projectId: 'proj-villa-almadies',
    partId: 'all',
    generatedBy: 'Amadou Diop',
    referenceDate: '2026-11-27',
  });

  assert.equal(report.organizationName, 'Famille Diop — Projet Almadies');
  assert.equal(report.projects.length, 1);
  assert.equal(report.projects[0].name, 'Villa Familiale Almadies');
  assert.equal(report.budgetSummary.plannedBudget, 68500000);
  assert.ok(report.budgetSummary.accountedSpent > 0);
  assert.equal(
    report.budgetSummary.budgetBalance,
    report.budgetSummary.plannedBudget - report.budgetSummary.accountedSpent
  );
  assert.ok(report.parts.length >= 2);
  assert.ok(report.planningSummary.totalTasks > 0);
  assert.equal(report.tasks.length, report.planningSummary.totalTasks);
  assert.ok(report.globalPhysicalProgress >= 0 && report.globalPhysicalProgress <= 100);
  assert.match(buildPdfFileName(report), /^BTP-PRO-Rapport-Complet-villa-familiale-almadies-2026-11-27\.pdf$/);
});

test('compileCompleteProjectReport enforces strict tenant isolation across organizations', () => {
  const terangaReport = compileCompleteProjectReport({
    state: DEMO_SEED_STATE,
    organizationId: 'org-entreprise-teranga',
    projectId: 'all',
    partId: 'all',
    generatedBy: 'Ibrahima Ndiaye',
    referenceDate: '2026-11-27',
  });

  assert.equal(terangaReport.organizationName, 'Teranga Construction SARL');
  assert.ok(terangaReport.projects.length >= 2);
  assert.equal(
    terangaReport.projects.some((p) => p.id === 'proj-villa-almadies'),
    false
  );
  assert.ok(terangaReport.planningSummary.delayedTasks >= 0);
  assert.ok(terangaReport.categoryBreakdown.length > 0);
});

test('compileCompleteProjectReport applies part and date filters accurately on expenses and reports', () => {
  const fullReport = compileCompleteProjectReport({
    state: DEMO_SEED_STATE,
    organizationId: 'org-particulier-diop',
    projectId: 'proj-villa-almadies',
    partId: 'all',
    generatedBy: 'Amadou Diop',
    referenceDate: '2026-11-27',
  });

  const filteredReport = compileCompleteProjectReport({
    state: DEMO_SEED_STATE,
    organizationId: 'org-particulier-diop',
    projectId: 'proj-villa-almadies',
    partId: fullReport.parts[0].id,
    dateFrom: '2099-01-01',
    dateTo: '2099-12-31',
    generatedBy: 'Amadou Diop',
    referenceDate: '2026-11-27',
  });

  assert.equal(filteredReport.parts.length, 1);
  assert.equal(filteredReport.expenses.length, 0);
  assert.equal(filteredReport.dailyReports.length, 0);
  assert.equal(filteredReport.periodExpensesTotal, 0);
  // Budget baseline & current planning tasks for the selected part remain accurate
  assert.equal(filteredReport.budgetSummary.plannedBudget, fullReport.parts[0].plannedBudget);
});
