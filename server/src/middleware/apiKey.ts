import { Request, Response, NextFunction } from 'express';
import { config } from '../config';

/**
 * Express middleware: validates Authorization: Bearer <key> or x-api-key: <key>
 * Returns 401 if the key is missing or incorrect.
 */
export function apiKeyMiddleware(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers['authorization'];
  const xApiKey = req.headers['x-api-key'];

  let providedKey: string | undefined;

  if (authHeader && authHeader.startsWith('Bearer ')) {
    providedKey = authHeader.slice(7).trim();
  } else if (typeof xApiKey === 'string') {
    providedKey = xApiKey.trim();
  }

  if (!providedKey || providedKey !== config.apiKey) {
    res.status(401).json({ error: 'Unauthorized', message: 'Valid API key required' });
    return;
  }

  next();
}

export default apiKeyMiddleware;
