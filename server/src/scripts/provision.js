import readline from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { connectDb, disconnectDb } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import {
  assertSafeProvisionEnvironment,
  generateRandomPassword,
  parseProvisionArgs,
  provisionInstituteOwner,
} from '../services/provision.js';

/**
 * Prompt for a line of visible text on the terminal.
 * @param {string} question
 */
async function promptVisible(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return await rl.question(question);
  } finally {
    rl.close();
  }
}

/**
 * Read a password from an interactive TTY without echoing characters.
 * @param {string} promptLabel
 * @returns {Promise<string>}
 */
function promptHidden(promptLabel) {
  if (!process.stdin.isTTY) {
    return Promise.reject(
      new Error('Hidden password prompt requires an interactive terminal (or pass --generate-password)')
    );
  }

  return new Promise((resolve, reject) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    let password = '';

    stdout.write(promptLabel);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          reject(new Error('Provisioning cancelled'));
          return;
        }
        if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(password);
          return;
        }
        if (ch === '\u007f' || ch === '\b') {
          if (password.length > 0) {
            password = password.slice(0, -1);
          }
          continue;
        }
        password += ch;
      }
    };

    stdin.on('data', onData);
  });
}

/**
 * Execute the provisioning workflow with injectable I/O for automated tests.
 */
export async function runProvisionCli({
  argv = process.argv.slice(2),
  nodeEnv,
  promptText = promptVisible,
  promptPassword = promptHidden,
  writeOut = (line) => process.stdout.write(`${line}\n`),
} = {}) {
  const args = parseProvisionArgs(argv);
  assertSafeProvisionEnvironment(nodeEnv, args.allowProduction);

  const instituteName =
    args.instituteName ?? (await promptText('Institute name (fictional): '));
  const ownerEmail =
    args.ownerEmail ?? (await promptText('Owner email: '));

  let password;
  let generated = false;
  if (args.generatePassword) {
    password = generateRandomPassword();
    generated = true;
  } else {
    password = await promptPassword('Owner password (min 12 chars, hidden): ');
    const confirmation = await promptPassword('Confirm password (hidden): ');
    if (password !== confirmation) {
      throw new Error('Passwords do not match');
    }
  }

  const created = await provisionInstituteOwner({
    instituteName,
    ownerEmail,
    password,
    nodeEnv,
    allowProduction: args.allowProduction,
  });

  writeOut(`Provisioned institute "${created.instituteName}" (${created.instituteId})`);
  writeOut(`Owner account: ${created.email} (${created.userId}), role=${created.role}`);
  if (generated) {
    writeOut(`Generated password (shown once, store securely): ${password}`);
  }

  return created;
}

async function main() {
  const env = loadEnv();
  const args = parseProvisionArgs(process.argv.slice(2));
  assertSafeProvisionEnvironment(env.NODE_ENV, args.allowProduction);

  await connectDb(env.MONGODB_URI);
  try {
    await runProvisionCli({
      argv: process.argv.slice(2),
      nodeEnv: env.NODE_ENV,
    });
  } finally {
    await disconnectDb();
  }
}

const isEntrypoint =
  process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isEntrypoint) {
  main().catch((error) => {
    console.error(`Provisioning failed: ${error.message}`);
    process.exit(1);
  });
}
