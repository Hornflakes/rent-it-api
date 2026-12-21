import dotenv from 'dotenv';

dotenv.config();

const MIN_SECRET_LENGTH = 32;
const problems: string[] = [];

const required = (name: string): string => {
  const value = process.env[name]?.trim();
  if (!value) {
    problems.push(`${name} is missing`);
    return '';
  }
  return value;
};

const secret = (name: string): string => {
  const value = required(name);
  if (value && value.length < MIN_SECRET_LENGTH) {
    problems.push(`${name} must be at least ${MIN_SECRET_LENGTH} characters`);
  }
  return value;
};

const port = Number(process.env.PORT ?? 6060);
if (!Number.isInteger(port) || port <= 0) {
  problems.push('PORT must be a positive integer');
}

const config = {
  port,
  mongoUri: required('MONGO_URI'),
  accessTokenSecret: secret('ACCESS_TOKEN_SECRET'),
  refreshTokenSecret: secret('REFRESH_TOKEN_SECRET'),
  corsOrigins: required('CORS_ORIGINS')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
};

if (config.accessTokenSecret && config.accessTokenSecret === config.refreshTokenSecret) {
  problems.push('ACCESS_TOKEN_SECRET and REFRESH_TOKEN_SECRET must be different');
}

if (problems.length) {
  throw new Error(`Invalid environment, see .env.example:\n- ${problems.join('\n- ')}`);
}

export default config;
