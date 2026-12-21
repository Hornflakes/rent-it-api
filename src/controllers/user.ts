import bcrypt from 'bcryptjs';
import { randomUUID } from 'crypto';
import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { HydratedDocument } from 'mongoose';
import config from '../config';
import { AccessTokenPayload } from '../middleware/verifyAccessToken';
import User, { IUser } from '../models/user';

type RefreshTokenPayload = { id: string; username: string };
type Credentials = { username: string; password: string };

const BCRYPT_COST = 12;
const DUMMY_HASH = bcrypt.hashSync('dummy-password', BCRYPT_COST);
const REFRESH_COOKIE = 'refreshToken';
const REFRESH_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: 'none' } as const;
const REFRESH_MAX_AGE = 1000 * 60 * 60 * 24;
const ROTATION_GRACE_MS = 1000 * 10;
const ROTATED_HISTORY = 20;

const hasCredentials = (body: unknown): body is Credentials =>
  typeof body === 'object' &&
  body !== null &&
  typeof (body as Partial<Credentials>).username === 'string' &&
  typeof (body as Partial<Credentials>).password === 'string';

const signTokens = (user: HydratedDocument<IUser>) => {
  const id = user._id.toString();
  const accessPayload: AccessTokenPayload = { id, username: user.username, role: user.role };
  const refreshPayload: RefreshTokenPayload = { id, username: user.username };

  return {
    accessToken: jwt.sign(accessPayload, config.accessTokenSecret, { expiresIn: '10s' }),
    refreshToken: jwt.sign(refreshPayload, config.refreshTokenSecret, { expiresIn: '1d', jwtid: randomUUID() }),
  };
};

const isLive = (token: string): boolean => {
  try {
    jwt.verify(token, config.refreshTokenSecret);
    return true;
  } catch {
    return false;
  }
};

const sendTokens = (response: Response, status: number, tokens: ReturnType<typeof signTokens>) =>
  response
    .cookie(REFRESH_COOKIE, tokens.refreshToken, { ...REFRESH_COOKIE_OPTIONS, maxAge: REFRESH_MAX_AGE })
    .status(status)
    .json({ accessToken: tokens.accessToken });

const usernameExists = async (request: Request, response: Response) => {
  const { username } = request.query;
  if (typeof username !== 'string') {
    return response.status(400).json({ message: 'username is required' });
  }

  const exists = (await User.exists({ username })) !== null;
  return response.status(200).json({ exists });
};

const addUser = async (request: Request, response: Response) => {
  if (!hasCredentials(request.body)) {
    return response.status(400).json({ message: 'username and password are required' });
  }
  const { username, password } = request.body;

  const alreadyExists = await User.findOne({ username });
  if (alreadyExists) {
    return response.status(409).json({ message: 'User already exists' });
  }

  const user = await User.create({ username, password: await bcrypt.hash(password, BCRYPT_COST), role: 'client' });
  const tokens = signTokens(user);
  user.refreshToken = [tokens.refreshToken];
  await user.save();

  return sendTokens(response, 201, tokens);
};

const login = async (request: Request, response: Response) => {
  if (!hasCredentials(request.body)) {
    return response.status(400).json({ message: 'username and password are required' });
  }
  const { username, password } = request.body;

  const user = await User.findOne({ username });
  const validPassword = await bcrypt.compare(password, user?.password ?? DUMMY_HASH);
  if (!user || !validPassword) {
    return response.status(401).json({ message: 'Invalid credentials' });
  }

  const tokens = signTokens(user);
  const expired = (user.refreshToken ?? []).filter((token) => !isLive(token));
  await User.updateOne({ _id: user._id }, { $pull: { refreshToken: { $in: expired } } });
  await User.updateOne({ _id: user._id }, { $push: { refreshToken: tokens.refreshToken } });

  return sendTokens(response, 200, tokens);
};

const logout = async (request: Request, response: Response) => {
  const refreshToken: unknown = request.cookies?.[REFRESH_COOKIE];
  if (typeof refreshToken === 'string') {
    response.clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS);
    await User.updateOne({ refreshToken }, { $pull: { refreshToken } });
  }
  return response.status(204).end();
};

const handleRefreshToken = async (request: Request, response: Response) => {
  const refreshToken: unknown = request.cookies?.[REFRESH_COOKIE];
  if (typeof refreshToken !== 'string') {
    return response.status(401).json({ message: 'No refresh token' });
  }

  let decoded: RefreshTokenPayload;
  try {
    decoded = jwt.verify(refreshToken, config.refreshTokenSecret) as RefreshTokenPayload;
  } catch {
    await User.updateOne({ refreshToken }, { $pull: { refreshToken } });
    return response
      .clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS)
      .status(401)
      .json({ message: 'Invalid refresh token' });
  }

  const user = await User.findById(decoded.id);
  if (!user || user.username !== decoded.username) {
    return response
      .clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS)
      .status(401)
      .json({ message: 'Invalid refresh token' });
  }

  const tokens = signTokens(user);
  const { matchedCount } = await User.updateOne(
    { _id: user._id, refreshToken },
    {
      $set: { 'refreshToken.$': tokens.refreshToken },
      $push: {
        rotatedTokens: {
          $each: [{ token: refreshToken, replacedBy: tokens.refreshToken, rotatedAt: new Date() }],
          $slice: -ROTATED_HISTORY,
        },
      },
    }
  );
  if (matchedCount === 1) {
    return sendTokens(response, 200, tokens);
  }

  const recent = await User.findOne({
    _id: user._id,
    rotatedTokens: {
      $elemMatch: { token: refreshToken, rotatedAt: { $gt: new Date(Date.now() - ROTATION_GRACE_MS) } },
    },
  });
  const rotation = recent?.rotatedTokens?.find((rt) => rt.token === refreshToken);
  if (recent && rotation) {
    if (recent.refreshToken?.includes(rotation.replacedBy)) {
      const { accessToken } = signTokens(recent);
      return sendTokens(response, 200, { accessToken, refreshToken: rotation.replacedBy });
    }
    return response.status(401).json({ message: 'Refresh token already rotated' });
  }

  await User.updateOne({ _id: user._id }, { refreshToken: [], rotatedTokens: [] });
  return response
    .clearCookie(REFRESH_COOKIE, REFRESH_COOKIE_OPTIONS)
    .status(401)
    .json({ message: 'Reused refresh token' });
};

export default { addUser, usernameExists, login, logout, handleRefreshToken };
