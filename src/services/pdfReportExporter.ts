import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import {
  buildPdfFileName,
  formatPdfDate,
  formatPdfXOF,
  sanitizePdfText,
  type CompiledCompleteReport,
  type CompleteReportOptions,
} from '../utils/completeReportData';

type RgbTuple = [number, number, number];

const DARK_NAVY: RgbTuple = [20, 36, 58]; // #14243A
const DEEP_NAVY: RgbTuple = [32, 59, 89]; // #203B59
const ORANGE: RgbTuple = [255, 138, 36]; // #FF8A24
const AMBER_SOFT: RgbTuple = [255, 244, 232];
const SLATE_BG: RgbTuple = [245, 247, 250];
const BORDER_SLATE: RgbTuple = [226, 232, 240];
const TEXT_MUTED: RgbTuple = [100, 116, 139];
const EMERALD: RgbTuple = [5, 150, 105];
const RED_ALERT: RgbTuple = [220, 38, 38];
const WHITE: RgbTuple = [255, 255, 255];

interface JsPdfWithAutoTable extends jsPDF {
  lastAutoTable?: {
    finalY?: number;
  };
}

export interface PdfExportResult {
  fileName: string;
  pageCount: number;
}

const MARGIN_X = 14;
const PAGE_WIDTH = 210;
const PAGE_HEIGHT = 297;
const CONTENT_WIDTH = PAGE_WIDTH - MARGIN_X * 2; // 182 mm

function getLastTableY(doc: JsPdfWithAutoTable, fallbackY: number): number {
  return doc.lastAutoTable?.finalY ?? fallbackY;
}

function ensureSpace(doc: JsPdfWithAutoTable, currentY: number, neededHeight: number): number {
  if (currentY + neededHeight > PAGE_HEIGHT - 18) {
    doc.addPage();
    return 18;
  }
  return currentY;
}

function drawSectionHeading(
  doc: JsPdfWithAutoTable,
  y: number,
  numberLabel: string,
  title: string,
  subtitle?: string
): number {
  let nextY = ensureSpace(doc, y, 22);

  doc.setFillColor(...ORANGE);
  doc.roundedRect(MARGIN_X, nextY, 3, 7, 1, 1, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...DARK_NAVY);
  doc.text(sanitizePdfText(`${numberLabel}. ${title}`), MARGIN_X + 6, nextY + 5.2);

  nextY += 8.5;
  if (subtitle) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(sanitizePdfText(subtitle), MARGIN_X + 6, nextY + 1.5);
    nextY += 5.5;
  }

  return nextY + 1.5;
}

function drawKpiCards(
  doc: JsPdfWithAutoTable,
  y: number,
  cards: Array<{ label: string; value: string; sub: string; accent: RgbTuple }>
): number {
  const gap = 3.5;
  const cardW = (CONTENT_WIDTH - gap * (cards.length - 1)) / cards.length;
  const cardH = 23;

  cards.forEach((card, idx) => {
    const x = MARGIN_X + idx * (cardW + gap);
    doc.setFillColor(...WHITE);
    doc.setDrawColor(...BORDER_SLATE);
    doc.setLineWidth(0.3);
    doc.roundedRect(x, y, cardW, cardH, 2.2, 2.2, 'FD');

    doc.setFillColor(...card.accent);
    doc.roundedRect(x, y, cardW, 1.8, 1, 1, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.2);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(sanitizePdfText(card.label.toUpperCase()), x + 3, y + 6.8);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(...DARK_NAVY);
    doc.text(sanitizePdfText(card.value), x + 3, y + 14.2, { maxWidth: cardW - 6 });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.3);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(sanitizePdfText(card.sub), x + 3, y + 19.6, { maxWidth: cardW - 6 });
  });

  return y + cardH + 6;
}

export function exportCompleteReportPdf(
  report: CompiledCompleteReport,
  options: CompleteReportOptions
): PdfExportResult {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  }) as JsPdfWithAutoTable;

  // --- EN-TETE EXECUTIF (PAGE 1) ---
  doc.setFillColor(...DARK_NAVY);
  doc.rect(0, 0, PAGE_WIDTH, 40, 'F');

  doc.setFillColor(...ORANGE);
  doc.rect(0, 38.2, PAGE_WIDTH, 1.8, 'F');

  doc.setFillColor(...ORANGE);
  doc.roundedRect(MARGIN_X, 9, 9.5, 9.5, 2, 2, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...DARK_NAVY);
  doc.text('BTP', MARGIN_X + 1.2, 15.2);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(...WHITE);
  doc.text('BTP PRO - RAPPORT COMPLET DE PROJET', MARGIN_X + 13, 13.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(215, 226, 238);
  doc.text(
    sanitizePdfText(`${report.organizationName}  |  ${report.scopeLabel}`),
    MARGIN_X + 13,
    19.8,
    { maxWidth: 132 }
  );

  // Badge devise XOF a droite
  doc.setFillColor(...DEEP_NAVY);
  doc.setDrawColor(...ORANGE);
  doc.setLineWidth(0.35);
  doc.roundedRect(PAGE_WIDTH - MARGIN_X - 36, 9, 36, 11, 2, 2, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(255, 177, 92);
  doc.text('DEVISE : FCFA / XOF', PAGE_WIDTH - MARGIN_X - 33.5, 15.6);

  // Bandeau metadonnee bas d'en-tete
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(186, 204, 224);
  doc.text(
    sanitizePdfText(
      `Genere le ${report.generatedAtLabel} par ${report.generatedBy}  |  Periode analysee : ${report.periodLabel}`
    ),
    MARGIN_X,
    31.5,
    { maxWidth: CONTENT_WIDTH }
  );

  let cursorY = 47;

  // --- SYNTHESE EXECUTIVE (4 KPIs) ---
  cursorY = drawKpiCards(doc, cursorY, [
    {
      label: 'Avancement physique',
      value: `${report.globalPhysicalProgress}%`,
      sub: `${report.projects.length} chantier(s) · ${report.parts.length} partie(s)`,
      accent: ORANGE,
    },
    {
      label: 'Budget prevu',
      value: formatPdfXOF(report.budgetSummary.plannedBudget),
      sub: `Previsionnel hors bilan : ${formatPdfXOF(report.budgetSummary.forecastExpenses)}`,
      accent: DARK_NAVY,
    },
    {
      label: 'Depenses & Solde',
      value: formatPdfXOF(report.budgetSummary.accountedSpent),
      sub: `Conso ${report.budgetSummary.consumptionPercent}% · Solde ${formatPdfXOF(report.budgetSummary.budgetBalance)}`,
      accent: report.budgetSummary.isOverBudget ? RED_ALERT : EMERALD,
    },
    {
      label: 'Planning actuel',
      value: `${report.planningSummary.completedTasks}/${report.planningSummary.totalTasks} taches`,
      sub: `${report.planningSummary.delayedTasks} en retard · ${report.planningSummary.blockingTasks} bloquante(s)`,
      accent: report.planningSummary.delayedTasks > 0 ? RED_ALERT : DEEP_NAVY,
    },
  ]);

  let sectionIndex = 1;

  // --- SECTION 1 : DONNEES CLES DES PROJETS & PARTIES ---
  if (options.includeProjectsAndParts) {
    cursorY = drawSectionHeading(
      doc,
      cursorY,
      String(sectionIndex++),
      'DONNEES CLES DES PROJETS & PARTIES',
      'Perimetre actif, localisation, delais contractuels, budgets et avancement physique pondere.'
    );

    if (report.projects.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...TEXT_MUTED);
      doc.text('Aucun chantier trouve sur ce perimetre.', MARGIN_X, cursorY + 3);
      cursorY += 10;
    } else {
      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.8,
          cellPadding: 2.3,
          textColor: DARK_NAVY,
          lineColor: BORDER_SLATE,
          lineWidth: 0.2,
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: DARK_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
          fontSize: 7.5,
        },
        alternateRowStyles: {
          fillColor: SLATE_BG,
        },
        columnStyles: {
          0: { cellWidth: 42, fontStyle: 'bold' },
          1: { cellWidth: 28 },
          2: { cellWidth: 18 },
          3: { cellWidth: 28 },
          4: { cellWidth: 25, halign: 'right' },
          5: { cellWidth: 25, halign: 'right' },
          6: { cellWidth: 16, halign: 'right', fontStyle: 'bold' },
        },
        head: [[
          'Chantier',
          'Type & Lieu',
          'Statut',
          'Echeancier',
          'Budget prevu',
          'Depense',
          'Phys. %',
        ]],
        body: report.projects.map((p) => [
          sanitizePdfText(`${p.name}\nResp: ${p.managerName}`),
          sanitizePdfText(`${p.type}\n${p.location}`),
          sanitizePdfText(p.statusLabel),
          sanitizePdfText(`${formatPdfDate(p.startDate)}\nau ${formatPdfDate(p.expectedEndDate)}`),
          formatPdfXOF(p.plannedBudget),
          sanitizePdfText(`${formatPdfXOF(p.accountedSpent)}\n(${p.consumptionPercent}%)`),
          `${p.physicalProgress}%`,
        ]),
      });
      cursorY = getLastTableY(doc, cursorY) + 6;
    }

    if (report.parts.length > 0) {
      cursorY = ensureSpace(doc, cursorY, 28);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...DEEP_NAVY);
      doc.text('Ventilation par partie / lot de construction', MARGIN_X, cursorY);
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'striped',
        styles: {
          font: 'helvetica',
          fontSize: 7.6,
          cellPadding: 2.1,
          textColor: DARK_NAVY,
          lineColor: BORDER_SLATE,
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: DEEP_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
          fontSize: 7.3,
        },
        columnStyles: {
          0: { cellWidth: 42, fontStyle: 'bold' },
          1: { cellWidth: 34 },
          2: { cellWidth: 16, halign: 'center' },
          3: { cellWidth: 28, halign: 'right' },
          4: { cellWidth: 28, halign: 'right' },
          5: { cellWidth: 17, halign: 'right' },
          6: { cellWidth: 17, halign: 'right', fontStyle: 'bold' },
        },
        head: [['Partie', 'Categorie', 'Poids', 'Budget (FCFA)', 'Depenses', 'Conso', 'Avanc.']],
        body: report.parts.map((pt) => [
          sanitizePdfText(
            report.projects.length > 1 ? `${pt.name}\n(${pt.projectName})` : pt.name
          ),
          sanitizePdfText(pt.category),
          `${pt.weight}`,
          formatPdfXOF(pt.plannedBudget),
          formatPdfXOF(pt.accountedSpent),
          `${pt.consumptionPercent}%`,
          `${pt.physicalProgress}%`,
        ]),
      });
      cursorY = getLastTableY(doc, cursorY) + 8;
    }
  }

  // --- SECTION 2 : BUDGET & SITUATION FINANCIERE ---
  if (options.includeBudget) {
    cursorY = drawSectionHeading(
      doc,
      cursorY,
      String(sectionIndex++),
      'SITUATION BUDGETAIRE & FINANCIERE',
      'Suivi strict des engagements, factures recues, paiements effectues, reste a payer et solde.'
    );

    cursorY = ensureSpace(doc, cursorY, 28);
    autoTable(doc, {
      startY: cursorY,
      margin: { left: MARGIN_X, right: MARGIN_X },
      theme: 'grid',
      styles: {
        font: 'helvetica',
        fontSize: 8,
        cellPadding: 2.4,
        textColor: DARK_NAVY,
        lineColor: BORDER_SLATE,
        lineWidth: 0.25,
      },
      headStyles: {
        fillColor: AMBER_SOFT,
        textColor: DARK_NAVY,
        fontStyle: 'bold',
        fontSize: 7.5,
      },
      columnStyles: {
        0: { cellWidth: 30, halign: 'right' },
        1: { cellWidth: 30, halign: 'right' },
        2: { cellWidth: 30, halign: 'right' },
        3: { cellWidth: 30, halign: 'right' },
        4: { cellWidth: 30, halign: 'right' },
        5: { cellWidth: 32, halign: 'right', fontStyle: 'bold' },
      },
      head: [[
        'Budget prevu',
        'Engagements',
        'Factures recues',
        'Paye a ce jour',
        'Reste a payer',
        'Solde budgetaire',
      ]],
      body: [[
        formatPdfXOF(report.budgetSummary.plannedBudget),
        formatPdfXOF(report.budgetSummary.engagements),
        formatPdfXOF(report.budgetSummary.invoicesReceived),
        formatPdfXOF(report.budgetSummary.paymentsMade),
        formatPdfXOF(report.budgetSummary.remainingToPay),
        formatPdfXOF(report.budgetSummary.budgetBalance),
      ]],
    });
    cursorY = getLastTableY(doc, cursorY) + 6;

    if (report.categoryBreakdown.length > 0) {
      cursorY = ensureSpace(doc, cursorY, 26);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...DEEP_NAVY);
      doc.text('Repartition des depenses comptabilisees par categorie', MARGIN_X, cursorY);
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'striped',
        styles: {
          font: 'helvetica',
          fontSize: 7.8,
          cellPadding: 2.1,
          textColor: DARK_NAVY,
        },
        headStyles: {
          fillColor: DARK_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
        },
        columnStyles: {
          0: { cellWidth: 96, fontStyle: 'bold' },
          1: { cellWidth: 54, halign: 'right' },
          2: { cellWidth: 32, halign: 'right' },
        },
        head: [['Categorie de depense', 'Montant comptabilise', 'Part (%)']],
        body: report.categoryBreakdown.map((cat) => [
          sanitizePdfText(cat.category),
          formatPdfXOF(cat.amount),
          `${cat.sharePercent}%`,
        ]),
      });
      cursorY = getLastTableY(doc, cursorY) + 6;
    }

    if (report.expenses.length > 0) {
      const MAX_EXPENSE_ROWS = 28;
      const displayedExpenses = report.expenses.slice(0, MAX_EXPENSE_ROWS);
      cursorY = ensureSpace(doc, cursorY, 28);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...DEEP_NAVY);
      doc.text(
        sanitizePdfText(
          `Journal des lignes budgetaires (${displayedExpenses.length}${report.expenses.length > MAX_EXPENSE_ROWS ? ` sur ${report.expenses.length}` : ''})`
        ),
        MARGIN_X,
        cursorY
      );
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.3,
          cellPadding: 1.9,
          textColor: DARK_NAVY,
          lineColor: BORDER_SLATE,
          lineWidth: 0.2,
        },
        headStyles: {
          fillColor: DEEP_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
        },
        alternateRowStyles: { fillColor: SLATE_BG },
        columnStyles: {
          0: { cellWidth: 21 },
          1: { cellWidth: 53 },
          2: { cellWidth: 24 },
          3: { cellWidth: 22 },
          4: { cellWidth: 24, halign: 'right' },
          5: { cellWidth: 22, halign: 'right' },
          6: { cellWidth: 16, halign: 'center' },
        },
        head: [['Date', 'Libelle & Partie', 'Categorie', 'Stade', 'Montant', 'Paye', 'Statut']],
        body: displayedExpenses.map((e) => [
          formatPdfDate(e.date),
          sanitizePdfText(`${e.label} (${e.partName})`),
          sanitizePdfText(e.category),
          sanitizePdfText(e.stageLabel),
          formatPdfXOF(e.amount),
          formatPdfXOF(e.paidAmount),
          sanitizePdfText(e.statusLabel),
        ]),
      });
      cursorY = getLastTableY(doc, cursorY) + 8;
    }
  }

  // --- SECTION 3 : PLANNING ACTUEL & SUIVI DES TACHES ---
  if (options.includePlanning) {
    cursorY = drawSectionHeading(
      doc,
      cursorY,
      String(sectionIndex++),
      'PLANNING ACTUEL & SUIVI DES TACHES',
      sanitizePdfText(
        `${report.planningSummary.totalTasks} taches planifiees | ${report.planningSummary.completedTasks} terminees | ${report.planningSummary.inProgressTasks} en cours | ${report.planningSummary.delayedTasks} en retard | ${report.planningSummary.dueSoonTasks} echeance <= 7j`
      )
    );

    if (report.tasks.length === 0) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(9);
      doc.setTextColor(...TEXT_MUTED);
      doc.text('Aucune tache de planning enregistree pour ce perimetre.', MARGIN_X, cursorY + 3);
      cursorY += 10;
    } else {
      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.4,
          cellPadding: 2,
          textColor: DARK_NAVY,
          lineColor: BORDER_SLATE,
          lineWidth: 0.2,
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: DARK_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
          fontSize: 7.3,
        },
        alternateRowStyles: { fillColor: SLATE_BG },
        columnStyles: {
          0: { cellWidth: 52, fontStyle: 'bold' },
          1: { cellWidth: 32 },
          2: { cellWidth: 14, halign: 'center' },
          3: { cellWidth: 26, halign: 'right' },
          4: { cellWidth: 33 },
          5: { cellWidth: 25 },
        },
        head: [['Tache / Lot', 'Debut - Fin', 'Duree', 'Realisation', 'Statut & Alertes', 'Responsable']],
        body: report.tasks.map((t) => {
          const alerts: string[] = [t.statusLabel];
          if (t.isDelayed) alerts.push(`Retard +${t.delayDays}j`);
          if (t.isBlockingCriticalChain) alerts.push('Bloquante');
          else if (t.isDueSoon) alerts.push('Echeance proche');
          return [
            sanitizePdfText(`${t.name}\n${t.partName} · ${t.phaseName}`),
            sanitizePdfText(`${formatPdfDate(t.startDate)}\n-> ${formatPdfDate(t.endDate)}`),
            `${t.plannedDurationDays} j`,
            sanitizePdfText(`${t.progressPercent}%\n(${t.plannedQtyLabel})`),
            sanitizePdfText(alerts.join(' · ')),
            sanitizePdfText(t.assigneeName),
          ];
        }),
        didParseCell: (hookData) => {
          if (hookData.section === 'body' && hookData.column.index === 4) {
            const text = String(hookData.cell.raw ?? '');
            if (text.includes('Retard') || text.includes('Bloquante')) {
              hookData.cell.styles.textColor = RED_ALERT;
              hookData.cell.styles.fontStyle = 'bold';
            } else if (text.includes('Terminé') || text.includes('Termine')) {
              hookData.cell.styles.textColor = EMERALD;
              hookData.cell.styles.fontStyle = 'bold';
            }
          }
        },
      });
      cursorY = getLastTableY(doc, cursorY) + 8;
    }
  }

  // --- SECTION 4 : STOCKS CRITIQUES & RAPPORTS JOURNALIERS ---
  if (options.includeStockAndReports) {
    cursorY = drawSectionHeading(
      doc,
      cursorY,
      String(sectionIndex++),
      'POINTS DE VIGILANCE STOCKS & RAPPORTS TERRAIN',
      sanitizePdfText(
        `${report.lowStockCount} materiau(x) sous seuil minimal | ${report.dailyReports.length} rapport(s) journalier(s) sur la periode`
      )
    );

    if (report.materials.length > 0) {
      cursorY = ensureSpace(doc, cursorY, 26);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...DEEP_NAVY);
      doc.text('Synthese des materiaux et niveaux de stock', MARGIN_X, cursorY);
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'striped',
        styles: {
          font: 'helvetica',
          fontSize: 7.4,
          cellPadding: 2,
          textColor: DARK_NAVY,
        },
        headStyles: {
          fillColor: DEEP_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
        },
        columnStyles: {
          0: { cellWidth: 46, fontStyle: 'bold' },
          1: { cellWidth: 16, halign: 'center' },
          2: { cellWidth: 22, halign: 'right' },
          3: { cellWidth: 22, halign: 'right' },
          4: { cellWidth: 22, halign: 'right' },
          5: { cellWidth: 24, halign: 'right' },
          6: { cellWidth: 30, halign: 'center' },
        },
        head: [['Materiau', 'Unite', 'Prevu', 'Recu', 'Utilise', 'Dispo.', 'Alerte stock']],
        body: report.materials.slice(0, 15).map((m) => [
          sanitizePdfText(m.name),
          sanitizePdfText(m.unit),
          String(m.plannedQty),
          String(m.receivedQty),
          String(m.usedQty),
          String(m.availableStock),
          m.isLowStock ? 'STOCK BAS' : 'OK',
        ]),
        didParseCell: (hookData) => {
          if (hookData.section === 'body' && hookData.column.index === 6) {
            if (hookData.cell.raw === 'STOCK BAS') {
              hookData.cell.styles.textColor = RED_ALERT;
              hookData.cell.styles.fontStyle = 'bold';
            } else {
              hookData.cell.styles.textColor = EMERALD;
            }
          }
        },
      });
      cursorY = getLastTableY(doc, cursorY) + 6;
    }

    if (report.dailyReports.length > 0) {
      cursorY = ensureSpace(doc, cursorY, 26);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(...DEEP_NAVY);
      doc.text('Derniers rapports journaliers de chantier', MARGIN_X, cursorY);
      cursorY += 3;

      autoTable(doc, {
        startY: cursorY,
        margin: { left: MARGIN_X, right: MARGIN_X },
        theme: 'grid',
        styles: {
          font: 'helvetica',
          fontSize: 7.4,
          cellPadding: 2,
          textColor: DARK_NAVY,
          lineColor: BORDER_SLATE,
          lineWidth: 0.2,
          overflow: 'linebreak',
        },
        headStyles: {
          fillColor: DARK_NAVY,
          textColor: WHITE,
          fontStyle: 'bold',
        },
        alternateRowStyles: { fillColor: SLATE_BG },
        columnStyles: {
          0: { cellWidth: 22 },
          1: { cellWidth: 38 },
          2: { cellWidth: 16, halign: 'center' },
          3: { cellWidth: 68 },
          4: { cellWidth: 38 },
        },
        head: [['Date', 'Chantier / Partie', 'Effectif', 'Travaux realises', 'Incidents / Retards']],
        body: report.dailyReports.slice(0, 12).map((dr) => [
          formatPdfDate(dr.date),
          sanitizePdfText(`${dr.projectName}\n${dr.partName}`),
          `${dr.workersCount} ouv.`,
          sanitizePdfText(dr.workDone),
          sanitizePdfText(dr.issuesAndDelays),
        ]),
      });
    }
  }

  // --- PIEDS DE PAGE NUMEROTES ---
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setDrawColor(...BORDER_SLATE);
    doc.setLineWidth(0.25);
    doc.line(MARGIN_X, PAGE_HEIGHT - 12.5, PAGE_WIDTH - MARGIN_X, PAGE_HEIGHT - 12.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...TEXT_MUTED);
    doc.text(
      sanitizePdfText(`BTP PRO · ${report.organizationName} · Document de pilotage chantier`),
      MARGIN_X,
      PAGE_HEIGHT - 8
    );
    doc.text(
      `Page ${p} / ${totalPages}`,
      PAGE_WIDTH - MARGIN_X,
      PAGE_HEIGHT - 8,
      { align: 'right' }
    );
  }

  const fileName = buildPdfFileName(report);
  doc.save(fileName);

  return {
    fileName,
    pageCount: totalPages,
  };
}
