import { Router, Request, Response } from 'express';
import { config } from '../config';
import logger from '../logger';
import { buildBotWsUrl, isAlphanumericToken } from '../ws/exotelProtocol';
import { createExotelToken, registerExotelToken } from '../ws/exotelTokens';

const botLog = logger.child({ component: 'exotel-bot-endpoint' });

const router = Router();

function handleBotEndpoint(req: Request, res: Response): void {
  // GET /bots/hellohelp            -> generate a token
  // GET /bots/hellohelp/<token>    -> register that token (Exotel's path)
  // The bot-id in the mount path is always "hellohelp" (see index.ts).
  // Only letters and digits are allowed in the token — Exotel will not
  // open the WebSocket if the path contains '-' or '_' (docs, Phase 1).
  const tokenParam = req.params['token'] as string | undefined;

  let token: string;
  if (tokenParam === undefined) {
    token = createExotelToken();
  } else if (isAlphanumericToken(tokenParam)) {
    token = tokenParam;
    registerExotelToken(token);
  } else {
    botLog.warn({ tokenParam }, 'Bot endpoint called with an invalid token');
    res.status(400).json({ error: 'Invalid token: use letters and digits only' });
    return;
  }

  const url = buildBotWsUrl(config.baseUrl, token);
  botLog.info({ url: url.replace(token, '<token>') }, 'Bot endpoint replied with WebSocket URL');
  res.status(200).json({ url });
}

router.get('/hellohelp', handleBotEndpoint);
router.get('/hellohelp/:token', handleBotEndpoint);

export default router;
