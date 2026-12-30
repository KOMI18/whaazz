import jwt from 'jsonwebtoken';

type Account = { id: string; password: string };

// Le mot de passe actuel (haché) entre dans la clé : le lien cesse de fonctionner dès qu'il a servi.
const keyFor = (secret: string, user: Account) => `reset:${secret}:${user.password}`;

export const createResetToken = (secret: string, user: Account) =>
  jwt.sign({ sub: user.id }, keyFor(secret, user), { expiresIn: '30m' });

/** Identifiant annoncé par le lien, à ne croire qu'après isResetTokenValid. */
export const resetTokenUserId = (token: string): string | null => {
  const payload = jwt.decode(token);
  return payload && typeof payload === 'object' && typeof payload.sub === 'string' ? payload.sub : null;
};

export const isResetTokenValid = (secret: string, token: string, user: Account): boolean => {
  try {
    return jwt.verify(token, keyFor(secret, user), { algorithms: ['HS256'] }).sub === user.id;
  } catch {
    return false;
  }
};
