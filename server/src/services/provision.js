import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { z } from 'zod';
import { AuditEvent } from '../models/AuditEvent.js';
import { Institute } from '../models/Institute.js';
import { Membership } from '../models/Membership.js';
import { User } from '../models/User.js';
import { hashPassword, validateNewPassword } from './password.js';

const provisionInputSchema = z.object({
  instituteName: z.string().trim().min(1, 'Institute name is required').max(200),
  ownerEmail: z.string().trim().min(1, 'Owner email is required').max(254).email(),
});

const FORBIDDEN_PASSWORD_FLAGS = ['--password', '-p', '--pass', '--pw'];

/**
 * Parse provisioning CLI arguments and reject any password argument.
 * @param {string[]} argv
 */
export function parseProvisionArgs(argv) {
  const result = {
    instituteName: undefined,
    ownerEmail: undefined,
    generatePassword: false,
    allowProduction: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const lower = arg.toLowerCase();

    if (
      FORBIDDEN_PASSWORD_FLAGS.some(
        (flag) => lower === flag || lower.startsWith(`${flag}=`)
      )
    ) {
      throw new Error('Passwords must never be passed as command-line arguments');
    }

    if (arg === '--generate-password') {
      result.generatePassword = true;
      continue;
    }

    if (arg === '--allow-production') {
      result.allowProduction = true;
      continue;
    }

    if (arg === '--institute') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('--institute requires a value');
      }
      result.instituteName = next;
      i += 1;
      continue;
    }

    if (arg.startsWith('--institute=')) {
      result.instituteName = arg.slice('--institute='.length);
      continue;
    }

    if (arg === '--email') {
      const next = argv[i + 1];
      if (!next || next.startsWith('-')) {
        throw new Error('--email requires a value');
      }
      result.ownerEmail = next;
      i += 1;
      continue;
    }

    if (arg.startsWith('--email=')) {
      result.ownerEmail = arg.slice('--email='.length);
      continue;
    }

    throw new Error(`Unsupported argument: ${arg}`);
  }

  return result;
}

/**
 * Refuse provisioning in production unless --allow-production is explicitly provided.
 * @param {string | undefined} nodeEnv
 * @param {boolean} allowProduction
 */
export function assertSafeProvisionEnvironment(nodeEnv, allowProduction) {
  if (nodeEnv === 'production' && !allowProduction) {
    throw new Error(
      'Refusing to run provisioning when NODE_ENV=production unless --allow-production is passed'
    );
  }
}

/**
 * Generate a cryptographically random password meeting minimum length requirements.
 * @param {number} byteLength
 * @returns {string}
 */
export function generateRandomPassword(byteLength = 18) {
  return crypto.randomBytes(byteLength).toString('base64url');
}

/**
 * Create a fictional institute, an owner user, and their owner membership inside a transaction.
 */
export async function provisionInstituteOwner({
  instituteName,
  ownerEmail,
  password,
  nodeEnv = process.env.NODE_ENV,
  allowProduction = false,
}) {
  assertSafeProvisionEnvironment(nodeEnv, allowProduction);

  const parsed = provisionInputSchema.safeParse({ instituteName, ownerEmail });
  if (!parsed.success) {
    const details = parsed.error.issues.map((issue) => issue.message).join('; ');
    throw new Error(`Invalid provisioning input: ${details}`);
  }

  validateNewPassword(password);

  const normalizedEmail = parsed.data.ownerEmail.toLowerCase();
  const normalizedInstituteName = parsed.data.instituteName;
  const passwordHash = await hashPassword(password);

  const session = await mongoose.startSession();
  try {
    let created;
    await session.withTransaction(async () => {
      const existingUser = await User.findOne({ email: normalizedEmail }).session(session).lean();
      if (existingUser) {
        throw new Error(`A user with email ${normalizedEmail} already exists`);
      }

      const [institute] = await Institute.create(
        [{ name: normalizedInstituteName, active: true }],
        { session }
      );

      const [user] = await User.create(
        [{ email: normalizedEmail, passwordHash, active: true }],
        { session }
      );

      const [membership] = await Membership.create(
        [{ institute: institute._id, user: user._id, role: 'owner', active: true }],
        { session }
      );

      await AuditEvent.create(
        [
          {
            institute: institute._id,
            actor: user._id,
            action: 'operator.provision',
            metadata: { role: 'owner' },
          },
        ],
        { session }
      );

      created = {
        instituteId: String(institute._id),
        instituteName: institute.name,
        userId: String(user._id),
        email: user.email,
        membershipId: String(membership._id),
        role: membership.role,
      };
    });

    return created;
  } finally {
    await session.endSession();
  }
}
