import pino from 'pino';
import { config } from './config';

const isdev = config.nodeEnv === 'development';

export const logger = pino({
  level: config.logLevel,
  timestamp: pino.stdTimeFunctions.isoTime,
  ...(isdev
    ? {
        transport: {
          target: 'pino-pretty',
          options: {
            colorize: true,
            translateTime: 'SYS:HH:MM:ss',
            ignore: 'pid,hostname',
          },
        },
      }
    : {}),
});

/**
 * Creates a child logger bound with callId and phoneMasked for structured call tracing.
 */
export function createCallLogger(callId: string, phoneMasked: string): pino.Logger {
  return logger.child({ callId, phoneMasked });
}

export default logger;
