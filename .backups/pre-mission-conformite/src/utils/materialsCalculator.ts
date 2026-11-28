import type {
  MaterialCatalogItem,
  PartMaterialRequirement,
  StockMovement,
} from '../types/btp';
import { calculateMaterialSummary } from './calculations';

export type CalculatorWorkType =
  | 'Fondations'
  | 'Béton'
  | 'Poteaux'
  | 'Poutres'
  | 'Dalles'
  | 'Murs'
  | 'Cloisons'
  | 'Enduits'
  | 'Carrelage'
  | 'Peinture'
  | 'Toiture'
  | 'Plomberie'
  | 'Électricité';

export interface MaterialCalculatorInput {
  workType: CalculatorWorkType;
  lengthM: number;
  widthM: number;
  heightOrThicknessM: number;
  count: number;
  wasteMarginPercent: number;
  // Configurable technical hypotheses (never hidden)
  cementBagsPerM3Concrete: number; // e.g. 7 sacs de 50 kg = 350 kg/m³
  steelKgPerM3Concrete: number; // e.g. 85 kg/m³
  blocksPerSqm: number; // e.g. 12.5 parpaings/m²
  mortarVolumePerSqmWall: number; // e.g. 0.025 m³/m²
  paintCoverageSqmPerLitre: number; // e.g. 9 m²/L par couche
  paintCoats: number; // e.g. 2 couches
  tileWasteFactor?: number;
}

export interface CalculatedMaterialLine {
  key: string;
  materialName: string;
  unit: string;
  formulaDescription: string;
  theoreticalQty: number;
  withWasteQty: number;
  availableStock: number;
  remainingToBuyQty: number;
  unitPriceXOF: number;
  estimatedCostXOF: number;
  matchedCatalogId?: string;
}

export interface MaterialCalculatorResult {
  workType: CalculatorWorkType;
  baseVolumeOrAreaLabel: string;
  baseQuantity: number;
  baseUnit: string;
  missingParameters: string[];
  lines: CalculatedMaterialLine[];
  totalEstimatedCostXOF: number;
  engineeringDisclaimer: string;
}

export const DEFAULT_CALCULATOR_HYPOTHESES: Omit<
  MaterialCalculatorInput,
  'workType' | 'lengthM' | 'widthM' | 'heightOrThicknessM' | 'count'
> = {
  wasteMarginPercent: 8,
  cementBagsPerM3Concrete: 7,
  steelKgPerM3Concrete: 85,
  blocksPerSqm: 12.5,
  mortarVolumePerSqmWall: 0.025,
  paintCoverageSqmPerLitre: 9,
  paintCoats: 2,
};

function findBestCatalogMatch(
  keywords: string[],
  catalog: MaterialCatalogItem[],
  reqs: PartMaterialRequirement[],
  movements: StockMovement[]
): {
  matchedCatalogId?: string;
  availableStock: number;
  catalogPrice?: number;
} {
  const mat = catalog.find((m) =>
    keywords.some((kw) => `${m.name} ${m.category}`.toLowerCase().includes(kw.toLowerCase()))
  );
  if (!mat) return { availableStock: 0 };
  const sum = calculateMaterialSummary(mat, reqs, movements);
  return {
    matchedCatalogId: mat.id,
    availableStock: sum.availableStock,
    catalogPrice: mat.estimatedUnitPrice,
  };
}

function round2(n: number): number {
  return Math.max(0, Math.round(n * 100) / 100);
}

/**
 * Estime les besoins en matériaux de façon transparente et paramétrable.
 * Compare directement avec les stocks disponibles du catalogue actif.
 */
export function calculateWorkMaterials(
  input: MaterialCalculatorInput,
  catalog: MaterialCatalogItem[] = [],
  requirements: PartMaterialRequirement[] = [],
  movements: StockMovement[] = [],
  customUnitPrices: Record<string, number> = {}
): MaterialCalculatorResult {
  const L = Math.max(0, input.lengthM);
  const W = Math.max(0, input.widthM);
  const H = Math.max(0, input.heightOrThicknessM);
  const count = Math.max(1, input.count || 1);
  const wasteFactor = 1 + Math.max(0, input.wasteMarginPercent) / 100;

  const missingParameters: string[] = [];
  if (L <= 0) missingParameters.push('Longueur (m)');

  const rawLines: Array<{
    key: string;
    materialName: string;
    unit: string;
    formulaDescription: string;
    theoreticalQty: number;
    defaultPrice: number;
    keywords: string[];
  }> = [];

  let baseQuantity = 0;
  let baseUnit = 'm³';
  let baseVolumeOrAreaLabel = 'Volume calculé';

  const isConcreteWork =
    input.workType === 'Fondations' ||
    input.workType === 'Béton' ||
    input.workType === 'Poteaux' ||
    input.workType === 'Poutres' ||
    input.workType === 'Dalles';

  if (isConcreteWork) {
    if (W <= 0) missingParameters.push('Largeur / section (m)');
    if (H <= 0) missingParameters.push('Hauteur ou épaisseur (m)');
    const vol = round2(L * W * H * count);
    baseQuantity = vol;
    baseUnit = 'm³';
    baseVolumeOrAreaLabel =
      input.workType === 'Poteaux' || input.workType === 'Poutres'
        ? `Volume béton (${count} élément(s))`
        : 'Volume béton total';

    const steelRatio =
      input.workType === 'Poteaux' || input.workType === 'Poutres'
        ? Math.max(input.steelKgPerM3Concrete, 110)
        : input.steelKgPerM3Concrete;

    const cementBags = round2(vol * input.cementBagsPerM3Concrete);
    const sandM3 = round2(vol * 0.45);
    const gravelM3 = round2(vol * 0.85);
    const steelKg = round2(vol * steelRatio);
    const steelBars12m = round2(steelKg / 10.65); // ~barre 12m HA12 (0.888 kg/m)

    rawLines.push(
      {
        key: 'ciment',
        materialName: 'Ciment 42.5 (sacs 50 kg)',
        unit: 'sacs',
        formulaDescription: `${vol} m³ × ${input.cementBagsPerM3Concrete} sacs/m³`,
        theoreticalQty: cementBags,
        defaultPrice: 4200,
        keywords: ['ciment'],
      },
      {
        key: 'sable',
        materialName: 'Sable lavé',
        unit: 'm³',
        formulaDescription: `${vol} m³ × 0,45 m³/m³ (ratio béton 1:2:3 indicatif)`,
        theoreticalQty: sandM3,
        defaultPrice: 12000,
        keywords: ['sable'],
      },
      {
        key: 'gravier',
        materialName: 'Gravier / Basalte concassé',
        unit: 'm³',
        formulaDescription: `${vol} m³ × 0,85 m³/m³`,
        theoreticalQty: gravelM3,
        defaultPrice: 22000,
        keywords: ['gravier', 'basalte'],
      },
      {
        key: 'acier',
        materialName: 'Fer à béton (équiv. barres 12m HA12)',
        unit: 'barres',
        formulaDescription: `${vol} m³ × ${steelRatio} kg/m³ ÷ 10,65 kg/barre`,
        theoreticalQty: steelBars12m,
        defaultPrice: 5500,
        keywords: ['fer', 'acier'],
      }
    );

    if (input.workType === 'Poteaux' || input.workType === 'Poutres' || input.workType === 'Dalles') {
      const formworkSqm = round2(
        input.workType === 'Dalles'
          ? L * W * count
          : (2 * (W + H) * L) * count
      );
      rawLines.push({
        key: 'bois',
        materialName: 'Bois de coffrage / contreplaqué',
        unit: 'm²',
        formulaDescription:
          input.workType === 'Dalles'
            ? `Surface sous-face ${L} × ${W} m`
            : `Périmètre coffrage 2×(${W}+${H}) × ${L} m × ${count}`,
        theoreticalQty: formworkSqm,
        defaultPrice: 4500,
        keywords: ['bois', 'coffrage', 'madrier'],
      });
    }
  } else if (input.workType === 'Murs' || input.workType === 'Cloisons') {
    if (H <= 0) missingParameters.push('Hauteur du mur (m)');
    const area = round2(L * H * count);
    baseQuantity = area;
    baseUnit = 'm²';
    baseVolumeOrAreaLabel = 'Surface de maçonnerie nette';

    const blocks = Math.ceil(area * input.blocksPerSqm);
    const mortarVol = round2(area * input.mortarVolumePerSqmWall);
    const cementBags = round2(mortarVol * 6); // ~300 kg/m³ pour mortier de pose
    const sandM3 = round2(mortarVol * 1.05);

    rawLines.push(
      {
        key: 'parpaings',
        materialName: input.workType === 'Cloisons' ? 'Parpaings / Briques cloison 10 cm' : 'Parpaings creux 15×20×40',
        unit: 'unités',
        formulaDescription: `${area} m² × ${input.blocksPerSqm} unités/m²`,
        theoreticalQty: blocks,
        defaultPrice: input.workType === 'Cloisons' ? 350 : 450,
        keywords: ['parpaing', 'brique', 'agglo'],
      },
      {
        key: 'ciment',
        materialName: 'Ciment mortier de pose',
        unit: 'sacs',
        formulaDescription: `${area} m² × ${input.mortarVolumePerSqmWall} m³/m² × 6 sacs/m³`,
        theoreticalQty: cementBags,
        defaultPrice: 4200,
        keywords: ['ciment'],
      },
      {
        key: 'sable',
        materialName: 'Sable de maçonnerie',
        unit: 'm³',
        formulaDescription: `${mortarVol} m³ de mortier × 1,05`,
        theoreticalQty: sandM3,
        defaultPrice: 12000,
        keywords: ['sable'],
      }
    );
  } else if (input.workType === 'Enduits') {
    if (H <= 0) missingParameters.push('Hauteur (m)');
    const area = round2(L * H * count);
    const thicknessM = Math.max(0.01, W > 0 ? W : 0.02); // largeur sert d'épaisseur si renseignée
    baseQuantity = area;
    baseUnit = 'm²';
    baseVolumeOrAreaLabel = `Surface à enduire (épaisseur ${Math.round(thicknessM * 100)} cm)`;
    const vol = round2(area * thicknessM);
    rawLines.push(
      {
        key: 'ciment',
        materialName: 'Ciment pour enduit',
        unit: 'sacs',
        formulaDescription: `${area} m² × ${thicknessM} m × 7 sacs/m³`,
        theoreticalQty: round2(vol * 7),
        defaultPrice: 4200,
        keywords: ['ciment'],
      },
      {
        key: 'sable',
        materialName: 'Sable fin tamisé',
        unit: 'm³',
        formulaDescription: `${vol} m³ × 1,10`,
        theoreticalQty: round2(vol * 1.1),
        defaultPrice: 12000,
        keywords: ['sable'],
      }
    );
  } else if (input.workType === 'Carrelage') {
    if (W <= 0) missingParameters.push('Largeur de la zone (m)');
    const area = round2(L * W * count);
    baseQuantity = area;
    baseUnit = 'm²';
    baseVolumeOrAreaLabel = 'Surface à carreler';
    rawLines.push(
      {
        key: 'carrelage',
        materialName: 'Carrelage sol / mur',
        unit: 'm²',
        formulaDescription: `Surface ${L} × ${W} m × ${count}`,
        theoreticalQty: area,
        defaultPrice: 7500,
        keywords: ['carrelage'],
      },
      {
        key: 'ciment_colle',
        materialName: 'Ciment-colle (sacs 25 kg)',
        unit: 'sacs',
        formulaDescription: `${area} m² × 0,25 sac/m² (~6 kg/m²)`,
        theoreticalQty: round2(area * 0.25),
        defaultPrice: 4800,
        keywords: ['ciment', 'colle'],
      }
    );
  } else if (input.workType === 'Peinture') {
    if (H <= 0) missingParameters.push('Hauteur des parois (m)');
    const area = round2(L * H * count);
    baseQuantity = area;
    baseUnit = 'm²';
    baseVolumeOrAreaLabel = `Surface à peindre (${input.paintCoats} couche(s))`;
    const litres = round2((area * Math.max(1, input.paintCoats)) / Math.max(1, input.paintCoverageSqmPerLitre));
    const buckets15L = Math.ceil(litres / 15);
    rawLines.push({
      key: 'peinture',
      materialName: 'Peinture acrylique (pots 15L / équiv. litres)',
      unit: 'litres',
      formulaDescription: `(${area} m² × ${input.paintCoats} couches) ÷ ${input.paintCoverageSqmPerLitre} m²/L (~${buckets15L} seaux 15L)`,
      theoreticalQty: litres,
      defaultPrice: 2800,
      keywords: ['peinture'],
    });
  } else if (input.workType === 'Toiture') {
    if (W <= 0) missingParameters.push('Largeur / portée (m)');
    const area = round2(L * W * count * 1.12); // +12% pente & recouvrements indicatifs
    baseQuantity = area;
    baseUnit = 'm²';
    baseVolumeOrAreaLabel = 'Surface développée de couverture (+12% pente/recouvrement)';
    rawLines.push(
      {
        key: 'couverture',
        materialName: 'Tôles bac alu / tuiles / étanchéité',
        unit: 'm²',
        formulaDescription: `${L} × ${W} m × 1,12 (pente & recouvrements)`,
        theoreticalQty: area,
        defaultPrice: 8500,
        keywords: ['tôle', 'toit', 'bois'],
      },
      {
        key: 'bois',
        materialName: 'Pannes & chevrons bois/acier',
        unit: 'ml',
        formulaDescription: `${area} m² × 1,8 ml/m²`,
        theoreticalQty: round2(area * 1.8),
        defaultPrice: 3200,
        keywords: ['bois', 'charpente'],
      }
    );
  } else if (input.workType === 'Plomberie') {
    if (W <= 0) missingParameters.push('Nombre de points d’eau / largeur zone');
    const linear = round2(L * count);
    const points = Math.max(1, Math.round(W));
    baseQuantity = linear;
    baseUnit = 'ml';
    baseVolumeOrAreaLabel = `Linéaire réseau (${points} point(s) d’eau)`;
    rawLines.push(
      {
        key: 'tuyaux',
        materialName: 'Tuyaux PVC & Multicouche',
        unit: 'ml',
        formulaDescription: `Linéaire alimentation + évacuation (${linear} ml)`,
        theoreticalQty: linear,
        defaultPrice: 2400,
        keywords: ['tuyau', 'plomberie', 'pvc'],
      },
      {
        key: 'raccords',
        materialName: 'Lots raccords, vannes & siphons',
        unit: 'lots',
        formulaDescription: `1 lot complet par point d’eau (${points})`,
        theoreticalQty: points,
        defaultPrice: 18500,
        keywords: ['plomberie'],
      }
    );
  } else if (input.workType === 'Électricité') {
    if (W <= 0) missingParameters.push('Nombre de circuits / points lumineux');
    const linear = round2(L * count);
    const points = Math.max(1, Math.round(W));
    baseQuantity = linear;
    baseUnit = 'ml';
    baseVolumeOrAreaLabel = `Linéaire câblage & gaines (${points} points)`;
    rawLines.push(
      {
        key: 'cables',
        materialName: 'Câbles rigides & gaines ICTA',
        unit: 'ml',
        formulaDescription: `Linéaire total tirage (${linear} ml)`,
        theoreticalQty: linear,
        defaultPrice: 1250,
        keywords: ['câble', 'electri', 'gaine'],
      },
      {
        key: 'appareillage',
        materialName: 'Appareillage (prises, interrupteurs, disjoncteurs)',
        unit: 'unités',
        formulaDescription: `${points} points équipés`,
        theoreticalQty: points,
        defaultPrice: 5500,
        keywords: ['electri'],
      }
    );
  }

  const lines: CalculatedMaterialLine[] = rawLines.map((rl) => {
    const withWasteQty = round2(rl.theoreticalQty * wasteFactor);
    const match = findBestCatalogMatch(rl.keywords, catalog, requirements, movements);
    const unitPriceXOF =
      customUnitPrices[rl.key] !== undefined
        ? Math.max(0, customUnitPrices[rl.key])
        : match.catalogPrice ?? rl.defaultPrice;
    const remainingToBuyQty = round2(Math.max(0, withWasteQty - match.availableStock));
    const estimatedCostXOF = Math.round(remainingToBuyQty * unitPriceXOF);

    return {
      key: rl.key,
      materialName: rl.materialName,
      unit: rl.unit,
      formulaDescription: rl.formulaDescription,
      theoreticalQty: rl.theoreticalQty,
      withWasteQty,
      availableStock: match.availableStock,
      remainingToBuyQty,
      unitPriceXOF,
      estimatedCostXOF,
      matchedCatalogId: match.matchedCatalogId,
    };
  });

  const totalEstimatedCostXOF = lines.reduce((sum, l) => sum + l.estimatedCostXOF, 0);

  return {
    workType: input.workType,
    baseVolumeOrAreaLabel,
    baseQuantity,
    baseUnit,
    missingParameters,
    lines,
    totalEstimatedCostXOF,
    engineeringDisclaimer:
      'Estimations indicatives basées sur vos hypothèses paramétrables. Les sections de béton armé, ferraillages et portées structurelles doivent impérativement être dimensionnées et validées par un ingénieur génie civil qualifié.',
  };
}
