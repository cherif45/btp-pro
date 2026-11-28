import 'dotenv/config';
import express, { Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

interface NiaMessagePayload {
  role: 'user' | 'assistant';
  content: string;
}

interface NiaChatRequestBody {
  message?: string;
  history?: NiaMessagePayload[];
  contextSummary?: string;
  organizationName?: string;
  userRoleLabel?: string;
}

const NIA_SYSTEM_INSTRUCTION = `Tu es NIA, le Copilote BTP intelligent de la plateforme BTP PRO (marché Sénégal / Afrique de l'Ouest, devise FCFA / XOF, fuseau Africa/Dakar).

RÈGLES IMPÉRATIVES :
1. Tu t'exprimes exclusivement en français professionnel, clair, structuré et actionnable.
2. Tu t'appuies STRICTEMENT sur les données réelles fournies dans le contexte JSON de l'application (projets, parties, tâches & dépendances, stocks, dépenses, fournisseurs, commandes, modifications/variantes, contrôles qualité, sécurité, maintenance). N'invente JAMAIS de chiffres, de factures, de prix ou de coordonnées absents du contexte. Si une donnée manque, signale-le explicitement.
3. Distingue systématiquement :
   - Progression physique (%) vs consommation budgétaire (%) vs état des stocks.
   - Montants estimatifs / simulés vs dépenses comptabilisées réelles.
   - Une dépense ou commande n'est jamais une utilisation de matériau.
4. Pour tout conseil portant sur la structure (fondations, poteaux, poutres, dalles, ferraillage, portées, surélévation) ou la sécurité chantier, rappelle obligatoirement la validation par un ingénieur génie civil qualifié ou un bureau de contrôle.
5. Tu n'exécutes JAMAIS de transaction financière, validation de commande, modification de budget ou suppression sans confirmation explicite de l'utilisateur dans l'interface.
6. Pour les questions multi-chantiers, comparaisons fournisseurs ou impacts de variantes, cite précisément les noms de chantiers, références et montants issus du contexte.`;

interface NiaArchitectRequestBody {
  briefSummary?: string;
  envelopeSummary?: string;
  selectedConceptLabel?: string;
  organizationName?: string;
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({
      status: 'ok',
      service: 'btp-pro-api',
      geminiConfigured: Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY'),
      timestamp: new Date().toISOString(),
    });
  });

  app.post('/api/nia/chat', async (req: Request, res: Response) => {
    const body = (req.body || {}) as NiaChatRequestBody;
    const message = typeof body.message === 'string' ? body.message.trim() : '';

    if (!message || message.length > 4000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Veuillez saisir une question valide (maximum 4000 caractères).',
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_NOT_CONFIGURED',
        message:
          "La clé API Gemini (GEMINI_API_KEY) n'est pas configurée côté serveur. Ajoutez-la dans Settings > Secrets pour activer les réponses génératives de NIA.",
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const historyText = Array.isArray(body.history)
        ? body.history
            .slice(-8)
            .map((m) => `${m.role === 'user' ? 'Utilisateur' : 'NIA'}: ${String(m.content || '').slice(0, 1200)}`)
            .join('\n')
        : '';

      const prompt = [
        `Organisation active : ${String(body.organizationName || 'Non spécifiée').slice(0, 120)}`,
        `Profil utilisateur : ${String(body.userRoleLabel || 'Utilisateur').slice(0, 80)}`,
        '',
        '--- DONNÉES RÉELLES ACTUELLES DE L’APPLICATION ---',
        String(body.contextSummary || '{}').slice(0, 22000),
        '--- FIN DES DONNÉES ---',
        historyText ? `\nHistorique récent :\n${historyText}` : '',
        `\nQuestion de l'utilisateur : ${message}`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: NIA_SYSTEM_INSTRUCTION,
        },
      });

      const replyText = response.text?.trim();
      if (!replyText) {
        res.status(502).json({
          error: 'EMPTY_RESPONSE',
          message: "NIA n'a reçu aucune réponse exploitable du modèle. Veuillez réessayer.",
        });
        return;
      }

      res.json({
        reply: replyText,
        model: 'gemini-4-hydrogen',
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Erreur serveur inattendue';
      const status =
        typeof (err as { status?: number })?.status === 'number'
          ? (err as { status: number }).status
          : 500;
      res.status(status >= 400 && status < 600 ? status : 500).json({
        error: 'GEMINI_API_ERROR',
        message: `Impossible de joindre NIA (${errMsg}). Vérifiez votre clé dans Settings > Secrets.`,
      });
    }
  });

  app.post('/api/nia/architect', async (req: Request, res: Response) => {
    const body = (req.body || {}) as NiaArchitectRequestBody;
    const briefSummary = typeof body.briefSummary === 'string' ? body.briefSummary.trim() : '';
    if (!briefSummary || briefSummary.length > 6000) {
      res.status(400).json({
        error: 'INVALID_INPUT',
        message: 'Paramètres du terrain invalides pour analyse architecturale.',
      });
      return;
    }

    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
      res.status(503).json({
        error: 'GEMINI_NOT_CONFIGURED',
        message:
          "Clé API Gemini absente : les plans schématiques 2D et scores locaux restent disponibles, mais la note architecturale IA nécessite GEMINI_API_KEY.",
      });
      return;
    }

    try {
      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const prompt = [
        `Analyse architecturale préliminaire au Sénégal (BTP PRO) pour : ${String(body.organizationName || 'Client').slice(0, 120)}`,
        `Concept sélectionné : ${String(body.selectedConceptLabel || 'Standard').slice(0, 120)}`,
        `Données terrain & programme :\n${briefSummary}`,
        body.envelopeSummary ? `Enveloppe constructible calculée :\n${String(body.envelopeSummary).slice(0, 2000)}` : '',
        '',
        'Fournis en 4 sections concises :',
        '1. Optimisation bioclimatique adaptée au climat sénégalais (ventilation traversante, protection solaire Ouest, reculs).',
        '2. Points de vigilance fonctionnels sur la distribution jour/nuit/service.',
        '3. Estimation des postes à surveiller vis-à-vis du budget en FCFA.',
        '4. Rappel obligatoire : étude géotechnique, notes de calcul béton armé et plans d’exécution doivent être validés par un architecte et un ingénieur génie civil agréés.',
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: prompt,
        config: {
          systemInstruction: NIA_SYSTEM_INSTRUCTION,
        },
      });

      const notes = response.text?.trim();
      if (!notes) {
        res.status(502).json({
          error: 'EMPTY_RESPONSE',
          message: "Aucune recommandation architecturale reçue du modèle.",
        });
        return;
      }

      res.json({
        notes,
        model: 'gemini-4-hydrogen',
        timestamp: new Date().toISOString(),
      });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'Erreur serveur inattendue';
      res.status(500).json({
        error: 'GEMINI_API_ERROR',
        message: `Analyse NIA Architecte indisponible (${errMsg}).`,
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`BTP PRO server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((error) => {
  console.error('Failed to start BTP PRO server:', error);
  process.exit(1);
});
