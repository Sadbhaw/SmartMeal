import { randomUUID } from "node:crypto";
import { withTransaction } from "./transactions.js";
import { Pool } from "pg";
import { hashPassword, verifyPassword, getRefreshTokenExpiryTime } from "./auth.js";

export class AuthService {
  constructor(private pool: Pool) {}

  async registerUser(email: string, password: string): Promise<number> {
    // Check if user already exists
    const existing = await this.pool.query("SELECT id FROM users WHERE lower(email) = lower($1)", [email]);
    if (existing.rows.length > 0) {
      throw new Error("Email already registered");
    }

    // Hash password
    const passwordHash = await hashPassword(password);

    // Insert user
    const result = await this.pool.query(
      "INSERT INTO users (email, password_hash) VALUES (lower($1), $2) ON CONFLICT (email) DO NOTHING RETURNING id",
      [email, passwordHash]
    );

    if (!result.rowCount) throw new Error("Email already registered");
    return result.rows[0].id;
  }

  async getUserByEmail(email: string): Promise<{ id: number; email: string; password_hash: string } | null> {
    const result = await this.pool.query(
      "SELECT id, email, password_hash FROM users WHERE email = $1 OR email = lower($1) ORDER BY (email = $1) DESC LIMIT 1",
      [email]
    );
    return result.rows[0] || null;
  }

  async getUserById(userId: number): Promise<{ id: number; email: string } | null> {
    const result = await this.pool.query("SELECT id, email FROM users WHERE id = $1", [userId]);
    return result.rows[0] || null;
  }

  async createRefreshToken(
    userId: number,
    tokenHash: string
  ): Promise<{ id: number; token_hash: string; family_id: string; expires_at: Date }> {
    const familyId = randomUUID();
    const expiresAt = getRefreshTokenExpiryTime();

    const result = await this.pool.query(
      `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
       VALUES ($1, $2, $3, $4)
       RETURNING id, token_hash, family_id, expires_at`,
      [userId, tokenHash, familyId, expiresAt]
    );

    return result.rows[0];
  }

  // Serialize rotation, replay revocation and logout on the same account row.
  // Read the token again after taking the lock to observe a concurrent rotation.
  private async changeSession(hash: string, action: { logoutUser: number } | { replacement: string }) {
    return withTransaction(this.pool, async (client) => {
      const owner = "logoutUser" in action ? action.logoutUser : null;
      const account = await client.query(
        `SELECT id FROM users WHERE id = (
           SELECT user_id FROM refresh_tokens WHERE token_hash = $1
         ) AND ($2::integer IS NULL OR id = $2) FOR UPDATE`, [hash, owner]);
      if (!account.rowCount) return null;
      const userId: number = account.rows[0].id;
      const result = await client.query(
        `SELECT id, family_id, revoked_at, expires_at <= clock_timestamp() AS expired
         FROM refresh_tokens WHERE token_hash = $1 AND user_id = $2 FOR UPDATE`, [hash, userId]);
      const previous = result.rows[0];
      if (!previous) return null;
      if ("logoutUser" in action || previous.revoked_at) {
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = clock_timestamp()
           WHERE user_id = $1 AND family_id = $2 AND revoked_at IS NULL`, [userId, previous.family_id]);
        return null;
      }
      if (previous.expired) return null;
      const next = await client.query(
        `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
         VALUES ($1,$2,$3,$4) RETURNING id`,
        [userId, action.replacement, previous.family_id, getRefreshTokenExpiryTime()]);
      await client.query(
        `UPDATE refresh_tokens SET replaced_by_id = $2, revoked_at = clock_timestamp()
         WHERE id = $1 AND user_id = $3`, [previous.id, next.rows[0].id, userId]);
      return userId;
    });
  }

  rotateRefreshToken(hash: string, replacement: string) {
    return this.changeSession(hash, { replacement });
  }

  async logout(userId: number, hash: string): Promise<void> {
    await this.changeSession(hash, { logoutUser: userId });
  }

  async verifyLoginCredentials(email: string, password: string): Promise<number> {
    const user = await this.getUserByEmail(email);
    if (!user) {
      throw new Error("Invalid email or password");
    }

    const passwordValid = await verifyPassword(password, user.password_hash);
    if (!passwordValid) {
      throw new Error("Invalid email or password");
    }

    return user.id;
  }
}
