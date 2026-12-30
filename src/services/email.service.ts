import axios from 'axios';

/** L'envoi d'emails est actif dès que RESEND_API_KEY et EMAIL_FROM sont définis. */
export const emailEnabled = () => Boolean(process.env.RESEND_API_KEY && process.env.EMAIL_FROM);

export const sendEmail = async (to: string, subject: string, text: string) => {
  await axios.post(
    'https://api.resend.com/emails',
    { from: process.env.EMAIL_FROM, to: [to], subject, text },
    { headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` }, timeout: 10_000 }
  );
};
