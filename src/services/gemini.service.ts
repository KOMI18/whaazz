import axios from 'axios';

const MODEL = 'gemini-3.5-flash-lite';

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };
const filePart = (file: Express.Multer.File): Part => ({
  // « audio/webm;codecs=opus » : Gemini attend le type seul
  inlineData: { mimeType: file.mimetype.split(';')[0]!, data: file.buffer.toString('base64') },
});

const generate = async (parts: Part[], maxOutputTokens: number): Promise<string | null> => {
  const { data } = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    { contents: [{ parts }], generationConfig: { maxOutputTokens } },
    { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' }, timeout: 30_000 },
  ).catch((error) => { throw new Error(`Gemini : ${error.response?.data?.error?.message ?? error.message}`); });
  const answer: { text?: string }[] = data.candidates?.[0]?.content?.parts ?? [];
  return answer.map((part) => part.text ?? '').join('').trim() || null;
};

/** Décrit une image avec Gemini. */
export const describeImage = (file: Express.Multer.File, prompt: string) => generate([{ text: prompt }, filePart(file)], 1000);

const FORMATS = {
  goal: "le rôle de l'agent : une ou deux phrases courtes, à l'infinitif, sans titre ni liste. Exemple : « Présenter nos robes, répondre sur les prix et prendre les commandes. »",
  instructions: "les consignes de l'agent : une liste de 3 à 10 lignes courtes commençant par « - », à l'impératif, adressées à l'agent. Une idée par ligne, sans titre.",
  product: "la description d'un produit, que l'agent lira pour renseigner les clients et reconnaître le produit : 1 à 4 phrases courtes et factuelles, sans titre ni slogan (aspect, couleurs, matière, tailles, contenu, usage, selon ce qui est dit). Le prix et le stock sont saisis ailleurs : ne les écris pas.",
};
export type HelpKind = keyof typeof FORMATS;
export const isHelpKind = (value: unknown): value is HelpKind => typeof value === 'string' && Object.hasOwn(FORMATS, value);

/** Met au propre ce que le commerçant a écrit ou dit. null = rien d'exploitable. */
export const writeInstructions = async (input: {
  kind: HelpKind; request: string; current: string; business: string; product: string; audio?: Express.Multer.File | undefined;
}): Promise<string | null> => {
  const prompt = `Tu aides un commerçant camerounais à préparer les textes de l'agent WhatsApp qui répond à ses clients.
Il explique ce qu'il veut avec ses mots, par écrit ou dans un message vocal, en français, en anglais, en pidgin ou en camfranglais.
Il peut citer des lieux du Cameroun (Akwa, Bonapriso, Bastos, Mokolo…), Orange Money ou MTN MoMo.
Rédige en français clair et correct ${FORMATS[input.kind]}

Règles :
- Garde toutes ses demandes et n'ajoute aucun fait : ni prix, ni horaire, ni ville, ni délai, ni remise, ni promesse qu'il n'a pas donnés.
- S'il existe un texte actuel, renvoie ce texte complété ou corrigé selon sa demande, sans perdre ce qui reste valable. En cas de contradiction, sa nouvelle demande l'emporte.
- Réponds uniquement avec le texte final, sans commentaire, sans guillemets et sans gras.
- Si la demande est vide, inaudible ou sans rapport avec un commerce, ses produits ou son agent, réponds seulement : INCOMPRIS

Entreprise : ${input.business || 'non précisée'}
${input.product && `Produit : ${input.product}\n`}Texte actuel : ${input.current || 'aucun'}
Demande du commerçant : ${input.request || (input.audio ? 'voir le message vocal' : '')}`;
  const text = await generate([{ text: prompt }, ...(input.audio ? [filePart(input.audio)] : [])], 1000);
  return !text || text.includes('INCOMPRIS') ? null : text;
};
