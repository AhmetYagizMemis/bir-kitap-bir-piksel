import type { DatabaseSync } from 'node:sqlite';
import { withTransaction } from '../database/db.ts';
import type { LoginInput, RegisterInput } from '../schemas/auth.schema.ts';
import { AppError } from '../utils/errors.ts';
import { signAuthToken } from '../utils/jwt.ts';
import { MESSAGES } from '../utils/messages.ts';
import { hashPassword, verifyPassword } from '../utils/password.ts';

export const SIGNUP_BONUS_TOKENS = 10;

export interface PublicUser {
  id: number;
  username: string;
  email: string;
  token_balance: number;
  created_at: string;
}

interface UserRow extends PublicUser {
  password_hash: string;
}

export interface AuthResult {
  user: PublicUser;
  token: string;
}

export class AuthService {
  private readonly db: DatabaseSync;
  private readonly jwtSecret: string;
  private readonly jwtExpiresIn: string;

  constructor(db: DatabaseSync, jwtSecret: string, jwtExpiresIn: string) {
    this.db = db;
    this.jwtSecret = jwtSecret;
    this.jwtExpiresIn = jwtExpiresIn;
  }

  public async register(input: RegisterInput): Promise<AuthResult> {
    const existingEmail = this.db
      .prepare('SELECT id FROM users WHERE email = ?')
      .get(input.email) as { id: number } | undefined;

    if (existingEmail) {
      throw new AppError(409, 'AUTH_EMAIL_EXISTS', MESSAGES.AUTH_EMAIL_EXISTS);
    }

    const existingUsername = this.db
      .prepare('SELECT id FROM users WHERE username = ?')
      .get(input.username) as { id: number } | undefined;

    if (existingUsername) {
      throw new AppError(409, 'AUTH_USERNAME_EXISTS', MESSAGES.AUTH_USERNAME_EXISTS);
    }

    const passwordHash = await hashPassword(input.password);

    const createdUser = withTransaction(this.db, () => {
      // Insert user with 0 initial balance; balance is updated atomically alongside the ledger entry
      const insertUser = this.db
        .prepare(
          `INSERT INTO users (username, email, password_hash, token_balance)
           VALUES (?, ?, ?, 0)`
        )
        .run(input.username, input.email, passwordHash);

      const userId = Number(insertUser.lastInsertRowid);

      // Unique partial index on (user_id) WHERE transaction_type = 'signup_bonus'
      // guarantees signup bonus can never be awarded more than once per user
      this.db
        .prepare(
          `INSERT INTO token_ledger (user_id, amount, transaction_type, reference_id, description)
           VALUES (?, ?, 'signup_bonus', ?, ?)`
        )
        .run(
          userId,
          SIGNUP_BONUS_TOKENS,
          `signup:${userId}`,
          MESSAGES.AUTH_SIGNUP_BONUS_DESC
        );

      this.db
        .prepare('UPDATE users SET token_balance = token_balance + ? WHERE id = ?')
        .run(SIGNUP_BONUS_TOKENS, userId);

      const row = this.db
        .prepare(
          'SELECT id, username, email, token_balance, created_at FROM users WHERE id = ?'
        )
        .get(userId) as PublicUser | undefined;

      if (!row) {
        throw new AppError(500, 'USER_CREATION_FAILED', MESSAGES.INTERNAL_ERROR);
      }

      return row;
    });

    const token = signAuthToken(
      { sub: createdUser.id, username: createdUser.username },
      this.jwtSecret,
      this.jwtExpiresIn
    );

    return { user: createdUser, token };
  }

  public async login(input: LoginInput): Promise<AuthResult> {
    const row = this.db
      .prepare(
        'SELECT id, username, email, password_hash, token_balance, created_at FROM users WHERE email = ?'
      )
      .get(input.email) as UserRow | undefined;

    if (!row) {
      throw new AppError(401, 'AUTH_INVALID_CREDENTIALS', MESSAGES.AUTH_INVALID_CREDENTIALS);
    }

    const valid = await verifyPassword(input.password, row.password_hash);
    if (!valid) {
      throw new AppError(401, 'AUTH_INVALID_CREDENTIALS', MESSAGES.AUTH_INVALID_CREDENTIALS);
    }

    const user: PublicUser = {
      id: row.id,
      username: row.username,
      email: row.email,
      token_balance: row.token_balance,
      created_at: row.created_at,
    };

    const token = signAuthToken(
      { sub: user.id, username: user.username },
      this.jwtSecret,
      this.jwtExpiresIn
    );

    return { user, token };
  }

  public getUserById(userId: number): PublicUser | null {
    const row = this.db
      .prepare(
        'SELECT id, username, email, token_balance, created_at FROM users WHERE id = ?'
      )
      .get(userId) as PublicUser | undefined;

    return row ?? null;
  }
}
