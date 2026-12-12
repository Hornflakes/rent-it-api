import mongoose from 'mongoose';

export const roles = ['admin', 'client'] as const;
export type Role = typeof roles[number];

export interface IRotatedToken {
  token: string;
  replacedBy: string;
  rotatedAt: Date;
}

export interface IUser {
  username: string;
  password: string;
  role: Role;
  refreshToken?: string[];
  rotatedTokens?: IRotatedToken[];
}

const RotatedTokenSchema = new mongoose.Schema<IRotatedToken>(
  {
    token: {
      type: String,
      required: true,
    },
    replacedBy: {
      type: String,
      required: true,
    },
    rotatedAt: {
      type: Date,
      required: true,
    },
  },
  { _id: false }
);

const UserSchema = new mongoose.Schema({
  username: {
    type: String,
    required: true,
  },
  password: {
    type: String,
    required: true,
  },
  role: {
    type: String,
    required: true,
    enum: roles,
  },
  refreshToken: {
    type: [String],
    required: false,
  },
  rotatedTokens: {
    type: [RotatedTokenSchema],
    required: false,
  },
});

const Users = mongoose.model<IUser>('User', UserSchema);
export default Users;
