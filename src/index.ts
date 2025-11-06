import { startServer } from './api/server';
import { validateConfig } from './config';
import { logError } from './utils/logger';

/**
 * Main application entry point
 */
async function main() {
  try {
    // Validate configuration
    validateConfig();

    // Start the server
    await startServer();
  } catch (error) {
    console.error('Failed to start application:', error);
    logError('Application startup failed', error as Error);
    process.exit(1);
  }
}

// Run the application
main();

// Made with Bob
