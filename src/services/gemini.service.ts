import axios from 'axios';

const MODEL = 'gemini-3.5-flash-lite';

/** Décrit une image avec Gemini. */
export const describeImage = async (file: Express.Multer.File, prompt: string): Promise<string | null> => {
  const { data } = await axios.post(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`,
    {
      contents: [{ parts: [{ text: prompt }, { inlineData: { mimeType: file.mimetype, data: file.buffer.toString('base64') } }] }],
      generationConfig: { maxOutputTokens: 1000 },
    },
    { headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY ?? '' }, timeout: 30_000 },
  ).catch((error) => { throw new Error(`Gemini : ${error.response?.data?.error?.message ?? error.message}`); });
  const parts: { text?: string }[] = data.candidates?.[0]?.content?.parts ?? [];
  return parts.map((part) => part.text ?? '').join('').trim() || null;
};
