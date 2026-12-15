import jwt, { Secret } from "jsonwebtoken";
import { hash, verify } from "argon2";
import crypto from "crypto";

export function signingKey(env: NodeJS.ProcessEnv): Secret {
  const key = env.JWT_SECRET;
  if (env.NODE_ENV === "production" && (!key || key.trim().length < 32 ||
      new Set(key).size < 8 || /placeholder|change[-_ ]?me|replace|example|dev-secret|your[-_ ]/i.test(key))) {
    throw new Error("Configure a strong, private JWT signing key before production startup");
  }
  // Without explicit configuration, local access tokens last only for this process.
  return key || crypto.randomBytes(32);
}
const JWT_SECRET = signingKey(process.env);
const JWT_EXPIRE = process.env.JWT_EXPIRE || "15m";
const REFRESH_TOKEN_EXPIRE = process.env.REFRESH_TOKEN_EXPIRE || "30d";

// Parse duration string to milliseconds
const parseDuration = (duration: string): number => {
  const match = duration.match(/^(\d+)([smhd])$/);
  if (!match) throw new Error(`Invalid duration format: ${duration}`);

  const [, value, unit] = match;
  const num = parseInt(value, 10);

  switch (unit) {
    case "s":
      return num * 1000;
    case "m":
      return num * 60 * 1000;
    case "h":
      return num * 60 * 60 * 1000;
    case "d":
      return num * 24 * 60 * 60 * 1000;
    default:
      throw new Error(`Unknown duration unit: ${unit}`);
  }
};

// JWT utilities
export const createAccessToken = (userId: number): string => {
  return jwt.sign(
    {
      sub: userId.toString(),
      type: "access",
      jti: crypto.randomUUID(),
    },
    JWT_SECRET,
    { algorithm: "HS256", expiresIn: parseDuration(JWT_EXPIRE) / 1000 }
  );
};

export const verifyAccessToken = (token: string): { sub: string; type: string } => {
  try {
    const claims = jwt.verify(token, JWT_SECRET, { algorithms: ["HS256"] });
    if (typeof claims === "string" || claims.type !== "access" ||
        typeof claims.sub !== "string" || !/^[1-9]\d*$/.test(claims.sub) ||
        Number(claims.sub) > 2147483647 || !Number.isInteger(claims.exp)) {
      throw new Error("Invalid claims");
    }
    return { sub: claims.sub, type: claims.type };
  } catch (err) {
    throw new Error("Invalid or expired access token");
  }
};

// Refresh token utilities
export const createRefreshToken = (): string => {
  return crypto.randomBytes(32).toString("hex");
};

export const hashToken = (token: string): string => {
  return crypto.createHash("sha256").update(token).digest("hex");
};

// Password utilities
export const hashPassword = async (password: string): Promise<string> => {
  return hash(password, {
    type: 2, // Argon2id
    timeCost: 3,
    memoryCost: 65536,
    parallelism: 4,
  });
};

export const verifyPassword = async (password: string, hashStr: string): Promise<boolean> => {
  try {
    return await verify(hashStr, password);
  } catch {
    return false;
  }
};

// Duration utilities
export const getRefreshTokenExpiryTime = (): Date => {
  const expiryMs = parseDuration(REFRESH_TOKEN_EXPIRE);
  return new Date(Date.now() + expiryMs);
};
