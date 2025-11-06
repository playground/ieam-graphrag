import winston from 'winston';
import { config } from '../config';
import * as fs from 'fs';
import * as path from 'path';

// Ensure logs directory exists
const logsDir = path.dirname(config.logging.file);
if (!fs.existsSync(logsDir)) {
  fs.mkdirSync(logsDir, { recursive: true });
}

/**
 * Winston logger configuration
 */
export const logger = winston.createLogger({
  level: config.logging.level,
  format: winston.format.combine(
    winston.format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss' }),
    winston.format.errors({ stack: true }),
    winston.format.splat(),
    winston.format.json()
  ),
  defaultMeta: { service: 'ieam-graphrag' },
  transports: [
    // Write all logs to file
    new winston.transports.File({
      filename: config.logging.file,
      maxsize: 5242880, // 5MB
      maxFiles: 5,
    }),
    // Write errors to separate file
    new winston.transports.File({
      filename: path.join(logsDir, 'error.log'),
      level: 'error',
      maxsize: 5242880,
      maxFiles: 5,
    }),
  ],
});

// If not in production, also log to console
if (process.env.NODE_ENV !== 'production') {
  logger.add(
    new winston.transports.Console({
      format: winston.format.combine(
        winston.format.colorize(),
        winston.format.simple()
      ),
    })
  );
}

/**
 * Log info message
 */
export function logInfo(message: string, meta?: any): void {
  logger.info(message, meta);
}

/**
 * Log error message
 */
export function logError(message: string, error?: Error, meta?: any): void {
  logger.error(message, { error: error?.message, stack: error?.stack, ...meta });
}

/**
 * Log warning message
 */
export function logWarn(message: string, meta?: any): void {
  logger.warn(message, meta);
}

/**
 * Log debug message
 */
export function logDebug(message: string, meta?: any): void {
  logger.debug(message, meta);
}

// Made with Bob
