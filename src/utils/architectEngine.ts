import type {
  ArchitecturalBrief,
  ArchitecturalConceptType,
  ArchitecturalProposal,
  ArchitecturalRoomPlan,
} from '../types/btp';
import { SENEGAL_REGION_COEFFICIENTS } from '../config/btpConstants';

export interface PlotEnvelopeMetrics {
  landAreaSqm: number;
  buildableLengthM: number;
  buildableWidthM: number;
  maxGroundFootprintSqm: number;
  setbacksAreaSqm: number;
  isDimensionsConsistent: boolean;
  warnings: string[];
}

/**
 * Calcule l'enveloppe constructible réelle du terrain après déduction des reculs.
 * Vérifie la cohérence entre L x l et la superficie totale déclarée.
 */
export function computePlotEnvelope(brief: ArchitecturalBrief): PlotEnvelopeMetrics {
  const safeL = Math.max(4, brief.landLengthM || 20);
  const safeW = Math.max(4, brief.landWidthM || 15);
  const rectArea = Math.round(safeL * safeW * 10) / 10;
  const declaredArea = Math.max(16, brief.landAreaSqm || rectArea);

  const ratioDiff = Math.abs(rectArea - declaredArea) / Math.max(1, declaredArea);
  const isDimensionsConsistent = ratioDiff <= 0.18 || brief.plotShape === 'irreguliere' || brief.plotShape === 'trapezoidale';

  const sideReduction =
    brief.accessibleFacades >= 2
      ? brief.setbackSideM * 1.5
      : brief.setbackSideM * 2;
  const buildableWidthM = Math.max(3, Math.round((safeW - sideReduction) * 10) / 10);
  const buildableLengthM = Math.max(
    4,
    Math.round((safeL - brief.setbackFrontM - brief.setbackBackM) * 10) / 10
  );

  // En zone urbaine sénégalaise, un CES indicatif raisonnable reste <= 65% à 75% selon le nombre de façades
  const maxCosRatio = brief.accessibleFacades >= 2 ? 0.72 : 0.65;
  const envelopeRect = buildableWidthM * buildableLengthM;
  const maxGroundFootprintSqm = Math.round(
    Math.min(envelopeRect, declaredArea * maxCosRatio) * 10
  ) / 10;
  const setbacksAreaSqm = Math.max(0, Math.round((declaredArea - maxGroundFootprintSqm) * 10) / 10);

  const warnings: string[] = [];
  if (!isDimensionsConsistent) {
    warnings.push(
      `Écart détecté entre L × l (${rectArea} m²) et la superficie déclarée (${declaredArea} m²). Vérifiez les cotes exactes du bornage.`
    );
  }
  if (brief.slopePercent >= 8) {
    warnings.push(
      `Pente terrain de ${brief.slopePercent}% : prévoir un nivellement, drainage pluvial et mur de soutènement validés par un géotechnicien.`
    );
  }
  if (!brief.adjoiningConstraints.trim()) {
    warnings.push(
      'Contraintes de mitoyenneté/servitudes non précisées : vérifier le règlement d’urbanisme local (code de la construction).'
    );
  }
  if (brief.accessibleFacades === 1) {
    warnings.push(
      'Parcelle à 1 seule façade sur rue : privilégier un puits de lumière ou patio intérieur pour la ventilation naturelle.'
    );
  }

  return {
    landAreaSqm: declaredArea,
    buildableLengthM,
    buildableWidthM,
    maxGroundFootprintSqm,
    setbacksAreaSqm,
    isDimensionsConsistent,
    warnings,
  };
}

export function buildSenegalBioclimaticGuidance(brief: ArchitecturalBrief): string[] {
  const tips: string[] = [
    `Orientation façade principale ${brief.orientation} : protéger les baies Ouest/Sud-Ouest par des brise-soleil ou débords de dalle (>= 80 cm) contre la chaleur d’après-midi.`,
    'Positionner les pièces de vie traversantes Nord-Ouest / Sud-Est pour capter les alizés côtiers et réduire le recours à la climatisation.',
  ];
  if (brief.accessibleFacades <= 2) {
    tips.push(
      'Créer une cour intérieure ou gaine d’aération haute afin de maintenir une convection thermique continue dans les chambres.'
    );
  }
  if (brief.region === 'Dakar' || brief.region === 'Thiès' || brief.region === 'Saint-Louis') {
    tips.push(
      `Climat littoral (${brief.region}) : privilégier des enduits clairs à fort albédo, menuiseries aluminium anticorrosion et ventilation croisée.`
    );
  } else {
    tips.push(
      `Climat chaud intérieur (${brief.region}) : renforcer l’inertie thermique (parpaings pleins ou double cloison / toiture isolée) et limiter les vitrages directs au Sud-Ouest.`
    );
  }
  return tips;
}

const CONCEPT_META: Record<
  ArchitecturalConceptType,
  {
    label: string;
    summary: string;
    footprintFactor: number;
    ventBonus: number;
    lightBonus: number;
    spaceBonus: number;
    costFactor: number;
    extensibilityNote: string;
  }
> = {
  compacte: {
    label: 'Maison compacte optimisée',
    summary: 'Emprise réduite minimisant les murs porteurs, coûts de fondation et linéaires de réseaux.',
    footprintFactor: 0.78,
    ventBonus: 0,
    lightBonus: 0,
    spaceBonus: 1.5,
    costFactor: 0.94,
    extensibilityNote: 'Extension horizontale possible sur la cour arrière dégagée.',
  },
  cour_interieure: {
    label: 'Maison à cour intérieure (Patio)',
    summary: 'Plan en U ou L autour d’un patio central rafraîchissant, idéal pour l’intimité et la ventilation.',
    footprintFactor: 0.88,
    ventBonus: 2,
    lightBonus: 2,
    spaceBonus: 0.5,
    costFactor: 1.03,
    extensibilityNote: 'Ailes latérales aménageables sans condamner l’éclairage naturel.',
  },
  jardin: {
    label: 'Maison avec grand jardin paysager',
    summary: 'Séjour ouvert sur l’espace vert avant/arrière, favorisant la vie extérieure familiale.',
    footprintFactor: 0.72,
    ventBonus: 1.5,
    lightBonus: 1.5,
    spaceBonus: 0.8,
    costFactor: 1.0,
    extensibilityNote: 'Permet l’ajout ultérieur d’une dépendance ou d’un abri jardin.',
  },
  terrasse: {
    label: 'Maison à terrasse panoramique',
    summary: 'Valorisation de la toiture-terrasse accessible et des balcons ombragés avec pergola.',
    footprintFactor: 0.84,
    ventBonus: 1.2,
    lightBonus: 1.4,
    spaceBonus: 1.0,
    costFactor: 1.05,
    extensibilityNote: 'Dalle haute dimensionnée en attente pour pergola ou espace réception.',
  },
  evolutive: {
    label: 'Maison évolutive (prête pour +1 étage)',
    summary: 'Noyau escalier et trémie anticipés dès le RDC pour surélévation progressive selon le budget.',
    footprintFactor: 0.8,
    ventBonus: 1.0,
    lightBonus: 1.0,
    spaceBonus: 1.2,
    costFactor: 1.06,
    extensibilityNote: 'Structure poteaux/semelles prévue pour extension R+1 / R+2 (à faire valider par ingénieur).',
  },
  petite_parcelle: {
    label: 'Optimisée petite parcelle urbaine',
    summary: 'Exploitation verticale rationnelle et dégagements minimisés pour terrains étroits (< 250 m²).',
    footprintFactor: 0.92,
    ventBonus: 0.5,
    lightBonus: 0.8,
    spaceBonus: 2.0,
    costFactor: 0.97,
    extensibilityNote: 'Extension verticale uniquement (emprise au sol quasi optimisée).',
  },
};

function buildRoomInventory(brief: ArchitecturalBrief): Array<{
  name: string;
  zone: ArchitecturalRoomPlan['zone'];
  areaSqm: number;
  preferredFloor: number;
  doorsCount: number;
  windowsCount: number;
  furnitureHint: string;
}> {
  const rooms: Array<{
    name: string;
    zone: ArchitecturalRoomPlan['zone'];
    areaSqm: number;
    preferredFloor: number;
    doorsCount: number;
    windowsCount: number;
    furnitureHint: string;
  }> = [];

  if (brief.hasLivingDining) {
    rooms.push({
      name: 'Salon & Salle à manger',
      zone: 'jour',
      areaSqm: Math.max(22, Math.min(48, Math.round(brief.landAreaSqm * 0.085))),
      preferredFloor: 0,
      doorsCount: 2,
      windowsCount: 3,
      furnitureHint: 'Canapé L + table 6-8 couverts + meuble TV',
    });
  }

  if (brief.hasKitchen) {
    rooms.push({
      name: 'Cuisine équipée',
      zone: 'service',
      areaSqm: 12,
      preferredFloor: 0,
      doorsCount: 2,
      windowsCount: 1,
      furnitureHint: 'Linéaire cuisson + îlot/évier + réfrigérateur',
    });
  }

  if (brief.hasLaundry) {
    rooms.push({
      name: 'Buanderie',
      zone: 'service',
      areaSqm: 5,
      preferredFloor: 0,
      doorsCount: 1,
      windowsCount: 1,
      furnitureHint: 'Lave-linge + rangement linge',
    });
  }

  const bedroomCount = Math.max(1, brief.bedrooms);
  for (let i = 1; i <= bedroomCount; i++) {
    const isMaster = i === 1;
    const onUpper = brief.floors > 1 && i > 1 ? 1 : 0;
    rooms.push({
      name: isMaster ? 'Chambre parentale' : `Chambre ${i}`,
      zone: 'nuit',
      areaSqm: isMaster ? 18 : 13,
      preferredFloor: Math.min(brief.floors - 1, onUpper),
      doorsCount: 1,
      windowsCount: isMaster ? 2 : 1,
      furnitureHint: isMaster ? 'Lit 180x200 + dressing + chevets' : 'Lit 140x190 + placard + bureau',
    });
  }

  const bathCount = Math.max(1, brief.bathrooms);
  for (let i = 1; i <= bathCount; i++) {
    const floor = brief.floors > 1 && i > 1 ? 1 : 0;
    rooms.push({
      name: i === 1 ? 'Salle d’eau / WC visiteurs' : `Salle de bain ${i}`,
      zone: 'service',
      areaSqm: i === 1 ? 4.5 : 5.5,
      preferredFloor: Math.min(brief.floors - 1, floor),
      doorsCount: 1,
      windowsCount: 1,
      furnitureHint: 'Douche italienne + vasque + WC',
    });
  }

  for (let i = 1; i <= Math.max(0, brief.storageRooms); i++) {
    rooms.push({
      name: `Dégagement / Rangement ${i}`,
      zone: 'service',
      areaSqm: 4,
      preferredFloor: brief.floors > 1 && i > 1 ? 1 : 0,
      doorsCount: 1,
      windowsCount: 0,
      furnitureHint: 'Étagères toute hauteur',
    });
  }

  if (brief.hasStairs || brief.floors > 1) {
    rooms.push({
      name: 'Cage d’escalier & trémie',
      zone: 'circulation',
      areaSqm: 8,
      preferredFloor: 0,
      doorsCount: 0,
      windowsCount: 1,
      furnitureHint: 'Volée double quart-tournant (largeur 1,05 m)',
    });
  }

  if (brief.garageSpaces > 0) {
    rooms.push({
      name: `Garage / Parking (${brief.garageSpaces} pl.)`,
      zone: 'exterieur',
      areaSqm: brief.garageSpaces * 15,
      preferredFloor: 0,
      doorsCount: 2,
      windowsCount: 1,
      furnitureHint: `${brief.garageSpaces} véhicule(s)`,
    });
  }

  if (brief.terraceAreaSqm > 0) {
    rooms.push({
      name: 'Terrasse ombragée',
      zone: 'exterieur',
      areaSqm: brief.terraceAreaSqm,
      preferredFloor: 0,
      doorsCount: 1,
      windowsCount: 0,
      furnitureHint: 'Salon extérieur + pergola brise-soleil',
    });
  }

  if (brief.hasOutbuilding) {
    rooms.push({
      name: 'Dépendance / Gardien',
      zone: 'exterieur',
      areaSqm: 14,
      preferredFloor: 0,
      doorsCount: 1,
      windowsCount: 1,
      furnitureHint: 'Studio annexe + sanitaires',
    });
  }

  if (brief.hasPool) {
    rooms.push({
      name: 'Bassin Piscine',
      zone: 'exterieur',
      areaSqm: 28,
      preferredFloor: 0,
      doorsCount: 0,
      windowsCount: 0,
      furnitureHint: 'Bassin 7m × 4m + plage',
    });
  }

  for (const cr of brief.customRooms) {
    if (!cr.name.trim()) continue;
    rooms.push({
      name: cr.name.trim(),
      zone: 'jour',
      areaSqm: Math.max(4, cr.areaSqm || 10),
      preferredFloor: Math.max(0, Math.min(brief.floors - 1, cr.floorLevel || 0)),
      doorsCount: 1,
      windowsCount: 1,
      furnitureHint: 'Aménagement personnalisé',
    });
  }

  return rooms;
}

/**
 * Emballe géométriquement les pièces à l'intérieur de l'enveloppe constructible 2D
 * afin de produire un plan schématique sans chevauchement et aux cotes cohérentes.
 */
function layoutFloorRooms2D(
  floorRooms: ReturnType<typeof buildRoomInventory>,
  floor: number,
  buildableWidthM: number,
  buildableLengthM: number,
  concept: ArchitecturalConceptType
): ArchitecturalRoomPlan[] {
  const placed: ArchitecturalRoomPlan[] = [];
  const innerRooms = floorRooms.filter((r) => r.zone !== 'exterieur');
  const extRooms = floorRooms.filter((r) => r.zone === 'exterieur');

  // Patio central réservé pour le concept cour_interieure au RDC
  const hasCentralPatio = concept === 'cour_interieure' && floor === 0;
  const maxSpanW = Math.max(4, buildableWidthM * (concept === 'compacte' ? 0.85 : 0.96));
  const rowGap = 0.2;
  let cursorX = 0;
  let cursorY = 0;
  let rowHeight = 0;

  if (hasCentralPatio) {
    const patioW = Math.min(4.2, Math.max(2.8, maxSpanW * 0.34));
    const patioD = 3.6;
    placed.push({
      id: `rm-patio-${floor}`,
      name: 'Patio / Cour intérieure ventilée',
      zone: 'exterieur',
      floor,
      widthM: Math.round(patioW * 10) / 10,
      depthM: patioD,
      areaSqm: Math.round(patioW * patioD * 10) / 10,
      xM: Math.round((maxSpanW - patioW) * 10) / 10,
      yM: 3.4,
      doorsCount: 2,
      windowsCount: 4,
      furnitureHint: 'Végétation & ventilation naturelle',
    });
  }

  innerRooms.forEach((rm, idx) => {
    const targetRatio = rm.areaSqm >= 24 ? 1.45 : 1.15;
    let w = Math.sqrt(rm.areaSqm * targetRatio);
    w = Math.min(maxSpanW, Math.max(2.0, Math.round(w * 10) / 10));
    const d = Math.max(2.0, Math.round((rm.areaSqm / w) * 10) / 10);

    if (cursorX + w > maxSpanW + 0.05) {
      cursorX = 0;
      cursorY = Math.round((cursorY + rowHeight + rowGap) * 10) / 10;
      rowHeight = 0;
    }

    placed.push({
      id: `rm-${concept}-${floor}-${idx}`,
      name: rm.name,
      zone: rm.zone,
      floor,
      widthM: w,
      depthM: d,
      areaSqm: Math.round(w * d * 10) / 10,
      xM: Math.round(cursorX * 10) / 10,
      yM: Math.round(cursorY * 10) / 10,
      doorsCount: rm.doorsCount,
      windowsCount: rm.windowsCount,
      furnitureHint: rm.furnitureHint,
    });

    cursorX = Math.round((cursorX + w + rowGap) * 10) / 10;
    rowHeight = Math.max(rowHeight, d);
  });

  // Placer les annexes extérieures sous le bâti principal (dans la limite du terrain)
  let extX = 0;
  const extBaseY = Math.min(buildableLengthM + 0.6, cursorY + rowHeight + 0.8);
  extRooms.forEach((rm, idx) => {
    const w = Math.min(maxSpanW, Math.max(2.8, Math.round(Math.sqrt(rm.areaSqm * 1.4) * 10) / 10));
    const d = Math.max(2.2, Math.round((rm.areaSqm / w) * 10) / 10);
    if (extX + w > maxSpanW + 0.5) {
      extX = 0;
    }
    placed.push({
      id: `rm-ext-${concept}-${floor}-${idx}`,
      name: rm.name,
      zone: rm.zone,
      floor,
      widthM: w,
      depthM: d,
      areaSqm: Math.round(w * d * 10) / 10,
      xM: Math.round(extX * 10) / 10,
      yM: Math.round(extBaseY * 10) / 10,
      doorsCount: rm.doorsCount,
      windowsCount: rm.windowsCount,
      furnitureHint: rm.furnitureHint,
    });
    extX = Math.round((extX + w + 0.5) * 10) / 10;
  });

  return placed;
}

export function generateArchitecturalProposals(
  brief: ArchitecturalBrief
): ArchitecturalProposal[] {
  const envelope = computePlotEnvelope(brief);
  const bioclimatic = buildSenegalBioclimaticGuidance(brief);
  const inventory = buildRoomInventory(brief);
  const regFactor = SENEGAL_REGION_COEFFICIENTS[brief.region]?.factor ?? 1.04;

  const concepts: ArchitecturalConceptType[] = [
    'compacte',
    'cour_interieure',
    'jardin',
    'terrasse',
    'evolutive',
    'petite_parcelle',
  ];

  const baseIndoorNeed = inventory
    .filter((r) => r.zone !== 'exterieur')
    .reduce((sum, r) => sum + r.areaSqm, 0);
  const circulationRatio = 0.14; // 14% couloirs, entrées, dégagements

  return concepts.map((concept) => {
    const meta = CONCEPT_META[concept];
    const scaledIndoor = Math.round(baseIndoorNeed * (concept === 'compacte' || concept === 'petite_parcelle' ? 0.92 : 1.0) * 10) / 10;
    const circulationAreaSqm = Math.round(scaledIndoor * circulationRatio * 10) / 10;
    const totalBuiltAreaSqm = Math.round((scaledIndoor + circulationAreaSqm) * 10) / 10;
    const floors = Math.max(1, brief.floors);
    const footprintAreaSqm = Math.round((totalBuiltAreaSqm / floors) * 10) / 10;

    const remainingOutdoorAreaSqm = Math.max(
      0,
      Math.round((envelope.landAreaSqm - footprintAreaSqm) * 10) / 10
    );

    const warnings = [...envelope.warnings];
    if (footprintAreaSqm > envelope.maxGroundFootprintSqm) {
      warnings.push(
        `Emprise au sol estimée (${footprintAreaSqm} m²) supérieure à la zone constructible après reculs (${envelope.maxGroundFootprintSqm} m²). Envisager un niveau supplémentaire (R+${floors}) ou réduire la surface des pièces.`
      );
    }

    // Coût indicatif gros/second œuvre Sénégal (~245 000 FCFA/m² base standard * facteur concept * facteur région)
    const baseCostPerSqm = 245000;
    const extraExteriorCost =
      (brief.hasPool ? 6500000 : 0) +
      (brief.terraceAreaSqm > 0 ? brief.terraceAreaSqm * 85000 : 0) +
      (brief.hasOutbuilding ? 3200000 : 0);
    const indicativeCostXOF = Math.round(
      totalBuiltAreaSqm * baseCostPerSqm * meta.costFactor * regFactor + extraExteriorCost
    );

    if (brief.availableBudgetXOF > 0 && indicativeCostXOF > brief.availableBudgetXOF) {
      warnings.push(
        `Budget indicatif supérieur de ${Math.round(((indicativeCostXOF - brief.availableBudgetXOF) / brief.availableBudgetXOF) * 100)}% à l’enveloppe disponible.`
      );
    }

    const allRooms: ArchitecturalRoomPlan[] = [];
    for (let fl = 0; fl < floors; fl++) {
      const flRooms = inventory.filter((r) => r.preferredFloor === fl);
      allRooms.push(
        ...layoutFloorRooms2D(
          flRooms,
          fl,
          envelope.buildableWidthM,
          envelope.buildableLengthM,
          concept
        )
      );
    }

    const baseVent = brief.accessibleFacades >= 2 ? 7.5 : 5.8;
    const baseLight = brief.accessibleFacades >= 2 ? 7.8 : 6.0;
    const baseOpt = envelope.landAreaSqm <= 250 ? 7.5 : 8.0;

    return {
      id: `prop-${concept}`,
      concept,
      label: meta.label,
      summary: meta.summary,
      footprintAreaSqm,
      totalBuiltAreaSqm,
      circulationAreaSqm,
      remainingOutdoorAreaSqm,
      roomsCount: inventory.filter((r) => r.zone !== 'exterieur').length,
      ventilationScore: Math.min(10, Math.round((baseVent + meta.ventBonus) * 10) / 10),
      daylightScore: Math.min(10, Math.round((baseLight + meta.lightBonus) * 10) / 10),
      spaceOptimizationScore: Math.min(10, Math.round((baseOpt + meta.spaceBonus) * 10) / 10),
      extensibilityNote: meta.extensibilityNote,
      indicativeCostXOF,
      bioclimaticRecommendations: bioclimatic,
      warnings,
      rooms: allRooms,
    };
  });
}
