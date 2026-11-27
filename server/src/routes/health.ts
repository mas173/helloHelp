import { Router, Request, Response } from 'express';
import { config } from '../config';

const router = Router();

router.get('/', (_req: Request, res: Response) => {
  res.json({
    status: 'ok',
    uptime: process.uptime(),
    version: '1.0.0',
    timestamp: new Date().toISOString(),
    // Which providers have a key configured (booleans only — never
    // the keys themselves). A reviewer starting the app with no
    // .env sees exactly what is missing here.
    providers: config.providers,
  });
});

export default router;
