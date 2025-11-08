#!/usr/bin/env ts-node

import { exec } from 'child_process';
import { Observable } from 'rxjs';
import * as fs from 'fs';
import ceAccess from '../.env-local.json';
import * as path from 'path';

// Types
interface ContainerRegistry {
  public: string;
  private: string;
}

interface DeployConfig {
  env: string;
  namespace: string;
  name: string;
  appName: string;
  platform: 'amd64' | 'arm64';
  task: string;
  region: string;
  privateRegion: boolean;
  mode: 'create' | 'update';
  version: string;
  omitCredential: boolean;
  appMinScale: string;
  appMaxScale: string;
}

interface EnvVars {
  [key: string]: string | undefined;
  REGISTRY_ACCESS_SECRET?: string;
}
// Parse command-line arguments
function parseArgs(): Record<string, string> {
  const args: Record<string, string> = {};
  process.argv.slice(2).forEach((arg) => {
    if (arg.startsWith('--')) {
      const [key, value] = arg.substring(2).split('=');
      args[key] = value || 'true';
    }
  });
  return args;
}


// Configuration
const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf-8'));
const args = parseArgs();

const config: DeployConfig = {
  env: args.env || process.env.npm_config_env || 'prod',
  namespace: args.namespace || process.env.npm_config_namespace || 'mcp-demo',
  name: args.name || process.env.npm_config_name || pkg.name,
  appName: args.appname || process.env.npm_config_appname || '',
  platform: (args.platform || process.env.npm_config_platform || 'amd64') as 'amd64' | 'arm64',
  task: args.task || process.env.npm_config_task || '',
  region: args.region || process.env.npm_config_region || 'dockerhub',
  privateRegion: (args.private || process.env.npm_config_private) === 'true',
  mode: (args.create || process.env.npm_config_create) === 'true' ? 'create' : 'update',
  version: pkg.version,
  omitCredential: (args.omitcredential || process.env.npm_config_omitcredential) === 'true',
  appMinScale: args.min_scale || process.env.npm_config_app_min_scale || '1',
  appMaxScale: args.max_scale || process.env.npm_config_app_max_scale || '5'
};

if (!config.appName) {
  config.appName = `${config.name}-${config.env}`;
}

// Architecture mappings
const arch: Record<string, string> = {
  amd64: 'linux/amd64',
  arm64: 'linux/arm64',
};

// Container registry mappings
const cr: Record<string, ContainerRegistry> = {
  'ap-north': { public: 'jp.icr.io', private: 'private.jp.icr.io' },
  'ap-south': { public: 'au.icr.io', private: 'private.au.icr.io' },
  'br-sao': { public: 'br.icr.io', private: 'private.br.icr.io' },
  'ca-tor': { public: 'ca.icr.io', private: 'private.ca.icr.io' },
  'eu-central': { public: 'de.icr.io', private: 'private.de.icr.io' },
  'jp-osa': { public: 'jp2.icr.io', private: 'private.jp2.icr.io' },
  'uk-south': { public: 'uk.icr.io', private: 'private.uk.icr.io' },
  'us-south': { public: 'us.icr.io', private: 'private.us.icr.io' },
  global: { public: 'icr.io', private: 'private.icr.io' },
  dockerhub: { public: 'docker.io', private: 'docker.io' },
};

// Utility function to execute shell commands
function shell(
  command: string,
  successMsg: string = 'Command executed successfully',
  errorMsg: string = 'Command failed',
  printStdout: boolean = true,
  options: any = { maxBuffer: 1024 * 2000 }
): Observable<string> {
  return new Observable((observer) => {
    console.log(`\n▶ ${command}`);
    
    const child = exec(command, options, (err, stdout, stderr) => {
      if (!err) {
        console.log(`✓ ${successMsg}`);
        const output = printStdout ? stdout.toString() : '';
        observer.next(output);
        observer.complete();
      } else {
        console.error(`✗ ${errorMsg}: ${err.message}`);
        observer.error(err);
      }
    });

    child.stdout?.pipe(process.stdout);
    child.stderr?.pipe(process.stderr);
  });
}

// Get image name
function getImageName(): string {
  return `${config.name}-${config.env}_${config.platform}:${config.version}`;
}

// Get tagged image name
function getTaggedImageName(): string {
  const registry = config.privateRegion ? cr[config.region].private : cr[config.region].public;
  return `${registry}/${config.namespace}/${config.name}-${config.env}_${config.platform}:${config.version}`;
}



// Build tasks
const tasks = {
  // Build, tag, push, and deploy
  doall: () => {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(  '║          IEAM GraphRAG - Complete Deployment               ║');
    console.log(  '╚════════════════════════════════════════════════════════════╝\n');

    const imageName = getImageName();
    const taggedImageName = getTaggedImageName();

    // Step 1: Build TypeScript
    shell('npm run build', 'TypeScript build completed', 'TypeScript build failed')
      .subscribe({
        next: () => {
          // Step 2: Build Docker image
          const buildCmd = `docker build --platform ${arch[config.platform]} --no-cache -t ${imageName} .`;
          shell(buildCmd, `Docker image built: ${imageName}`, 'Docker build failed')
            .subscribe({
              next: () => {
                // Step 3: Tag image
                const tagCmd = `docker tag ${imageName} ${taggedImageName}`;
                shell(tagCmd, `Image tagged: ${taggedImageName}`, 'Image tagging failed')
                  .subscribe({
                    next: () => {
                      // Step 4: Push image
                      const pushCmd = `docker push ${taggedImageName}`;
                      shell(pushCmd, `Image pushed: ${taggedImageName}`, 'Image push failed')
                        .subscribe({
                          next: () => {
                            // Step 5: Deploy
                            tasks.deploy();
                          },
                          error: (err) => process.exit(1),
                        });
                    },
                    error: (err) => process.exit(1),
                  });
              },
              error: (err) => process.exit(1),
            });
        },
        error: (err) => process.exit(1),
      });
  },

  // Build Docker image only
  build: () => {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(   '║          IEAM GraphRAG - Build Docker Image                ║');
    console.log(   '╚════════════════════════════════════════════════════════════╝\n');

    const imageName = getImageName();
    const buildCmd = `docker build --platform ${arch[config.platform]} --no-cache -t ${imageName} .`;
    
    shell(buildCmd, `Docker image built: ${imageName}`, 'Docker build failed')
      .subscribe({
        complete: () => process.exit(0),
        error: (err) => process.exit(1),
      });
  },

  // Tag image
  tag: () => {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(  '║          IEAM GraphRAG - Tag Docker Image                  ║');
    console.log(  '╚════════════════════════════════════════════════════════════╝\n');

    const imageName = getImageName();
    const taggedImageName = getTaggedImageName();
    const tagCmd = `docker tag ${imageName} ${taggedImageName}`;
    
    shell(tagCmd, `Image tagged: ${taggedImageName}`, 'Image tagging failed')
      .subscribe({
        complete: () => process.exit(0),
        error: (err) => process.exit(1),
      });
  },

  // Push image to registry
  push: () => {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(  '║          IEAM GraphRAG - Push Docker Image                 ║');
    console.log(  '╚════════════════════════════════════════════════════════════╝\n');

    const taggedImageName = getTaggedImageName();
    const pushCmd = `docker push ${taggedImageName}`;
    
    shell(pushCmd, `Image pushed: ${taggedImageName}`, 'Image push failed')
      .subscribe({
        complete: () => process.exit(0),
        error: (err) => process.exit(1),
      });
  },

  // Deploy to Code Engine
  deploy: () => {
    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log(  '║          IEAM GraphRAG - Deploy to Code Engine             ║');
    console.log(  '╚════════════════════════════════════════════════════════════╝\n');

    const taggedImageName = getTaggedImageName();
    const pEnv: EnvVars = config.omitCredential ? {} : ceAccess[config.env as keyof typeof ceAccess] as EnvVars;
    
    // Check if application exists to determine create vs update
    const checkCmd = `ibmcloud ce application get -n ${config.appName} 2>&1`;
    
    console.log(`Checking if application ${config.appName} exists...`);
    
    exec(checkCmd, (err, stdout, stderr) => {
      const appExists = !err && !stdout.includes('not found') && !stdout.includes('FAILED');
      const mode = appExists ? 'update' : 'create';
      
      console.log(`Application ${appExists ? 'exists' : 'does not exist'}, using ${mode} mode\n`);
      
      // Start with base command and port
      let deployCmd = `ibmcloud ce application ${mode} -n ${config.appName} --image ${taggedImageName} --min-scale ${config.appMinScale} --max-scale ${config.appMaxScale} --port 8080`;
      
      // Reserved environment variables that should not be set
      const reservedVars = ['PORT', 'HOST'];
      
      // Add environment variables from .env-local.json (excluding reserved ones)
      Object.keys(pEnv).forEach((key) => {
        if (key !== 'REGISTRY_ACCESS_SECRET' && !reservedVars.includes(key)) {
          deployCmd += ` --env ${key}=${pEnv[key]}`;
        }
      });
      
      console.log(`Deploying ${config.appName}...`);
      console.log(`Mode: ${mode}`);
      console.log(`Omit credentials: ${config.omitCredential}`);
      
      shell(deployCmd, `Application ${mode}d: ${config.appName}`, `Deployment failed`, false)
        .subscribe({
          complete: () => {
            console.log('\n✓ Deployment completed successfully!');
            tasks.appUrl();
          },
          error: (err) => {
            console.error(`\n✗ Deployment failed`);
            process.exit(1);
          },
        });
    });
  },

  // Switch container registry region
  switchRegion: () => {
    if (config.region && cr[config.region]) {
      const switchCmd = `ibmcloud cr region-set ${config.region} && ibmcloud cr login`;
      shell(switchCmd, `Switched to region: ${config.region}`, 'Region switch failed')
        .subscribe({
          complete: () => process.exit(0),
          error: (err) => process.exit(1),
        });
    } else {
      console.error('✗ Please specify a valid region');
      process.exit(1);
    }
  },

  // Get application URL
  appUrl: () => {
    const urlCmd = `ibmcloud ce application get -n ${config.appName} --output url`;
    shell(urlCmd, '', '', true)
      .subscribe({
        next: (url) => {
          console.log(`\n📍 Application URL: ${url.trim()}`);
        },
        complete: () => process.exit(0),
        error: (err) => process.exit(1),
      });
  },

  // Get application info
  appInfo: () => {
    const infoCmd = `ibmcloud ce application get -n ${config.appName}`;
    shell(infoCmd, '', '', true)
      .subscribe({
        complete: () => process.exit(0),
        error: (err) => process.exit(1),
      });
  },

  // View application logs
  appLogs: () => {
    const logsCmd = `ibmcloud ce application logs -f -n ${config.appName}`;
    shell(logsCmd, '', '', true)
      .subscribe({
        complete: () => process.exit(0),
        error: (err) => process.exit(1),
      });
  },
};

// Validation
if (!config.task) {
  console.error('✗ Error: Please specify --task <taskname>');
  console.log('\nAvailable tasks:');
  console.log('  doall        - Build, tag, push, and deploy');
  console.log('  build        - Build Docker image');
  console.log('  tag          - Tag Docker image');
  console.log('  push         - Push image to registry');
  console.log('  deploy       - Deploy to Code Engine');
  console.log('  switchRegion - Switch container registry region');
  console.log('  appUrl       - Get application URL');
  console.log('  appInfo      - Get application info');
  console.log('  appLogs      - View application logs');
  process.exit(1);
}

if (!config.version) {
  console.error('✗ Error: Version is required (from package.json)');
  process.exit(1);
}

if (['doall', 'deploy', 'build', 'push', 'tag'].includes(config.task)) {
  if (!config.name) {
    console.error('✗ Error: Please specify --name <appname>');
    process.exit(1);
  }
  if (['doall', 'deploy', 'tag'].includes(config.task) && !config.namespace) {
    console.error('✗ Error: Please specify --namespace <namespace>');
    process.exit(1);
  }
}

// Execute task
const task = tasks[config.task as keyof typeof tasks];
if (task) {
  task();
} else {
  console.error(`✗ Error: Unknown task: ${config.task}`);
  process.exit(1);
}

// Made with Bob
