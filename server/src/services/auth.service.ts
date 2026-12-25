import type { AppRepository } from '../database/repositories/repository.interface.ts';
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

export interface AuthResult {
  user: PublicUser;
  token: string;
}

export class AuthService {
  private readonly repo: AppRepository;
  private readonly jwtSecret: string;
  private readonly jwtExpiresIn: string;

  constructor(repo: AppRepository, jwtSecret: string, jwtExpiresIn: string) {
    this.repo = repo;
    this.jwtSecret = jwtSecret;
    this.jwtExpiresIn = jwtExpiresIn;
  }

  public async register(input: RegisterInput): Promise<AuthResult> {
    const existingEmail = await this.repo.findUserByEmail(input.email);
    if (existingEmail) {
      throw new AppError(409, 'AUTH_EMAIL_EXISTS', MESSAGES.AUTH_EMAIL_EXISTS);
    }

    const existingUsername = await this.repo.findUserByUsername(input.username);
    if (existingUsername) {
      throw new AppError(409, 'AUTH_USERNAME_EXISTS', MESSAGES.AUTH_USERNAME_EXISTS);
    }

    const passwordHash = await hashPassword(input.password);

    const createdUser = await this.repo.createUserWithSignupBonus({
      username: input.username,
      email: input.email,
      passwordHash,
      bonusTokens: SIGNUP_BONUS_TOKENS,
      bonusDescription: MESSAGES.AUTH_SIGNUP_BONUS_DESC,
    });

    const token = signAuthToken(
      { sub: createdUser.id, username: createdUser.username },
      this.jwtSecret,
      this.jwtExpiresIn
    );

    return { user: createdUser, token };
  }

  public async login(input: LoginInput): Promise<AuthResult> {
    const row = await this.repo.findUserByEmail(input.email);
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

  public async getUserById(userId: number): Promise<PublicUser | null> {
    return this.repo.findUserById(userId);
  }
}
